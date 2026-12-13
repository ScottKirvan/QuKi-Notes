import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import type { RevealElement } from "./types";
import { computeOrderedNumbers, indentDepth } from "./listNumbering";
import { quotePrefix } from "./quotePrefix";
import { tableRealEnd } from "./tableModel";
import { calloutTypeOf, type CalloutType } from "./callout";

const HEADING_TYPES = new Set([
  "ATXHeading1",
  "ATXHeading2",
  "ATXHeading3",
  "ATXHeading4",
  "ATXHeading5",
  "ATXHeading6",
]);

// Elements whose reveal unit nests (rule 1/2): the whole span is one raw
// unit, and an outer element's reveal absorbs everything inside it.
const NESTING_INLINE_TYPES = new Set([
  "StrongEmphasis",
  "Emphasis",
  "Strikethrough",
  "InlineCode",
  "Link",
]);

// Marker spans the whole line by definition (rule 4): reveal degenerates to
// the same start<=caret<=end check as any other element, just over the full
// node instead of a marker substring.
const WHOLE_LINE_TYPES = new Set(["Image", "HorizontalRule"]);

// GFM's Autolink extension emits a leaf "URL" node for a bare http(s)/www/
// mailto/xmpp URL or a bare email address. It nests under an enclosing
// inline ancestor exactly like the NESTING_INLINE_TYPES above, but — being a
// leaf — never becomes an ancestor itself.
//
// The same node type also names a Link's or Image's own destination (the
// text inside its trailing parens), and the Autolink inline parser also
// fires inside a Link's label. Both are descendants of a Link/Image node, so
// walking up from the URL node and finding one there is how "is this a real
// bare autolink, not part of an existing link/image" gets decided — matching
// BEHAVIOR_SPEC.md's "not a nested link or autolink" rule for link labels,
// and avoiding a second, redundant element over the destination text a
// Link/Image element already collapses as a whole.
function hasLinkOrImageAncestor(node: SyntaxNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === "Link" || parent.name === "Image") return true;
  }
  return false;
}

interface ListItemMarker {
  type: "BulletItem" | "OrderedItem" | "TaskItem";
  start: number;
  end: number;
  digit: number | null;
  checked?: boolean;
}

// A marker collapses only when nothing but whitespace precedes it on its
// line and a single space follows it; anything else (a `>` quote prefix,
// another item's marker on the same line, `-x`) stays literal text, which
// is also what keeps the checkbox tap's six-character rule from ever being
// asked to toggle something it would ignore.
function readListItemMarker(
  item: SyntaxNode,
  state: EditorState,
): ListItemMarker | null {
  const mark = item.getChild("ListMark");
  if (!mark) return null;

  const line = state.doc.lineAt(mark.from);
  if (!/^[ \t]*$/.test(state.sliceDoc(line.from, mark.from))) return null;
  if (state.sliceDoc(mark.to, mark.to + 1) !== " ") return null;

  const markText = state.sliceDoc(mark.from, mark.to);

  const taskMarker = item.getChild("Task")?.getChild("TaskMarker");
  if (
    taskMarker &&
    markText === "-" &&
    item.parent?.name === "BulletList" &&
    taskMarker.from === mark.to + 1 &&
    state.sliceDoc(taskMarker.to, taskMarker.to + 1) === " "
  ) {
    return {
      type: "TaskItem",
      start: mark.from,
      end: taskMarker.to + 1,
      digit: null,
      checked: state.sliceDoc(taskMarker.from + 1, taskMarker.from + 2) !== " ",
    };
  }

  if (item.parent?.name === "OrderedList") {
    if (!/^\d+\.$/.test(markText)) return null;
    return {
      type: "OrderedItem",
      start: mark.from,
      end: mark.to + 1,
      digit: Number.parseInt(markText, 10),
    };
  }
  if (markText === "-" || markText === "*" || markText === "+") {
    return { type: "BulletItem", start: mark.from, end: mark.to + 1, digit: null };
  }
  return null;
}

