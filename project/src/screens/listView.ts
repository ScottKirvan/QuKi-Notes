import { ArrowLeft, BookmarkX, CircleHelp, Plus, Settings } from "lucide";
import { findMatches, isPinned, orderItems, planMove, type ListOrder, type QuKiSummary, type SearchMatch, type SnippetRange } from "quki-core";

import { guardLatest } from "../asyncGuard";
import type { RoutedStore } from "../notebookRouter";
import { readRowPreview, type RowPreview } from "../preview";
import { recordFailure } from "../failureLog";
import { formatRelativeTime } from "../relativeTime";
import type { ActionRegistry } from "./actionRegistry";
import { setIconButton } from "./icons";
import { attachRowDrag } from "./rowDrag";
import { createRowMarks } from "./rowMarks";
import { createRowSelfDestruct, tickRowSelfDestructs } from "./rowSelfDestruct";
import { attachSwipeTray } from "./swipeTray";
import type { TrayAction } from "./trayActions";

export interface ListViewCallbacks {
  /** Flushes the current editor, opens the given QuKi, and returns to the editor. */
  onOpenQuKi: (id: string) => Promise<void>;
  /** Flushes the current editor and resets it to a blank, unsaved QuKi. */
  onNewQuKi: () => Promise<void>;
  onOpenSettings: () => void;
  /** BEHAVIOR_SPEC.md §5: the list's own Help action, opening the same help/about dialog as the editor's. */
  onOpenHelp: (opener: HTMLElement) => void;
  /** The buttons in a row's swipe tray (BEHAVIOR_SPEC.md §5), drawn in order; later features register theirs. */
  trayActions: ActionRegistry<TrayAction>;
  onBack: () => void;
  /** Clears every dog-ear (BEHAVIOR_SPEC.md §4 "Dog-ear and flipping"); the list re-reads after it. */
  onUnfoldAll: () => Promise<void>;
  /** The notebook tabs (BEHAVIOR_SPEC.md section 5 "Notebooks"), drawn under the header; they decide for themselves when to show. */
  notebookTabs?: { element: HTMLElement; refresh: () => Promise<void> };
  /** Runs each time the list opens, before it reads the folder (the self-destruct check, STORAGE_CONTRACT.md rule 27). */
  beforeOpen?: () => Promise<void>;
  /** A drag could not be saved. */
  onReorderError: (error: unknown) => void;
}

export interface ListView {
  element: HTMLElement;
  /** BEHAVIOR_SPEC.md §5: "The list refreshes from the folder each time it opens." */
  /** `query` fills the search box before the list reads the folder (a tapped #tag, BEHAVIOR_SPEC.md §4 "Tags"). */
  open: (query?: string) => Promise<void>;
  /** Re-reads the folder for the rows on screen, keeping the search text. */
  reload: () => Promise<void>;
  /** Redraws the self-destruct times on screen in place; main.ts calls it once a second while the list is showing. */
  tick: (now: number) => void;
}

function showHighlighted(target: HTMLElement, text: string, highlights: readonly SnippetRange[]): void {
  target.replaceChildren();
  let at = 0;
  for (const { start, end } of highlights) {
    if (start > at) target.append(text.slice(at, start));
    const hit = document.createElement("mark");
    hit.className = "search-hit";
    hit.textContent = text.slice(start, end);
    target.append(hit);
    at = end;
  }
  if (at < text.length) target.append(text.slice(at));
}

interface ListEntry extends SearchMatch {
  preview: RowPreview | null;
}

