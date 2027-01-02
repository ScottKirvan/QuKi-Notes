import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { markdownEditing } from "./markdownEditing";
import { continueListOnEnter } from "./continueListOnEnter";

// "|" marks the caret (one or more); returns the document with "|" at each caret afterwards.
function enter(marked: string): string {
  const carets: number[] = [];
  let doc = "";
  for (const ch of marked) {
    if (ch === "|") carets.push(doc.length);
    else doc += ch;
  }
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create(carets.map((c) => EditorSelection.cursor(c))),
    extensions: [markdownEditing()],
  });
  let next: EditorState | null = null;
  const handled = continueListOnEnter({ state, dispatch: (tr: Transaction) => (next = tr.state) });
  if (!handled || !next) throw new Error("Enter not handled");
  const after: EditorState = next;
  let out = after.doc.toString();
  const heads = after.selection.ranges.map((r) => r.head).sort((a, b) => b - a);
  for (const h of heads) out = out.slice(0, h) + "|" + out.slice(h);
  return out;
}

const LONG = "This is a long first item. It has several sentences. It keeps going so that it wraps on a phone.";

describe("Enter in a list adds one line break and the marker, never a blank line (BEHAVIOR_SPEC.md §4)", () => {
  const kinds: [string, (n: number) => string, string][] = [
    ["bullet", () => "- ", "- "],
    ["task", () => "- [ ] ", "- [ ] "],
    ["quote", () => "> ", "> "],
    ["ordered", (n) => `${n}. `, ""],
  ];
  for (const [name, marker] of kinds) {
    const m = (n: number): string => marker(n);
    for (const sep of ["\n", "\n\n"]) {
      const label = `${name} list, items separated by ${sep === "\n" ? "a line break" : "a blank line"}`;
      const build = (a: string, b: string, c: string): string => `${m(1)}${a}${sep}${m(2)}${b}${sep}${m(3)}${c}`;
      const ordered = name === "ordered";
      const newMarker = (n: number): string => m(n);

      it(`${label}: at the end of the first item`, () => {
        const got = enter(build("one|", "two", "three"));
        const expected = ordered
          ? `1. one\n2. |${sep}3. two${sep}4. three`
          : `${m(1)}one\n${newMarker(0)}|${sep}${m(2)}two${sep}${m(3)}three`;
        expect(got).toBe(expected);
      });

      it(`${label}: at the end of a middle item`, () => {
        const got = enter(build("one", "two|", "three"));
        const expected = ordered
          ? `1. one${sep}2. two\n3. |${sep}4. three`
          : `${m(1)}one${sep}${m(2)}two\n${newMarker(0)}|${sep}${m(3)}three`;
        expect(got).toBe(expected);
      });

      it(`${label}: at the end of the last item`, () => {
        const got = enter(build("one", "two", "three|"));
        const expected = ordered
          ? `1. one${sep}2. two${sep}3. three\n4. |`
          : `${m(1)}one${sep}${m(2)}two${sep}${m(3)}three\n${newMarker(0)}|`;
        expect(got).toBe(expected);
      });

      it(`${label}: a long multi-sentence first item`, () => {
        const got = enter(`${m(1)}${LONG}|${sep}${m(2)}two`);
        const expected = ordered
          ? `1. ${LONG}\n2. |${sep}3. two`
          : `${m(1)}${LONG}\n${newMarker(0)}|${sep}${m(2)}two`;
        expect(got).toBe(expected);
      });
    }
  }

  it("a loose list inside a quote adds no blank quoted line", () => {
    expect(enter("> - one|\n>\n> - two")).toBe("> - one\n> - |\n>\n> - two");
  });

  it("nested items in a loose list add no blank line", () => {
    expect(enter("- a\n\n\t- b|\n\n\t- c")).toBe("- a\n\n\t- b\n\t- |\n\n\t- c");
    expect(enter("- a\n\n\t- b\n\n\t- c|")).toBe("- a\n\n\t- b\n\n\t- c\n\t- |");
  });
  it("splits an item when Enter is in the middle, in a loose list", () => {
    expect(enter("- [ ] one| two\n\n- [ ] x")).toBe("- [ ] one\n- [ ] | two\n\n- [ ] x");
  });

  it("Enter on an empty item still ends the list", () => {
    expect(enter("- a\n\n- |")).toBe("- a\n\n|");
    expect(enter("- [ ] a\n- [ ] |")).toBe("- [ ] a\n|");
    expect(enter("1. a\n2. |")).toBe("1. a\n|");
  });

  it("ordered numbers still increment", () => {
    expect(enter("1. a\n\n2. b|\n\n3. c")).toBe("1. a\n\n2. b\n3. |\n\n4. c");
  });
});
