import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { StateField, type EditorState, type Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { extractElements } from "./extractElements";
import { computeRevealedIds, caretForReveal } from "./computeReveal";
import { plainTextMode } from "./plainTextMode";
import { editModeField, isEditMode } from "./editModeField";
import { findRevealAnchor } from "../findHighlight";
import { listPrefixLength } from "./listPrefix";
import { buildTableModel } from "./tableModel";
import { CalloutTitleWidget, calloutColour, type CalloutType } from "./callout";
import { linkParts } from "./linkParts";
import { numbersAreTags, tagRanges } from "./tags";
import {
  BulletWidget,
  CheckboxWidget,
  HorizontalRuleWidget,
  ImageWidget,
  LinkWidget,
  OrderedMarkerWidget,
  TableWidget,
} from "./widgets";

function headingLevel(type: string): number {
  return Number(type.slice(-1));
}

// Indents are in em so they scale with the editor's text size setting.
const QUOTE_INDENT_EM = 1;
const QUOTE_BAR_WIDTH_PX = 3;
const QUOTE_BAR_INSET_EM = 0.25;

// One 3px bar per nesting level, level K at (K-1)*16+4px, with the content
// indented 16px per level at the 16px text size — the Flutter editor's
// geometry. Consecutive quote lines' backgrounds meet, so a level's bar is
// continuous across the lines that share it. A callout's own level (always the
// outermost) is drawn in the callout's colour.
function quoteLineStyle(depth: number, calloutType?: CalloutType): string {
  const barOf = (colour: string): string => `linear-gradient(${colour}, ${colour})`;
  const quoteBar = barOf("var(--blockquote-border-color)");
  const images: string[] = [];
  const sizes: string[] = [];
  const positions: string[] = [];
  for (let level = 1; level <= depth; level++) {
    images.push(level === 1 && calloutType ? barOf(calloutColour(calloutType)) : quoteBar);
    sizes.push(`${QUOTE_BAR_WIDTH_PX}px 100%`);
    positions.push(`${(level - 1) * QUOTE_INDENT_EM + QUOTE_BAR_INSET_EM}em 0`);
  }
  return [
    `padding-left:${depth * QUOTE_INDENT_EM}em`,
    `background-image:${images.join(",")}`,
    `background-size:${sizes.join(",")}`,
    `background-position:${positions.join(",")}`,
    "background-repeat:no-repeat",
  ].join(";");
}

const LIST_INDENT_EM = 1;
// style.css's .cm-quki-marker width.
const LIST_MARKER_GUTTER_EM = 1.5;
// CodeMirror's own `.cm-line` left padding, which an inline padding-left
// replaces rather than adds to.
const EDITOR_LINE_INSET_PX = 6;

// A list line's marker widget fills the gutter at the line's first row,
// so the first row is pulled back by the gutter while every wrapped row
// starts at the padding edge, directly under the content.
function listLineDecoration(depth: number): Decoration {
  const indentEm = depth * LIST_INDENT_EM + LIST_MARKER_GUTTER_EM;
  return Decoration.line({
    class: "cm-quki-list-line",
    attributes: {
      style: `padding-left:calc(${EDITOR_LINE_INSET_PX}px + ${indentEm}em);text-indent:-${LIST_MARKER_GUTTER_EM}em`,
    },
  });
}

// A list-style line shown as raw source — revealed for editing, or never
// recognised by the parser — has no gutter to hang under, so its wrapped rows
// would fall back to the left margin. The class only marks the line; where
// the text starts depends on the font and on tab widths, so hangingIndent.ts
// measures that and sizes the float that pushes the wrapped rows over.
const hangLine = Decoration.line({ class: "cm-quki-hang" });

function rawListLineDecorations(
  state: EditorState,
  skipLines: ReadonlySet<number>,
): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (skipLines.has(line.from)) continue;
    if (listPrefixLength(line.text) === null) continue;
    ranges.push(hangLine.range(line.from));
  }
  return ranges;
}