function assignOrderedNumbers(
  state: EditorState,
  ordered: { element: RevealElement; digit: number }[],
): void {
  if (ordered.length === 0) return;
  const digitByLine = new Map<number, number>();
  for (const { element, digit } of ordered) {
    digitByLine.set(state.doc.lineAt(element.start).number, digit);
  }
  const lines = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const text = state.doc.line(n).text;
    const indent = /^[ \t]*/.exec(text)?.[0] ?? "";
    lines.push({ depth: indentDepth(indent), digit: digitByLine.get(n) ?? null });
  }
  const numbers = computeOrderedNumbers(lines);
  for (const { element } of ordered) {
    const n = numbers[state.doc.lineAt(element.start).number - 1];
    if (n !== null && n !== undefined) element.orderedNumber = n;
  }
}

export interface ExtractResult {
  elements: RevealElement[];
  /**
   * Persistent SyntaxNode for each element id, for callers (decoration
   * building) that need to inspect an element's actual children — e.g. to
   * find the exact mark tokens to hide. The reveal-decision logic itself
   * never needs this; it's absent from RevealElement on purpose so
   * computeReveal.ts stays a plain data transform with no tree dependency.
   */
  nodes: Map<number, SyntaxNode>;
}

/**
 * Walk the document's markdown syntax tree and produce the flat list of
 * reveal candidates the reveal engine operates on.
 *
 * This is intentionally the only place that knows Lezer/@lezer/markdown
 * node names — computeReveal.ts works entirely in terms of RevealElement
 * and has no CodeMirror dependency.
 */
