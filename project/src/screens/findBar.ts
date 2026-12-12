import { EditorSelection, type StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CaseSensitive, ChevronDown, ChevronUp, X } from "lucide";
import type { BackDismissStack } from "../backDismissStack";
import { findField, setFind } from "../findHighlight";
import { findMatches, matchAtOrAfter, matchCountLabel, stepMatch, type FindMatch } from "../findMatches";
import { setIconButton } from "./icons";

export interface FindBarDeps {
  view: EditorView;
  /** Where the bar goes in the page: it is inserted in place, below the app bar. */
  place: (bar: HTMLElement) => void;
  backDismiss?: BackDismissStack;
  /** True while the editor is in edit mode, read when the bar opens so closing can give it back. */
  isEditMode: () => boolean;
  /** Puts the editor back in edit mode with the keyboard up. */
  focusEditor: () => void;
  /** Takes the keyboard down (Android keeps it up for a field that has just lost focus). */
  hideKeyboard: () => void;
}

export interface FindBar {
  /**
   * Opens the bar, or refocuses it when open. `prefill` replaces the query when given;
   * `wasEditMode` says whether the editor was in edit mode before whatever took its
   * focus (the More menu), and defaults to the editor's mode right now.
   */
  open: (prefill?: string, wasEditMode?: boolean) => void;
  /** Closes the bar; `restoreFocus` false when the editor itself is going away or being replaced. */
  close: (options?: { restoreFocus?: boolean }) => void;
  isOpen: () => boolean;
  /** Tells the bar the text changed, so the count and matches follow it. */
  onDocChanged: () => void;
}

const VISIBLE_MARGIN = 24;

function visibleInScroller(view: EditorView, pos: number): boolean {
  const coords = view.coordsAtPos(pos);
  if (coords === null) return false;
  const scroller = view.scrollDOM.getBoundingClientRect();
  return coords.top >= scroller.top + VISIBLE_MARGIN && coords.bottom <= scroller.bottom - VISIBLE_MARGIN;
}

export function createFindBar(deps: FindBarDeps): FindBar {
  const { view } = deps;
  const bar = document.createElement("div");
  bar.className = "find-bar";
  bar.setAttribute("role", "search");
  bar.setAttribute("aria-label", "Find in this QuKi");
  bar.hidden = true;

  const input = document.createElement("input");
  input.type = "text";
  input.className = "find-input";
  input.setAttribute("aria-label", "Find");
  input.placeholder = "Find";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.autocapitalize = "off";
  input.setAttribute("autocorrect", "off");
  input.enterKeyHint = "next";

  const count = document.createElement("span");
  count.className = "find-count";
  count.setAttribute("role", "status");
  count.setAttribute("aria-live", "polite");

  const button = (className: string, icon: Parameters<typeof setIconButton>[1], label: string): HTMLButtonElement => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `find-btn ${className}`;
    setIconButton(el, icon, label, 20);
    // Pressing a button must not take focus from the field: that would drop Android's keyboard.
    el.addEventListener("mousedown", (event) => event.preventDefault());
    return el;
  };
  const caseBtn = button("find-case", CaseSensitive, "Match case");
  caseBtn.setAttribute("aria-pressed", "false");
  const prevBtn = button("find-prev", ChevronUp, "Previous match");
  const nextBtn = button("find-next", ChevronDown, "Next match");
  const closeBtn = button("find-close", X, "Close find");
  bar.append(input, count, caseBtn, prevBtn, nextBtn, closeBtn);
  deps.place(bar);

  let open = false;
  let caseSensitive = false;
  let query = "";
  let wasEditMode = false;
  let unregisterBack: () => void = () => {};

  function snapshot(): { matches: readonly FindMatch[]; current: number } {
    const { matches, current } = view.state.field(findField);
    return { matches, current };
  }

  function show(matches: readonly FindMatch[], current: number, scroll: boolean): void {
    const match = matches[current];
    const effects: StateEffect<unknown>[] = [setFind.of({ matches, current })];
    if (scroll && match !== undefined && !visibleInScroller(view, match.from)) {
      effects.push(EditorView.scrollIntoView(EditorSelection.range(match.from, match.to), { y: "center" }));
    }
    view.dispatch({ effects });
    count.textContent = matchCountLabel(query, current, matches.length);
    const none = matches.length === 0;
    prevBtn.disabled = none;
    nextBtn.disabled = none;
  }

  /** Searches again from `anchor`: typing keeps the current match when it still matches. */
  function search(anchor: number, scroll: boolean): void {
    const matches = findMatches(view.state.doc.toString(), query, caseSensitive);
    show(matches, matchAtOrAfter(matches, anchor), scroll);
  }

  function anchorForRetyping(): number {
    const { matches, current } = snapshot();
    return matches[current]?.from ?? view.state.selection.main.from;
  }

  function step(direction: 1 | -1): void {
    const { matches, current } = snapshot();
    if (matches.length === 0) return;
    show(matches, stepMatch(current, matches.length, direction), true);
  }

  function close(options: { restoreFocus?: boolean } = {}): void {
    if (!open) return;
    open = false;
    bar.hidden = true;
    unregisterBack();
    unregisterBack = () => {};
    view.dispatch({ effects: setFind.of({ matches: [], current: -1 }) });
    if (options.restoreFocus === false) return;
    if (wasEditMode) deps.focusEditor();
    else {
      input.blur();
      deps.hideKeyboard();
    }
  }

  function openBar(prefill?: string, editModeBefore?: boolean): void {
    if (!open) {
      open = true;
      wasEditMode = editModeBefore ?? deps.isEditMode();
      bar.hidden = false;
      unregisterBack = deps.backDismiss?.push(() => close()) ?? (() => {});
    }
    if (prefill !== undefined && prefill !== "") input.value = prefill;
    query = input.value;
    input.focus();
    input.select();
    search(view.state.selection.main.from, true);
  }

  input.addEventListener("input", () => {
    query = input.value;
    search(anchorForRetyping(), true);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  caseBtn.addEventListener("click", () => {
    caseSensitive = !caseSensitive;
    caseBtn.setAttribute("aria-pressed", String(caseSensitive));
    search(anchorForRetyping(), true);
  });
  prevBtn.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));
  closeBtn.addEventListener("click", () => close());

  return {
    open: openBar,
    close,
    isOpen: () => open,
    onDocChanged: () => {
      if (open) search(anchorForRetyping(), false);
    },
  };
}