function hideMarksAndStyle(
  ranges: Range<Decoration>[],
  node: SyntaxNode,
  markType: string,
  className: string,
): void {
  const marks = node.getChildren(markType);
  if (marks.length < 2) return;
  const open = marks[0];
  const close = marks[marks.length - 1];
  ranges.push(Decoration.replace({}).range(open.from, open.to));
  ranges.push(Decoration.replace({}).range(close.from, close.to));
  if (open.to < close.from) {
    ranges.push(
      Decoration.mark({ class: className }).range(open.to, close.from),
    );
  }
}

// The selection is drawn in a layer behind the text and a collapsed code
// span's background is opaque, so it would hide a selection running through
// it; this marks the selected part so the stylesheet can paint over the chip,
// and flags an end that reaches the chip's edge so the paint can also cover
// the chip's padding there.
function selectedCodeText(
  state: EditorState,
  node: SyntaxNode,
): Range<Decoration>[] {
  const marks = node.getChildren("CodeMark");
  if (marks.length < 2) return [];
  const textFrom = marks[0].to;
  const textTo = marks[marks.length - 1].from;
  const ranges: Range<Decoration>[] = [];
  for (const selected of state.selection.ranges) {
    const from = Math.max(selected.from, textFrom);
    const to = Math.min(selected.to, textTo);
    if (from >= to) continue;
    const classes = ["cm-quki-code-selected"];
    if (from === textFrom) classes.push("cm-quki-code-selected-start");
    if (to === textTo) classes.push("cm-quki-code-selected-end");
    ranges.push(Decoration.mark({ class: classes.join(" ") }).range(from, to));
  }
  return ranges;
}

// The Autolink extension's matched text carries its own scheme for
// http(s)/mailto/xmpp, but a bare "www." match and a bare email address have
// none — those two need a scheme prepended before the text is usable as an
// href.
function autolinkHref(raw: string): string {
  if (
    raw.startsWith("http://") ||
    raw.startsWith("https://") ||
    raw.startsWith("mailto:") ||
    raw.startsWith("xmpp:")
  ) {
    return raw;
  }
  if (raw.startsWith("www.")) {
    return `http://${raw}`;
  }
  return `mailto:${raw}`;
}

// Mirrors selectedCodeText's fix for InlineCode: the block's own background
// is opaque and sits in the text layer, above the (behind-text) selection
// layer, so it would otherwise hide a selection running through it. Unlike
// the inline chip, the block content carries no extra horizontal padding of
// its own, so no start/end edge case is needed - the plain mark covers
// exactly the selected characters.
function selectedCodeBlockText(
  state: EditorState,
  from: number,
  to: number,
): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  for (const selected of state.selection.ranges) {
    const start = Math.max(selected.from, from);
    const end = Math.min(selected.to, to);
    if (start >= end) continue;
    ranges.push(Decoration.mark({ class: "cm-quki-code-selected" }).range(start, end));
  }
  return ranges;
}

// Collapses a fenced code block's opening and closing fence lines and
// backgrounds every line of the block, fence lines included. Only ever
// called when the block isn't revealed - see the "FencedCode" case below.
//
// Each fence line's marker text (and info string) is hidden in place,
// leaving the line's own newline untouched: CodeMirror refuses a decoration
// from a ViewPlugin (this reveal engine's decoration source) that replaces a
// line break - only a StateField may do that - so the fence line can't be
// erased outright the way a single-line marker can. Left blank and painted
// with the same background as the content lines, it reads as the top/bottom
// edge of one continuous block instead of a bare gap.
function fencedCodeDecorations(
  state: EditorState,
  node: SyntaxNode,
  nonHangingLines: Set<number>,
): Range<Decoration>[] {
  const marks = node.getChildren("CodeMark");
  if (marks.length < 2) return [];
  const openLine = state.doc.lineAt(marks[0]!.from);
  const closeLine = state.doc.lineAt(marks[marks.length - 1]!.from);

  const ranges: Range<Decoration>[] = [
    Decoration.replace({}).range(openLine.from, openLine.to),
    Decoration.replace({}).range(closeLine.from, closeLine.to),
  ];

  for (let n = openLine.number; n <= closeLine.number; n++) {
    const line = state.doc.line(n);
    ranges.push(Decoration.line({ class: "cm-quki-codeblock-line" }).range(line.from));
    nonHangingLines.add(line.from);
  }

  const contentFrom = openLine.to + 1;
  const contentTo = closeLine.from - 1;
  if (contentFrom < contentTo) {
    ranges.push(...selectedCodeBlockText(state, contentFrom, contentTo));
  }

  return ranges;
}