export function createListView(store: RoutedStore, container: HTMLElement, callbacks: ListViewCallbacks): ListView {
  container.innerHTML = `
    <header class="view-header">
      <button type="button" class="back-btn"></button>
      <h1>QuKis</h1>
      <div class="view-actions">
        <button type="button" class="unfold-all-btn" hidden></button>
        <button type="button" class="new-btn"></button>
        <button type="button" class="help-btn"></button>
        <button type="button" class="settings-btn"></button>
      </div>
    </header>
    <div class="notebook-tabs-slot"></div>
    <div class="search-bar">
      <input type="search" class="search-input" placeholder="Search QuKis" aria-label="Search QuKis" />
    </div>
    <div class="list-body"></div>
  `;

  const backBtn = container.querySelector<HTMLButtonElement>(".back-btn")!;
  const unfoldAllBtn = container.querySelector<HTMLButtonElement>(".unfold-all-btn")!;
  const newBtn = container.querySelector<HTMLButtonElement>(".new-btn")!;
  const helpBtn = container.querySelector<HTMLButtonElement>(".help-btn")!;
  const settingsBtn = container.querySelector<HTMLButtonElement>(".settings-btn")!;
  const searchInput = container.querySelector<HTMLInputElement>(".search-input")!;
  const listBody = container.querySelector<HTMLDivElement>(".list-body")!;
  if (callbacks.notebookTabs) container.querySelector(".notebook-tabs-slot")!.append(callbacks.notebookTabs.element);

  setIconButton(backBtn, ArrowLeft, "Back to editor");
  setIconButton(unfoldAllBtn, BookmarkX, "Unfold all");
  setIconButton(newBtn, Plus, "New");
  setIconButton(helpBtn, CircleHelp, "Help");
  setIconButton(settingsBtn, Settings, "Settings");
  helpBtn.addEventListener("click", () => callbacks.onOpenHelp(helpBtn));

  let currentQuery = "";

  // BEHAVIOR_SPEC.md §5: "the preview is read from the file per row". Every
  // preview is read before any row is drawn, so the rows on screen are
  // replaced in one step rather than blanking to placeholders first.
  const readPreview = (id: string): Promise<RowPreview> => readRowPreview(() => store.read(id), "list-preview-read");

  let listOrder: ListOrder = "newest";
  /** The QuKis as the list shows them with no search; what a drag is planned against. */
  let shown: QuKiSummary[] = [];

  const guardedFetch = guardLatest(async (query: string): Promise<{ entries: ListEntry[]; mode: ListOrder }> => {
    const mode = await store.getListOrder();
    const matches: SearchMatch[] =
      query === ""
        ? (await store.list()).map((item) => ({ item, snippet: null }))
        : await store.searchWithSnippets(query);
    const place = new Map(orderItems(matches.map((match) => match.item), mode).map((item, index) => [item.id, index]));
    matches.sort((a, b) => place.get(a.item.id)! - place.get(b.item.id)!);
    const entries = await Promise.all(
      matches.map(async (match) => ({
        ...match,
        preview: match.snippet?.onFirstLine ? null : await readPreview(match.item.id),
      })),
    );
    return { entries, mode };
  });

  async function reorder(id: string, toIndex: number): Promise<void> {
    try {
      const plan = planMove(shown, id, toIndex, listOrder, Date.now());
      if (plan.size > 0) await store.setMarksMany(plan);
    } catch (error) {
      callbacks.onReorderError(error);
    }
    await refresh();
  }

  async function refresh(): Promise<void> {
    const query = currentQuery;
    let results;
    try {
      results = await guardedFetch(query);
    } catch (error) {
      console.error("QuKi list load failed unexpectedly");
      recordFailure("list-load", error);
      if (query === currentQuery) showLoadError();
      return;
    }
    if (results === undefined) return; // a newer search superseded this one
    listOrder = results.mode;
    if (query === "") shown = results.entries.map((entry) => entry.item);
    renderRows(results.entries, query);
  }

  function showLoadError(): void {
    const failed = document.createElement("p");
    failed.className = "empty-state list-load-error";
    failed.setAttribute("role", "alert");
    failed.textContent = "Could not load your QuKis. Go back and open the list again to retry.";
    listBody.replaceChildren(failed);
  }

  function renderRows(entries: ListEntry[], query: string): void {
    if (query === "") unfoldAllBtn.hidden = !entries.some((entry) => entry.item.marks.dogEaredAt !== undefined);
    if (entries.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent =
        query === "" ? "No QuKis yet.\nTap + to capture your first thought." : `No results for "${query}".`;
      listBody.replaceChildren(empty);
      return;
    }
    listBody.replaceChildren(...entries.map((entry) => renderRow(entry, query)));
  }

  function renderRow({ item, snippet, preview: rowPreview }: ListEntry, query: string): HTMLElement {
    const row = document.createElement("div");
    row.className = "list-row";

    const tray = document.createElement("div");
    tray.className = "list-row-tray";
    tray.setAttribute("role", "group");
    tray.setAttribute("aria-label", "QuKi actions");

    const content = document.createElement("div");
    content.className = "list-row-content";
    content.setAttribute("role", "button");
    content.tabIndex = 0;

    const main = document.createElement("div");
    main.className = "list-row-main";

    const preview = document.createElement("div");
    preview.className = "list-row-preview";

    const time = document.createElement("div");
    time.className = "list-row-time";
    const age = document.createElement("span");
    age.className = "list-row-age";
    age.textContent = formatRelativeTime(item.modifiedAt);
    time.append(age);
    const bomb = createRowSelfDestruct(item.marks, Date.now());
    if (bomb !== null) time.append(bomb);

    const rowMarks = createRowMarks(item.marks);
    main.append(preview);
    if (snippet && !snippet.onFirstLine) {
      const matchingLine = document.createElement("div");
      matchingLine.className = "list-row-snippet";
      showHighlighted(matchingLine, snippet.text, snippet.highlights);
      main.append(matchingLine);
    }
    main.append(time);
    content.append(main);
    if (rowMarks !== null) content.append(rowMarks);
    row.append(tray, content);

    if (snippet?.onFirstLine) {
      showHighlighted(preview, snippet.text, snippet.highlights);
    } else {
      const text = rowPreview?.text ?? "";
      if (rowPreview?.unreadable) {
        preview.classList.add("list-row-preview-unreadable");
        content.dataset.state = "unreadable";
      }
      showHighlighted(preview, text, snippet && !rowPreview?.unreadable ? findMatches(text, query) : []);
    }

    const open = (): void => {
      void callbacks.onOpenQuKi(item.id);
    };
    content.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });

    let rowDrag: { consumed: () => boolean } | null = null;
    const swipeTray = attachSwipeTray(row, content, tray, { onTap: open, isDragging: () => rowDrag?.consumed() === true });
    rowDrag = attachRowDrag(row, content, {
      container: listBody,
      enabled: () => currentQuery === "" && !swipeTray.isOpen(),
      bounds: () => groupBounds(item),
      onDrop: (toIndex) => reorder(item.id, toIndex),
    });

    for (const action of callbacks.trayActions.list()) {
      if (action.hidden?.() === true) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "list-row-tray-btn";
      button.dataset.action = action.id;
      const look = action.look?.(item) ?? action;
      button.classList.toggle("list-row-tray-btn-danger", action.danger === true);
      setIconButton(button, look.icon, look.label, 20);
      button.disabled = action.disabled?.(item) === true;
      button.addEventListener("click", () => {
        swipeTray.close();
        void Promise.resolve(action.run({ item, opener: button })).then(() => (action.changesList ? refresh() : undefined));
      });
      tray.append(button);
    }

    return row;
  }

  /** The places a QuKi may be dropped on: among the pinned if it is pinned, otherwise among the rest. */
  function groupBounds(item: QuKiSummary): { min: number; max: number } {
    const pinned = shown.filter((other) => isPinned(other.marks)).length;
    return isPinned(item.marks) ? { min: 0, max: pinned - 1 } : { min: pinned, max: shown.length - 1 };
  }

  searchInput.addEventListener("input", () => {
    currentQuery = searchInput.value.trim();
    void refresh();
  });
  backBtn.addEventListener("click", () => callbacks.onBack());
  newBtn.addEventListener("click", () => {
    void callbacks.onNewQuKi();
  });
  settingsBtn.addEventListener("click", () => callbacks.onOpenSettings());
  unfoldAllBtn.addEventListener("click", () => {
    void callbacks.onUnfoldAll().then(refresh);
  });

  return {
    element: container,
    open: async (query = ""): Promise<void> => {
      searchInput.value = query;
      currentQuery = query.trim();
      await callbacks.beforeOpen?.();
      await callbacks.notebookTabs?.refresh();
      await refresh();
    },
    reload: refresh,
    tick: (now) => tickRowSelfDestructs(listBody, now),
  };
}
