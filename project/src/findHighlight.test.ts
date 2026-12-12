import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { buildDecorations } from "./reveal/decorations";
import { plainTextMode } from "./reveal/plainTextMode";
import { editModeField } from "./reveal/editModeField";
import { findField, findRevealAnchor, setFind } from "./findHighlight";

function stateWith(doc: string): EditorState {
  return EditorState.create({ doc, extensions: [markdown({ extensions: GFM }), plainTextMode, editModeField.init(() => false), findField] });
}

function classes(state: EditorState): Array<{ from: number; to: number; cls: string }> {
  const out: Array<{ from: number; to: number; cls: string }> = [];
  state.field(findField).decorations.between(0, state.doc.length, (from, to, value) => {
    out.push({ from, to, cls: (value.spec as { class: string }).class });
  });
  return out;
}

describe("findField", () => {
  it("marks every match and the current one distinctly", () => {
    const state = stateWith("a b a").update({ effects: setFind.of({ matches: [{ from: 0, to: 1 }, { from: 4, to: 5 }], current: 1 }) }).state;
    expect(classes(state)).toEqual([
      { from: 0, to: 1, cls: "cm-quki-find-match" },
      { from: 4, to: 5, cls: "cm-quki-find-current" },
    ]);
  });

  it("changes neither the text nor the selection", () => {
    const before = stateWith("a b a");
    const after = before.update({ effects: setFind.of({ matches: [{ from: 4, to: 5 }], current: 0 }) }).state;
    expect(after.doc.toString()).toBe("a b a");
    expect(after.selection.eq(before.selection)).toBe(true);
  });

  it("follows the text when it changes, and drops a match that was deleted", () => {
    let state = stateWith("a b a").update({ effects: setFind.of({ matches: [{ from: 0, to: 1 }, { from: 4, to: 5 }], current: 1 }) }).state;
    state = state.update({ changes: { from: 0, to: 2 } }).state;
    expect(classes(state)).toEqual([{ from: 2, to: 3, cls: "cm-quki-find-current" }]);
    expect(state.field(findField).current).toBe(0);
  });

  it("highlights nothing once cleared", () => {
    let state = stateWith("a").update({ effects: setFind.of({ matches: [{ from: 0, to: 1 }], current: 0 }) }).state;
    state = state.update({ effects: setFind.of({ matches: [], current: -1 }) }).state;
    expect(classes(state)).toEqual([]);
    expect(findRevealAnchor(state)).toBeNull();
  });
});

describe("a current match inside hidden source", () => {
  const doc = "see [the site](https://example.com/page) now";
  const urlAt = doc.indexOf("example");

  function hiddenRanges(state: EditorState): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    buildDecorations(state).between(0, state.doc.length, (from, to, value) => {
      if ((value.spec as { widget?: unknown }).widget !== undefined) out.push([from, to]);
    });
    return out;
  }

  it("collapses the link in reading mode when nothing is being found", () => {
    expect(hiddenRanges(stateWith(doc)).length).toBeGreaterThan(0);
  });

  it("reveals the link's source while its URL is the current match", () => {
    const state = stateWith(doc).update({ effects: setFind.of({ matches: [{ from: urlAt, to: urlAt + 7 }], current: 0 }) }).state;
    expect(findRevealAnchor(state)).toBe(urlAt);
    expect(hiddenRanges(state)).toEqual([]);
  });

  it("collapses it again when the current match is elsewhere", () => {
    const state = stateWith(doc).update({ effects: setFind.of({ matches: [{ from: 0, to: 3 }], current: 0 }) }).state;
    expect(hiddenRanges(state).length).toBeGreaterThan(0);
  });
});