function readLabelAndUrl(
  node: SyntaxNode,
  state: EditorState,
): { label: string; url: string } {
  // Both Link and Image share this shape: LinkMark("[" or "!["), label
  // content, LinkMark("]"), LinkMark("("), URL, LinkMark(")").
  const hasLabel = node.getChildren("LinkMark").length >= 2;
  const { labelFrom, labelTo, destination } = linkParts(node);
  const label = hasLabel ? state.sliceDoc(labelFrom, labelTo) : "";
  const url = destination ? state.sliceDoc(destination.from, destination.to) : "";
  return { label, url };
}

export function buildDecorations(state: EditorState): DecorationSet {
  if (state.field(plainTextMode)) {
    // Rule 6: plain-text mode reveals nothing and collapses nothing — the
    // whole buffer is raw source with no decorations at all.
    return Decoration.none;
  }

  const { elements, nodes } = extractElements(state);
  // Rule 6's caret===null contract, reused here: outside real edit mode the
  // caret's position (main.ts's loadDocumentIntoEditor always resets it to
  // { anchor: 0 } on load, including for an existing QuKi opened straight
  // into reading mode) is not a meaningful editing position, so nothing
  // should reveal on account of it - every other decoration below (list
  // collapse, checkboxes, images, ...) still applies normally, since it
  // only depends on `revealed`, not on plain-text mode's separate
  // Decoration.none early return above.
  // The find bar's current match reveals its element's source (a link's URL, a
  // marker) so the match is visible, as if the caret were there.
  const findAnchor = findRevealAnchor(state);
  const caret = findAnchor ?? (isEditMode(state) ? caretForReveal(state.selection.main) : null);
  const revealedIds = computeRevealedIds(elements, caret);

  const ranges: Range<Decoration>[] = [];
  const nonHangingLines = new Set<number>();

  for (const element of elements) {
    const node = nodes.get(element.id);
    if (!node) continue;
    const revealed = revealedIds.has(element.id);

    switch (element.type) {
      case "ATXHeading1":
      case "ATXHeading2":
      case "ATXHeading3":
      case "ATXHeading4":
      case "ATXHeading5":
      case "ATXHeading6": {
        const level = headingLevel(element.type);
        ranges.push(
          // A replace widget (a link, a bare URL, an image) that ends exactly
          // where a non-inclusive mark ends is drawn outside that mark, so a
          // heading ending in a link would draw the link at body size.
          Decoration.mark({
            class: `cm-quki-heading cm-quki-heading-${level}`,
            inclusiveEnd: true,
          }).range(element.start, element.end),
        );
        if (!revealed) {
          ranges.push(
            Decoration.replace({}).range(element.checkStart, element.checkEnd),
          );
        }
        break;
      }

      case "BulletItem":
        if (!revealed) {
          ranges.push(
            Decoration.replace({ widget: new BulletWidget() }).range(
              element.checkStart,
              element.checkEnd,
            ),
            listLineDecoration(element.indentDepth ?? 0).range(element.start),
          );
          nonHangingLines.add(element.start);
        }
        break;

      case "TaskItem":
        if (!revealed) {
          ranges.push(
            Decoration.replace({
              widget: new CheckboxWidget(element.checked === true),
            }).range(element.checkStart, element.checkEnd),
            listLineDecoration(element.indentDepth ?? 0).range(element.start),
          );
          nonHangingLines.add(element.start);
        }
        if (element.checked && element.checkEnd < element.end) {
          ranges.push(
            Decoration.mark({ class: "cm-quki-checked-text" }).range(
              element.checkEnd,
              element.end,
            ),
          );
        }
        break;

      case "OrderedItem":
        if (!revealed && element.orderedNumber !== undefined) {
          ranges.push(
            Decoration.replace({
              widget: new OrderedMarkerWidget(element.orderedNumber),
            }).range(element.checkStart, element.checkEnd),
            listLineDecoration(element.indentDepth ?? 0).range(element.start),
          );
          nonHangingLines.add(element.start);
        }
        break;

      case "BlockquoteLine": {
        if (element.checkEnd < element.end && !element.calloutType) {
          ranges.push(
            Decoration.mark({ class: "cm-quki-quote-text" }).range(
              element.checkEnd,
              element.end,
            ),
          );
        }
        if (!revealed) {
          ranges.push(
            Decoration.replace({}).range(element.checkStart, element.checkEnd),
          );
          ranges.push(
            Decoration.line({
              class: element.calloutType ? "cm-quki-quote cm-quki-callout" : "cm-quki-quote",
              attributes: { style: quoteLineStyle(element.quoteDepth ?? 1, element.calloutType) },
            }).range(element.start),
          );
        }
        break;
      }

      case "CalloutTitle": {
        if (!revealed && element.calloutType) {
          ranges.push(
            Decoration.replace({
              widget: new CalloutTitleWidget(element.calloutType),
            }).range(element.start, element.end),
            Decoration.line({
              class: "cm-quki-quote cm-quki-callout",
              attributes: { style: quoteLineStyle(1, element.calloutType) },
            }).range(element.start),
          );
        }
        break;
      }

      case "HorizontalRule": {
        nonHangingLines.add(state.doc.lineAt(element.start).from);
        if (!revealed) {
          ranges.push(
            Decoration.replace({ widget: new HorizontalRuleWidget() }).range(
              element.start,
              element.end,
            ),
          );
        }
        break;
      }

      case "Image": {
        if (!revealed) {
          const { label, url } = readLabelAndUrl(node, state);
          ranges.push(
            Decoration.replace({ widget: new ImageWidget(label, url) }).range(
              element.start,
              element.end,
            ),
          );
        }
        break;
      }

      case "StrongEmphasis":
        if (!revealed) {
          hideMarksAndStyle(ranges, node, "EmphasisMark", "cm-quki-strong");
        }
        break;

      case "Emphasis":
        if (!revealed) {
          hideMarksAndStyle(ranges, node, "EmphasisMark", "cm-quki-em");
        }
        break;

      case "Strikethrough":
        if (!revealed) {
          hideMarksAndStyle(
            ranges,
            node,
            "StrikethroughMark",
            "cm-quki-strike",
          );
        }
        break;

      case "InlineCode":
        if (!revealed) {
          hideMarksAndStyle(ranges, node, "CodeMark", "cm-quki-code");
          ranges.push(...selectedCodeText(state, node));
        }
        break;

      // CommonMark backslash escape: hide just the backslash, leaving the
      // escaped character as ordinary text with no styling of its own - it
      // took away the character's markdown meaning, but the character
      // itself isn't otherwise special. Revealed (caret inside), nothing is
      // hidden and the raw two-character source shows, same convention as
      // every other inline element here.
      case "Escape":
        if (!revealed) {
          ranges.push(Decoration.replace({}).range(element.start, element.start + 1));
        }
        break;

      case "Link": {
        if (!revealed) {
          const { label, url } = readLabelAndUrl(node, state);
          ranges.push(
            Decoration.replace({ widget: new LinkWidget(label, url) }).range(
              element.start,
              element.end,
            ),
          );
        }
        break;
      }

      case "URL": {
        if (!revealed) {
          const raw = state.sliceDoc(element.start, element.end);
          ranges.push(
            Decoration.replace({
              widget: new LinkWidget(raw, autolinkHref(raw)),
            }).range(element.start, element.end),
          );
        }
        break;
      }

      // Render-only, issue #245: the table renders as a real <table> widget
      // while collapsed and reverts wholly to raw source the moment the
      // caret enters it, same as Image/HorizontalRule above. Spans multiple
      // lines, so the replace decoration must be block-level.
      case "Table": {
        if (!revealed) {
          const model = buildTableModel(state, node);
          ranges.push(
            Decoration.replace({ widget: new TableWidget(model, state.field(numbersAreTags, false) ?? false), block: true }).range(
              element.start,
              element.end,
            ),
          );
        }
        break;
      }

      case "FencedCode": {
        if (!revealed) {
          ranges.push(...fencedCodeDecorations(state, node, nonHangingLines));
        }
        break;
      }

      default:
        break;
    }
  }

  ranges.push(...rawListLineDecorations(state, nonHangingLines));

  const collapsedTables = elements.filter((el) => el.type === "Table" && !revealedIds.has(el.id));
  for (const tag of tagRanges(state)) {
    if (collapsedTables.some((table) => tag.from >= table.start && tag.to <= table.end)) continue;
    ranges.push(Decoration.mark({ class: "cm-quki-tag" }).range(tag.from, tag.to));
  }

  return Decoration.set(ranges, true);
}