export function extractElements(state: EditorState): ExtractResult {
  const tree = syntaxTree(state);
  const elements: RevealElement[] = [];
  const nodes = new Map<number, SyntaxNode>();
  let nextId = 0;
  const inlineAncestorStack: number[] = [];
  const ordered: { element: RevealElement; digit: number }[] = [];
  // Set while walking a Table's own children (never nested - GFM tables
  // can't contain another table), so a TableRow's enter can tell whether
  // it's genuine (see tableModel.ts's genuineTableRows/tableRealEnd) without
  // recomputing the whole table's row list per row.
  let tableBoundaryEnd: number | null = null;
  // Set while walking a top-level blockquote that is a GitHub alert.
  let callout: { type: CalloutType; titleFrom: number; titleTo: number } | null = null;

  // Shared by the top-level QuoteMark case below and by FencedCode's own
  // handling of the QuoteMark children @lezer/markdown nests inside a fenced
  // code block that sits inside a blockquote (see the FencedCode case) — same
  // "does this marker actually start its line" check and same BlockquoteLine
  // element shape either way.
  function addBlockquoteLine(quoteMark: SyntaxNode): void {
    const line = state.doc.lineAt(quoteMark.from);
    const prefix = quoteMark.from === line.from ? quotePrefix(line.text) : null;
    if (!prefix) return;
    const id = nextId++;
    const isTitle = callout !== null && line.from === callout.titleFrom;
    elements.push({
      id,
      type: isTitle ? "CalloutTitle" : "BlockquoteLine",
      category: "block-marker",
      start: line.from,
      end: line.to,
      checkStart: line.from,
      checkEnd: isTitle ? line.to : line.from + prefix.length,
      parentId: null,
      quoteDepth: prefix.depth,
      ...(callout && { calloutType: callout.type }),
    });
    nodes.set(id, quoteMark);
  }

  tree.iterate({
    enter(node) {
      const type = node.name;

      if (HEADING_TYPES.has(type)) {
        const headerMark = node.node.getChild("HeaderMark");
        if (headerMark) {
          // The mandatory single space after the marker is part of the
          // marker span too (BEHAVIOR_SPEC.md worked example: "# A" reveals
          // the marker for a caret at offset 2, the boundary right after
          // the space).
          const markerLength = headerMark.to - headerMark.from + 1;
          const id = nextId++;
          elements.push({
            id,
            type,
            category: "block-marker",
            start: node.from,
            end: node.to,
            checkStart: node.from,
            checkEnd: Math.min(
              node.from + markerLength,
              node.to,
              state.doc.lineAt(node.from).to,
            ),
            parentId: null,
          });
          nodes.set(id, node.node);
        }
        return true;
      }

      // GitHub alerts cannot nest inside another element, so only a
      // blockquote directly in the document can be one.
      if (type === "Blockquote" && node.node.parent?.name === "Document") {
        const line = state.doc.lineAt(node.from);
        const calloutType = line.from === node.from ? calloutTypeOf(line.text) : null;
        if (calloutType) {
          callout = { type: calloutType, titleFrom: line.from, titleTo: line.to };
        }
        return true;
      }

      if (type === "QuoteMark") {
        addBlockquoteLine(node.node);
        return true;
      }

      if (type === "ListItem") {
        const marker = readListItemMarker(node.node, state);
        if (marker) {
          const id = nextId++;
          const line = state.doc.lineAt(marker.start);
          const element: RevealElement = {
            id,
            type: marker.type,
            category: "block-marker",
            start: line.from,
            end: line.to,
            checkStart: line.from,
            checkEnd: marker.end,
            parentId: null,
            indentDepth: indentDepth(state.sliceDoc(line.from, marker.start)),
            ...(marker.end === line.to && { empty: true }),
            ...(marker.checked !== undefined && { checked: marker.checked }),
          };
          elements.push(element);
          nodes.set(id, node.node);
          if (marker.digit !== null) ordered.push({ element, digit: marker.digit });
        }
        return true;
      }

      if (WHOLE_LINE_TYPES.has(type)) {
        const id = nextId++;
        elements.push({
          id,
          type,
          category: "block-marker",
          start: node.from,
          end: node.to,
          checkStart: node.from,
          checkEnd: node.to,
          parentId: null,
        });
        nodes.set(id, node.node);
        return true;
      }

      // A GFM table reveals wholly, like Image/HorizontalRule above (issue
      // #245). Its end is tableRealEnd, not node.to: @lezer/markdown's Table
      // extension absorbs any immediately-following non-blank line as a
      // bogus extra row with no re-check that it still looks tabular (see
      // tableModel.ts's comment) - the element must stop where the real
      // table does, not where the parser's own contaminated node happens to.
      // A genuine row's own children (TableCell etc., handled below) are
      // never walked: a cell's nested formatting (bold, a link, ...) is
      // rendered by the table widget itself from the syntax tree, not by the
      // general inline reveal mechanism, so it must not also surface here as
      // an independent inline element that could reveal on its own while the
      // table around it stays collapsed. A bogus trailing row is walked
      // normally instead (see the TableRow case below), so whatever's
      // actually in it - plain text today, but also bold/a link/... if it
      // has any - gets picked up exactly like ordinary paragraph content.
      if (type === "Table") {
        const id = nextId++;
        const end = tableRealEnd(state, node.node);
        elements.push({
          id,
          type,
          category: "block-marker",
          start: node.from,
          end,
          checkStart: node.from,
          checkEnd: end,
          parentId: null,
        });
        nodes.set(id, node.node);
        tableBoundaryEnd = end;
        return true;
      }

      if (type === "TableHeader") {
        return false;
      }

      if (type === "TableRow") {
        if (tableBoundaryEnd !== null && node.to <= tableBoundaryEnd) {
          return false;
        }
        return true;
      }

      if (type === "URL") {
        if (hasLinkOrImageAncestor(node.node)) {
          return true;
        }
        const parentId =
          inlineAncestorStack.length > 0
            ? inlineAncestorStack[inlineAncestorStack.length - 1]
            : null;
        const id = nextId++;
        elements.push({
          id,
          type,
          category: "inline",
          start: node.from,
          end: node.to,
          checkStart: node.from,
          checkEnd: node.to,
          parentId,
        });
        nodes.set(id, node.node);
        return true;
      }

      // CommonMark backslash escapes: @lezer/markdown already recognises
      // exactly the CommonMark rule (its own Escapable set is the ASCII
      // punctuation list backslash-escapes apply to, and it declines a
      // trailing backslash at the very end of the inline content) and emits
      // a 2-character leaf node (backslash + the escaped character) only
      // when that rule matches - a backslash before a letter, digit,
      // whitespace or end-of-line never becomes an Escape node and is left
      // as plain text needing no handling here. Escape doesn't fire inside
      // InlineCode/FencedCode content or a Link/Image URL either (verified
      // against the parser directly), matching CommonMark's "escapes don't
      // work in code spans, code blocks, or autolinks" rule with no extra
      // exclusion needed on this end. Non-nesting leaf, same as URL above:
      // it can sit inside an outer nesting element (so it takes that
      // element's id as parentId, to cascade-reveal with it) but never
      // becomes an ancestor itself.
      if (type === "Escape") {
        const parentId =
          inlineAncestorStack.length > 0
            ? inlineAncestorStack[inlineAncestorStack.length - 1]
            : null;
        const id = nextId++;
        elements.push({
          id,
          type,
          category: "inline",
          start: node.from,
          end: node.to,
          checkStart: node.from,
          checkEnd: node.to,
          parentId,
        });
        nodes.set(id, node.node);
        return true;
      }

      if (NESTING_INLINE_TYPES.has(type)) {
        // The parser reads an alert's `[!NOTE]` as a link label; it is the
        // title's marker instead.
        if (callout && node.from >= callout.titleFrom && node.to <= callout.titleTo) {
          return false;
        }
        const parentId =
          inlineAncestorStack.length > 0
            ? inlineAncestorStack[inlineAncestorStack.length - 1]
            : null;
        const id = nextId++;
        elements.push({
          id,
          type,
          category: "inline",
          start: node.from,
          end: node.to,
          checkStart: node.from,
          checkEnd: node.to,
          parentId,
        });
        nodes.set(id, node.node);
        inlineAncestorStack.push(id);
        return true;
      }

      // FencedCode is a whole-block reveal (rule 4's "reveals wholly, not
      // per-marker" case, generalised from a single line to a multi-line
      // block): the check span is the block's full extent, so a caret
      // anywhere inside it - fence lines or content - reveals the raw
      // source, fences included. No inline markdown parsing ever runs
      // inside it (CommonMark treats CodeText as a literal leaf already),
      // and returning false here keeps this walk from descending into it
      // too, so nothing downstream can mistake fenced content for markdown.
      if (type === "FencedCode") {
        const infoNode = node.node.getChild("CodeInfo");
        const id = nextId++;
        elements.push({
          id,
          type,
          category: "block-marker",
          start: node.from,
          end: node.to,
          checkStart: node.from,
          checkEnd: node.to,
          parentId: null,
          ...(infoNode && { infoString: state.sliceDoc(infoNode.from, infoNode.to) }),
        });
        nodes.set(id, node.node);
        // A fenced code block that sits inside a blockquote nests its
        // continuation lines' QuoteMark tokens as direct children of the
        // FencedCode node itself, not as siblings of it under the
        // Blockquote - so returning false below (to keep the block's own
        // content from ever being descended into and parsed as markdown)
        // would otherwise also skip these, losing the quote bar on every
        // line the code block occupies. They belong to the blockquote, not
        // to the code block, so they're picked up here explicitly before
        // the walk is cut off.
        for (const quoteMark of node.node.getChildren("QuoteMark")) {
          addBlockquoteLine(quoteMark);
        }
        return false;
      }

      return true;
    },
    leave(node) {
      if (NESTING_INLINE_TYPES.has(node.name)) {
        inlineAncestorStack.pop();
      }
      if (node.name === "Table") {
        tableBoundaryEnd = null;
      }
      if (node.name === "Blockquote" && node.node.parent?.name === "Document") {
        callout = null;
      }
    },
  });

  assignOrderedNumbers(state, ordered);

  return { elements, nodes };
}
