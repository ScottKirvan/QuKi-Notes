import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState, TransactionSpec } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { linkParts } from "./reveal/linkParts";

const TEXT_ESCAPES = /[\\[\]]/g;
const ESCAPABLE = /\\([!-/:-@[-`{-~])/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOST_AND_PORT = /^[^:]*\.[^:]*:\d+(?:[/?#]|$)/;
const FILE_EXTENSIONS = new Set([
  "md", "txt", "png", "jpg", "jpeg", "gif", "webp", "svg", "pdf", "html", "htm", "doc", "docx", "json", "csv", "zip", "js", "ts", "css",
]);
const BARE_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,})(?::\d+)?$/i;

/** Link text with the characters that would end or break the label backslash-escaped. Emphasis typed in the text stays emphasis. */
export function escapeLinkText(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").replace(TEXT_ESCAPES, "\\$&");
}

/**
 * The address as the user should mean it: a bare domain such as `example.com`
 * gets `https://`; anything with a scheme (`mailto:`, `tel:`, `http:`), a
 * relative or absolute path, `#` or `?` is left as typed.
 */
export function normaliseAddress(address: string): string {
  const trimmed = address.trim();
  if (trimmed === "" || (SCHEME.test(trimmed) && !HOST_AND_PORT.test(trimmed)) || /^[/.#?]/.test(trimmed)) return trimmed;
  const match = BARE_HOST.exec(trimmed.split(/[/?#]/)[0]!);
  if (match === null || FILE_EXTENSIONS.has(match[1]!.toLowerCase())) return trimmed;
  return `https://${trimmed}`;
}

/**
 * The address as a link destination that parses as one URL: whitespace,
 * control characters, `<`, `>` and backslashes are percent-encoded, and so
 * are parentheses when they are not balanced. (Angle-bracket destinations are
 * not used: the editor opens a link from its destination's raw text.)
 */
export function encodeDestination(address: string): string {
  const balanced = new Set<number>();
  const open: number[] = [];
  const chars = Array.from(address);
  chars.forEach((ch, i) => {
    if (ch === "(") open.push(i);
    else if (ch === ")") {
      const match = open.pop();
      if (match !== undefined) {
        balanced.add(match);
        balanced.add(i);
      }
    }
  });
  return chars
    .map((ch, i) => {
      if ((ch === "(" || ch === ")") && !balanced.has(i)) return ch === "(" ? "%28" : "%29";
      if (/[\s<>\\]/.test(ch) || ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) return encodeURIComponent(ch);
      return ch;
    })
    .join("");
}

/** `[text](address)`, or null when the address is empty. Empty text falls back to the address. */
export function formatLink(text: string, address: string): string | null {
  const normalised = normaliseAddress(address);
  if (normalised === "") return null;
  const label = text.trim() === "" ? normalised : text;
  return `[${escapeLinkText(label)}](${encodeDestination(normalised)})`;
}

/** An existing inline link `[label](destination "title")` the editor can change safely. */
export interface LinkTarget {
  from: number;
  to: number;
  labelFrom: number;
  labelTo: number;
  destFrom: number;
  destTo: number;
  /** The label as the reader sees it: escapes resolved, emphasis and other marks dropped. */
  text: string;
  /** The destination as written, angle brackets and escapes resolved. */
  address: string;
}

function visibleText(state: EditorState, from: number, to: number, node: SyntaxNode): string {
  let out = "";
  let at = from;
  const marks = new Set(["EmphasisMark", "CodeMark", "StrikethroughMark"]);
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.to <= from || child.from >= to) continue;
    if (child.name === "LinkMark" || child.name === "URL") continue;
    if (child.from > at) out += state.sliceDoc(at, child.from);
    if (child.name === "Escape") out += state.sliceDoc(child.from + 1, child.to);
    else if (!marks.has(child.name)) out += visibleText(state, Math.max(from, child.from), Math.min(to, child.to), child);
    at = Math.max(at, child.to);
  }
  if (at < to) out += state.sliceDoc(at, to);
  return out;
}

function addressText(raw: string): string {
  const inner = raw.startsWith("<") && raw.endsWith(">") && raw.length >= 2 ? raw.slice(1, -1) : raw;
  return inner.replace(ESCAPABLE, "$1");
}

/**
 * The inline link around the selection, or null. Reference-style links
 * (`[a][ref]`), autolinks (`<https://x>`), bare URLs and images are not
 * editable here (they have no label-and-address pair that can be rewritten in
 * place), so they give null and Link inserts a new link instead.
 */
export function findLinkAt(state: EditorState, from: number = state.selection.main.from, to: number = from === state.selection.main.from ? state.selection.main.to : from): LinkTarget | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 0);
  while (node !== null && node.name !== "Link") {
    if (node.name === "Image") return null;
    node = node.parent;
  }
  if (node === null) return null;
  const strictlyInside = from === to ? from > node.from && from < node.to : from >= node.from && to <= node.to;
  if (!strictlyInside) return null;
  if (node.getChild("LinkLabel") !== null) return null;
  const marks = node.getChildren("LinkMark");
  if (marks.length !== 4) return null;
  const { labelFrom, labelTo, destination } = linkParts(node);
  const destFrom = destination?.from ?? marks[2]!.to;
  const destTo = destination?.to ?? marks[2]!.to;
  return {
    from: node.from,
    to: node.to,
    labelFrom,
    labelTo,
    destFrom,
    destTo,
    text: visibleText(state, labelFrom, labelTo, node),
    address: addressText(state.sliceDoc(destFrom, destTo)),
  };
}

function linkSpec(changes: ChangeSpec, caret: number): TransactionSpec {
  return {
    changes,
    selection: { anchor: caret },
    scrollIntoView: true,
    userEvent: "input.insert",
    annotations: isolateHistory.of("full"),
  };
}

/** Writes a new link at the selection, replacing it; null when the address is empty. */
export function linkInsertSpec(state: EditorState, text: string, address: string): TransactionSpec | null {
  const link = formatLink(text, address);
  if (link === null) return null;
  const { from, to } = state.selection.main;
  return linkSpec({ from, to, insert: link }, from + link.length);
}

/**
 * Applies the dialog's text and address to an existing link. A part left as
 * it was shown stays exactly as written (emphasis in the label, the form of
 * the destination, a title); a part the user changed is written fresh.
 */
export function linkEditSpec(state: EditorState, target: LinkTarget, text: string, address: string): TransactionSpec | null {
  const changes: Array<{ from: number; to: number; insert: string }> = [];
  const addressChanged = address !== target.address;
  const finalAddress = addressChanged ? normaliseAddress(address) : target.address;
  if (finalAddress.trim() === "") return null;
  if (addressChanged) changes.push({ from: target.destFrom, to: target.destTo, insert: encodeDestination(finalAddress) });
  if (text !== target.text) {
    const label = text.trim() === "" ? finalAddress : text;
    changes.push({ from: target.labelFrom, to: target.labelTo, insert: escapeLinkText(label) });
  }
  if (changes.length === 0) return { selection: { anchor: state.selection.main.head } };
  const length = changes.reduce((sum, c) => sum + c.insert.length - (c.to - c.from), 0);
  return linkSpec(changes, target.to + length);
}

/** Replaces the link with its label as written, so the text stays and the markup goes. */
export function linkRemoveSpec(state: EditorState, target: LinkTarget): TransactionSpec {
  const label = state.sliceDoc(target.labelFrom, target.labelTo);
  return linkSpec({ from: target.from, to: target.to, insert: label }, target.from + label.length);
}