// CodeMirror forbids a ViewPlugin from supplying block-level decorations
// (the table widget, spanning multiple lines, needs one) - only a StateField
// may. buildDecorations() itself stays the single pure source of truth (and
// what the test suite exercises directly); this just partitions its output
// for the two different extension points that actually register it with the
// live view. Written generically over any `block: true` spec, not
// table-specific, so another whole-element block widget added later needs no
// change here.
function splitByBlock(decorations: DecorationSet, docLength: number): { line: DecorationSet; block: DecorationSet } {
  const line: Range<Decoration>[] = [];
  const block: Range<Decoration>[] = [];
  decorations.between(0, docLength, (from, to, value) => {
    const isBlock = (value.spec as { block?: boolean }).block === true;
    (isBlock ? block : line).push(value.range(from, to));
  });
  return { line: Decoration.set(line, true), block: Decoration.set(block, true) };
}

function revealInputsChanged(prev: EditorState, next: EditorState): boolean {
  return (
    !prev.doc.eq(next.doc) ||
    !prev.selection.eq(next.selection) ||
    prev.field(plainTextMode) !== next.field(plainTextMode) ||
    prev.field(numbersAreTags, false) !== next.field(numbersAreTags, false) ||
    prev.field(editModeField, false) !== next.field(editModeField, false) ||
    findRevealAnchor(prev) !== findRevealAnchor(next) ||
    // @codemirror/language only parses a document's opening slice
    // synchronously; the rest completes later off an idle callback and
    // reaches the view as a transaction that touches none of the above -
    // without this, content past that initial slice stays rendered against
    // the stale, incomplete tree the field was first created with.
    syntaxTree(prev) !== syntaxTree(next)
  );
}

export const revealPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = splitByBlock(buildDecorations(view.state), view.state.doc.length).line;
    }

    update(update: ViewUpdate): void {
      if (revealInputsChanged(update.startState, update.state)) {
        this.decorations = splitByBlock(buildDecorations(update.state), update.state.doc.length).line;
      }
    }
  },
  {
    decorations: (instance) => instance.decorations,
  },
);

export const blockRevealField = StateField.define<DecorationSet>({
  create(state) {
    return splitByBlock(buildDecorations(state), state.doc.length).block;
  },
  update(value, tr) {
    if (!revealInputsChanged(tr.startState, tr.state)) return value;
    return splitByBlock(buildDecorations(tr.state), tr.state.doc.length).block;
  },
  provide: (field) => EditorView.decorations.from(field),
});
