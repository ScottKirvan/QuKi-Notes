import { NOTEBOOK_COLOURS, InvalidNotebookError, LockedError, MAIN_NOTEBOOK_ID, type NotebookInfo } from "quki-core";

import type { BackDismissStack } from "../backDismissStack";
import { notebookTitle, positionsAfterMove, readableTextOn, tabBarShows } from "../notebookLogic";
import type { NotebookRouter } from "../notebookRouter";
import { recordFailure } from "../failureLog";
import type { NotebookDialogs } from "./notebookDialogs";
import type { ShowToast } from "./toast";

export interface NotebookTabsDeps {
  router: NotebookRouter;
  dialogs: NotebookDialogs;
  /** Where the long-press menu is drawn. */
  host: HTMLElement;
  backDismiss?: BackDismissStack;
  showToast: ShowToast;
  /** Null where the platform has no folder picker (the web build): "+" then offers New notebook only. */
  importFolder: (() => Promise<void>) | null;
  /** The current notebook changed: the list re-reads. */
  onSelect: () => void;
  /** A notebook is about to be removed: save what is open. False stops the removal. */
  beforeRemove: (notebookId: string) => Promise<boolean>;
  /** A notebook was removed; QuKis moved to the main folder or left behind. */
  afterRemove: (notebookId: string, moved: boolean) => void;
}

export interface NotebookTabs {
  element: HTMLElement;
  /** Re-reads the notebooks and redraws the bar. */
  refresh: () => Promise<void>;
  /** Starts the New notebook flow, which the "+" tab also does. */
  newNotebook: () => Promise<void>;
  /** Re-reads the notebooks, makes this one current and has the list show it. */
  showNotebook: (notebookId: string) => Promise<void>;
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;
const EDGE_GAP = 8;

export function createNotebookTabs(deps: NotebookTabsDeps): NotebookTabs {
  const { router, dialogs } = deps;
  const element = document.createElement("div");
  element.className = "notebook-tabs";
  element.setAttribute("role", "tablist");
  element.setAttribute("aria-label", "Notebooks");
  element.hidden = true;

  let closeMenu: (() => void) | null = null;

  function fail(what: string, error: unknown, message: string): void {
    console.error(`QuKi notebook ${what} failed unexpectedly:`, error);
    recordFailure(`notebook-${what}`, error);
    deps.showToast(message, 3000);
  }

  function render(): void {
    const notebooks = router.notebooks;
    const show = tabBarShows(router.codexOn, notebooks.length);
    element.hidden = !show.plusTab;
    if (!show.plusTab) {
      element.replaceChildren();
      return;
    }
    const tabs: HTMLElement[] = [];
    if (show.notebookTabs) {
      for (const notebook of notebooks) tabs.push(renderTab(notebook));
    }
    tabs.push(renderPlus());
    element.replaceChildren(...tabs);
  }

  function renderTab(notebook: NotebookInfo): HTMLElement {
    const selected = notebook.id === router.currentNotebook;
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "notebook-tab";
    tab.dataset.notebook = notebook.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(selected));
    tab.setAttribute("aria-label", `${notebook.label}, ${notebookTitle(notebook)}`);
    tab.title = notebookTitle(notebook);
    tab.textContent = notebook.label;
    tab.classList.toggle("notebook-tab-current", selected);
    tab.style.borderBottomColor = notebook.colour;
    if (selected) {
      tab.style.backgroundColor = notebook.colour;
      const text = readableTextOn(notebook.colour);
      if (text !== null) tab.style.color = text;
    }
    attachPress(tab, notebook);
    return tab;
  }

  function renderPlus(): HTMLElement {
    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "notebook-tab notebook-tab-plus";
    plus.setAttribute("role", "tab");
    plus.setAttribute("aria-selected", "false");
    plus.setAttribute("aria-label", deps.importFolder ? "New notebook or import a folder" : "New notebook");
    plus.textContent = "+";
    plus.addEventListener("click", () => void onPlus());
    return plus;
  }

