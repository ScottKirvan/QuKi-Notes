import { Prec, type EditorState, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { isEditMode } from "./reveal/editModeField";
import { tagRanges } from "./reveal/tags";

const TAP_SLOP_PX = 10;
const TAP_MAX_MS = 1500;

/**
 * The tag a plain primary-button press at (x, y) lands on, or null when the
 * press is not a tag tap: a selection exists, a modifier is held, or, while
 * editing, the caret is already inside that tag (the tag is then being edited
 * as text, the way a link with the caret in it shows its source and is not
 * followed).
 */
function tagUnderPress(view: EditorView, event: MouseEvent): string | null {
  if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return null;
  const target = event.target as Element | null;
  if (!target?.closest?.(".cm-quki-tag")) return null;
  const state: EditorState = view.state;
  if (!state.selection.main.empty) return null;
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
  const hit = tagRanges(state).find((t) => pos >= t.from && pos <= t.to);
  if (!hit) return null;
  const caret = state.selection.main.head;
  if (isEditMode(state) && caret >= hit.from && caret <= hit.to) return null;
  return hit.tag;
}

/**
 * A tap on a #tag calls `onTag`, in reading and edit mode alike, the way a
 * tap on a rendered link follows it. The press is swallowed so it neither
 * moves the caret nor starts editing; the tag opens on the click that follows
 * it, so a press that turns into a drag does nothing.
 */
export function tagTap(onTag: (tag: string) => void): Extension {
  let pending: { tag: string; x: number; y: number; at: number } | null = null;
  // A tag drawn inside a rendered table is a widget's own DOM, which the
  // editor's handlers never see.
  const tableTags = ViewPlugin.define((view) => {
    const onClick = (event: MouseEvent): void => {
      const el = (event.target as Element | null)?.closest?.<HTMLElement>(".cm-quki-tag[data-tag]");
      if (!el || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!view.state.selection.main.empty) return;
      event.preventDefault();
      onTag(el.dataset.tag!);
    };
    view.contentDOM.addEventListener("click", onClick);
    return { destroy: () => view.contentDOM.removeEventListener("click", onClick) };
  });
  return [tableTags, Prec.highest(
    EditorView.domEventHandlers({
      mousedown(event, view) {
        const tag = tagUnderPress(view, event);
        pending = tag === null ? null : { tag, x: event.clientX, y: event.clientY, at: Date.now() };
        if (tag === null) return false;
        event.preventDefault();
        return true;
      },
      click(event) {
        const press = pending;
        pending = null;
        if (!press || Date.now() - press.at > TAP_MAX_MS) return false;
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP_PX) return false;
        event.preventDefault();
        onTag(press.tag);
        return true;
      },
    }),
  )];
}
