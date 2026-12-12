import { isolateHistory } from "@codemirror/commands";
import type { EditorState, TransactionSpec } from "@codemirror/state";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatDate(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

export function formatTimestamp(at: Date): string {
  return `${formatDate(at)} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/**
 * Types `text` at the selection the way typing would (a selection is
 * replaced, the caret ends after the text), as a history step of its own so
 * one undo removes exactly the insert.
 */
export function insertTextSpec(state: EditorState, text: string): TransactionSpec {
  return {
    ...state.replaceSelection(text),
    scrollIntoView: true,
    userEvent: "input.insert",
    annotations: isolateHistory.of("full"),
  };
}
