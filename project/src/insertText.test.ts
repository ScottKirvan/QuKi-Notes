import { history, undo, undoDepth } from "@codemirror/commands";
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { formatDate, formatTimestamp, insertTextSpec } from "./insertText";

describe("formatDate and formatTimestamp", () => {
  it("given a local date and time, when formatted, then they are zero-padded and 24-hour with no seconds", () => {
    const at = new Date(2026, 11, 2, 4, 5, 59);
    expect(formatDate(at)).toBe("2026-12-02");
    expect(formatTimestamp(at)).toBe("2026-12-02 04:05");
  });

  it("given the afternoon, when formatted, then the hour is 24-hour", () => {
    expect(formatTimestamp(new Date(2026, 0, 31, 14, 30))).toBe("2026-01-31 14:30");
  });
});

describe("insertTextSpec", () => {
  function apply(state: EditorState, text: string): EditorState {
    return state.update(insertTextSpec(state, text)).state;
  }

  it("given a caret, when text is inserted, then it lands there and the caret ends after it", () => {
    const state = EditorState.create({ doc: "ab", selection: { anchor: 1 } });
    const next = apply(state, "XY");
    expect(next.doc.toString()).toBe("aXYb");
    expect(next.selection.main.head).toBe(3);
  });

  it("given a selection, when text is inserted, then the selection is replaced", () => {
    const state = EditorState.create({ doc: "hello world", selection: EditorSelection.range(0, 5) });
    expect(apply(state, "2026-12-12").doc.toString()).toBe("2026-12-12 world");
  });

  it("given typing just before, when text is inserted and undone, then only the insert is removed", () => {
    let state = EditorState.create({ doc: "", extensions: [history()] });
    state = state.update({ changes: { from: 0, insert: "abc" }, selection: { anchor: 3 }, userEvent: "input.type" }).state;
    state = apply(state, " 2026-12-12");
    expect(undoDepth(state)).toBe(2);
    let undone = state;
    undo({ state, dispatch: (tr: Transaction) => (undone = tr.state) });
    expect(undone.doc.toString()).toBe("abc");
  });
});