  /** A tap selects; a long press, or a right-click, opens the notebook's menu. */
  function attachPress(tab: HTMLElement, notebook: NotebookInfo): void {
    let timer: number | undefined;
    let origin: { x: number; y: number } | null = null;
    let fired = false;
    const cancel = (): void => {
      window.clearTimeout(timer);
      origin = null;
    };
    tab.addEventListener("pointerdown", (event) => {
      fired = false;
      if (event.button !== 0) return;
      origin = { x: event.clientX, y: event.clientY };
      timer = window.setTimeout(() => {
        fired = true;
        origin = null;
        openMenu(notebook, tab);
      }, LONG_PRESS_MS);
    });
    tab.addEventListener("pointermove", (event) => {
      if (origin === null) return;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > LONG_PRESS_SLOP_PX) cancel();
    });
    tab.addEventListener("pointerup", cancel);
    tab.addEventListener("pointercancel", cancel);
    tab.addEventListener("pointerleave", cancel);
    tab.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      cancel();
      if (fired) return;
      fired = true;
      openMenu(notebook, tab);
    });
    tab.addEventListener("click", () => {
      if (fired) {
        fired = false;
        return;
      }
      if (notebook.id === router.currentNotebook) return;
      router.setCurrentNotebook(notebook.id);
      render();
      deps.onSelect();
    });
  }

  async function onPlus(): Promise<void> {
    if (!deps.importFolder) {
      await newNotebook();
      return;
    }
    const choice = await dialogs.pickAction({
      title: "Add a notebook",
      actions: [
        { id: "new", label: "New notebook" },
        { id: "import", label: "Import a folder" },
      ],
    });
    if (choice === "new") await newNotebook();
    else if (choice === "import") await deps.importFolder();
  }

  async function newNotebook(): Promise<void> {
    let value = "";
    for (;;) {
      const name = await dialogs.promptText({
        title: "New notebook",
        label: "Name",
        value,
        confirmLabel: "Create",
        message: value === "" ? undefined : "That name cannot be used for a notebook. Try another.",
      });
      if (name === null) return;
      value = name;
      try {
        const created = await router.createNotebook({ folder: name, name });
        await showNotebook(created.id);
        return;
      } catch (error) {
        if (error instanceof InvalidNotebookError) continue;
        fail("create", error, "Could not create the notebook.");
        return;
      }
    }
  }

  async function showNotebook(notebookId: string): Promise<void> {
    await refresh();
    router.setCurrentNotebook(notebookId);
    render();
    deps.onSelect();
  }

  async function updateNotebook(notebook: NotebookInfo, patch: Parameters<NotebookRouter["updateNotebook"]>[1], failure: string): Promise<void> {
    try {
      await router.updateNotebook(notebook.id, patch);
      await refresh();
    } catch (error) {
      if (error instanceof InvalidNotebookError) {
        deps.showToast(failure, 3000);
        return;
      }
      fail("update", error, "Could not change the notebook.");
    }
  }

  async function rename(notebook: NotebookInfo): Promise<void> {
    const name = await dialogs.promptText({
      title: "Rename notebook",
      label: "Name",
      value: notebook.name ?? "",
      confirmLabel: "Rename",
      allowEmpty: true,
    });
    if (name === null) return;
    await updateNotebook(notebook, { name: name === "" ? null : name }, "That name cannot be used.");
  }

  async function changeLabel(notebook: NotebookInfo): Promise<void> {
    const label = await dialogs.promptText({
      title: "Change label",
      label: "Label (one or two characters)",
      value: notebook.label,
      confirmLabel: "Change",
      maxLength: 2,
    });
    if (label === null) return;
    await updateNotebook(notebook, { label }, "A label is one or two characters.");
  }

  async function changeColour(notebook: NotebookInfo): Promise<void> {
    const colour = await dialogs.pickColour({ title: "Change colour", colours: NOTEBOOK_COLOURS, current: notebook.colour });
    if (colour === null) return;
    await updateNotebook(notebook, { colour }, "That colour cannot be used.");
  }

  async function move(notebook: NotebookInfo, direction: "left" | "right"): Promise<void> {
    try {
      for (const [id, position] of positionsAfterMove(router.notebooks, notebook.id, direction)) {
        await router.updateNotebook(id, { position });
      }
      await refresh();
    } catch (error) {
      fail("move", error, "Could not move the tab.");
    }
  }

  async function remove(notebook: NotebookInfo): Promise<void> {
    const choice = await dialogs.askRemove(notebook);
    if (choice === null) return;
    if (!(await deps.beforeRemove(notebook.id))) return;
    try {
      await router.removeNotebook(notebook.id, { moveQuKisToMain: choice === "move" });
    } catch (error) {
      if (error instanceof LockedError) {
        deps.showToast("Unlock the locked QuKi in this notebook before moving its QuKis.", 4000);
        return;
      }
      fail("remove", error, "Could not remove the notebook.");
      return;
    }
    const wasCurrent = router.currentNotebook === notebook.id;
    await refresh();
    deps.afterRemove(notebook.id, choice === "move");
    if (wasCurrent) router.setCurrentNotebook(MAIN_NOTEBOOK_ID);
    render();
    deps.onSelect();
  }

  function openMenu(notebook: NotebookInfo, opener: HTMLElement): void {
    closeMenu?.();
    const notebooks = router.notebooks;
    const at = notebooks.findIndex((b) => b.id === notebook.id);
    const entries: { id: string; label: string; disabled?: boolean; run: () => Promise<void> }[] = [
      { id: "rename", label: "Rename", run: () => rename(notebook) },
      { id: "label", label: "Change label", run: () => changeLabel(notebook) },
      { id: "colour", label: "Change colour", run: () => changeColour(notebook) },
      { id: "left", label: "Move left", disabled: at <= 0, run: () => move(notebook, "left") },
      { id: "right", label: "Move right", disabled: at < 0 || at >= notebooks.length - 1, run: () => move(notebook, "right") },
    ];
    if (notebook.id !== MAIN_NOTEBOOK_ID) entries.push({ id: "remove", label: "Remove", run: () => remove(notebook) });

    const overlay = document.createElement("div");
    overlay.className = "quki-menu-overlay";
    const menu = document.createElement("div");
    menu.className = "quki-menu notebook-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", notebookTitle(notebook));
    menu.tabIndex = -1;
    const title = document.createElement("div");
    title.className = "notebook-menu-title";
    title.textContent = `${notebook.label}: ${notebookTitle(notebook)}`;
    menu.append(title);
    for (const entry of entries) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "quki-menu-item";
      item.setAttribute("role", "menuitem");
      item.dataset.entry = entry.id;
      item.textContent = entry.label;
      item.disabled = entry.disabled === true;
      item.addEventListener("click", () => {
        close();
        void entry.run();
      });
      menu.append(item);
    }
    overlay.append(menu);
    deps.host.append(overlay);
    const rect = opener.getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.left = `${Math.max(EDGE_GAP, Math.min(rect.left, window.innerWidth - width - EDGE_GAP))}px`;
    menu.style.top = `${Math.max(EDGE_GAP, Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - EDGE_GAP))}px`;

    const unregisterBack = deps.backDismiss?.push(() => close()) ?? ((): void => {});
    function close(): void {
      unregisterBack();
      overlay.remove();
      closeMenu = null;
    }
    closeMenu = close;
    overlay.addEventListener("pointerdown", (e) => {
      if (e.target === overlay) {
        e.preventDefault();
        close();
      }
    });
    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        opener.focus({ preventScroll: true });
      }
    });
    menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }

  async function refresh(): Promise<void> {
    try {
      await router.refreshNotebooks();
    } catch (error) {
      console.error("QuKi notebooks could not be read:", error);
      recordFailure("notebook-list", error);
    }
    render();
  }

  return { element, refresh, newNotebook, showNotebook };
}
