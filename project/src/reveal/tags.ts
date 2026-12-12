import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { StateEffect, StateField } from "@codemirror/state";
import { findTags } from "quki-core";

export const setNumbersAreTags = StateEffect.define<boolean>();

/** The "Treat numbers like #2026 as tags" setting, live in the editor state. */
export const numbersAreTags = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setNumbersAreTags)) value = effect.value;
    return value;
  },
});

export interface TagRange {
  from: number;
  to: number;
  /** As written, `#` included. */
  tag: string;
}

// A `#` here is code, a destination, a label or markup, never a tag.
const NOT_TEXT = new Set([
  "InlineCode",
  "CodeText",
  "CodeMark",
  "CodeInfo",
  "FencedCode",
  "CodeBlock",
  "Link",
  "Image",
  "URL",
  "Autolink",
  "LinkReference",
  "LinkLabel",
  "LinkTitle",
  "HTMLBlock",
  "HTMLTag",
  "CommentBlock",
  "Comment",
  "ProcessingInstruction",
  "ProcessingInstructionBlock",
  "HeaderMark",
  "Escape",
]);

/** The #tags in the document: the shape rules from quki-core, minus anything the markdown parser says is not plain text. */
export function tagRanges(state: EditorState): TagRange[] {
  const tree = syntaxTree(state);
  const numbers = state.field(numbersAreTags, false) ?? false;
  const ranges: TagRange[] = [];
  const inText = (pos: number): boolean => {
    for (let node: { name: string; parent: unknown } | null = tree.resolveInner(pos, 1); node; node = node.parent as typeof node) {
      if (NOT_TEXT.has(node.name)) return false;
    }
    return true;
  };
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (!line.text.includes("#")) continue;
    for (const t of findTags(line.text, { numbers })) {
      const from = line.from + t.start;
      const to = line.from + t.end;
      if (inText(from) && inText(to - 1)) ranges.push({ from, to, tag: t.tag });
    }
  }
  return ranges;
}
