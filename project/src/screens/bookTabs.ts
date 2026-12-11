import { BOOK_COLOURS, InvalidBookError, LockedError, MAIN_BOOK_ID, type BookInfo } from "quki-core";

import type { BackDismissStack } from "../backDismissStack";
import { bookTitle, positionsAfterMove, readableTextOn, tabBarShows } from "../bookLogic";
import type { BookRouter } from "../bookRouter";
import { recordFailure } from "../failureLog";
import type { BookDialogs } from "./bookDialogs";
import type { ShowToast } from "./toast";

export interface BookTabsDeps {
  router: BookRouter;
  dialogs: BookDialogs;
  /** Where the long-press menu is drawn. */
  host: HTMLElement;
  backDismiss?: BackDismissStack;
  showToast: ShowToast;
  /** Null where the platform has no folder picker (the web build): "+" then offers New book only. */
  importFolder: (() => Promise<void>) | null;
  /** The current book changed: the list re-reads. */
  onSelect: () => void;
  /** A book is about to be removed: save what is open. False stops the removal. */
  beforeRemove: (bookId: string) => Promise<boolean>;
  /** A book was removed; QuKis moved to the main folder or left behind. */
  afterRemove: (bookId: string, moved: boolean) => void;
}

export interface BookTabs {
  element: HTMLElement;
  /** Re-reads the books and redraws the bar. */
  refresh: () => Promise<void>;
  /** Starts the New book flow, which the "+" tab also does. */
  newBook: () => Promise<void>;
  /** Re-reads the books, makes this one current and has the list show it. */
  showBook: (bookId: string) => Promise<void>;
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 10;
const EDGE_GAP = 8;

export function createBookTabs(deps: BookTabsDeps): BookTabs {
  const { router, dialogs } = deps;
  const element = document.createElement("div");
  element.className = "book-tabs";
  element.setAttribute("role", "tablist");
  element.setAttribute("aria-label", "Books");
  element.hidden = true;

  let closeMenu: (() => void) | null = null;

  function fail(what: string, error: unknown, message: string): void {
    console.error(`QuKi book ${what} failed unexpectedly:`, error);
    recordFailure(`book-${what}`, error);
    deps.showToast(message, 3000);
  }

  function render(): void {
    const books = router.books;
    const show = tabBarShows(router.codexOn, books.length);
    element.hidden = !show.plusTab;
    if (!show.plusTab) {
      element.replaceChildren();
      return;
    }
    const tabs: HTMLElement[] = [];
    if (show.bookTabs) {
      for (const book of books) tabs.push(renderTab(book));
    }
    tabs.push(renderPlus());
    element.replaceChildren(...tabs);
  }

  function renderTab(book: BookInfo): HTMLElement {
    const selected = book.id === router.currentBook;
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "book-tab";
    tab.dataset.book = book.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(selected));
    tab.setAttribute("aria-label", `${book.label}, ${bookTitle(book)}`);
    tab.title = bookTitle(book);
    tab.textContent = book.label;
    tab.classList.toggle("book-tab-current", selected);
    tab.style.borderBottomColor = book.colour;
    if (selected) {
      tab.style.backgroundColor = book.colour;
      const text = readableTextOn(book.colour);
      if (text !== null) tab.style.color = text;
    }
    attachPress(tab, book);
    return tab;
  }

  function renderPlus(): HTMLElement {
    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "book-tab book-tab-plus";
    plus.setAttribute("role", "tab");
    plus.setAttribute("aria-selected", "false");
    plus.setAttribute("aria-label", deps.importFolder ? "New book or import a folder" : "New book");
    plus.textContent = "+";
    plus.addEventListener("click", () => void onPlus());
    return plus;
  }

  /** A tap selects; a long press, or a right-click, opens the book's menu. */
  function attachPress(tab: HTMLElement, book: BookInfo): void {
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
        openMenu(book, tab);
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
      openMenu(book, tab);
    });
    tab.addEventListener("click", () => {
      if (fired) {
        fired = false;
        return;
      }
      if (book.id === router.currentBook) return;
      router.setCurrentBook(book.id);
      render();
      deps.onSelect();
    });
  }

  async function onPlus(): Promise<void> {
    if (!deps.importFolder) {
      await newBook();
      return;
    }
    const choice = await dialogs.pickAction({
      title: "Add a book",
      actions: [
        { id: "new", label: "New book" },
        { id: "import", label: "Import a folder" },
      ],
    });
    if (choice === "new") await newBook();
    else if (choice === "import") await deps.importFolder();
  }

  async function newBook(): Promise<void> {
    let value = "";
    for (;;) {
      const name = await dialogs.promptText({
        title: "New book",
        label: "Name",
        value,
        confirmLabel: "Create",
        message: value === "" ? undefined : "That name cannot be used for a book. Try another.",
      });
      if (name === null) return;
      value = name;
      try {
        const created = await router.createBook({ folder: name, name });
        await showBook(created.id);
        return;
      } catch (error) {
        if (error instanceof InvalidBookError) continue;
        fail("create", error, "Could not create the book.");
        return;
      }
    }
  }

  async function showBook(bookId: string): Promise<void> {
    await refresh();
    router.setCurrentBook(bookId);
    render();
    deps.onSelect();
  }

  async function updateBook(book: BookInfo, patch: Parameters<BookRouter["updateBook"]>[1], failure: string): Promise<void> {
    try {
      await router.updateBook(book.id, patch);
      await refresh();
    } catch (error) {
      if (error instanceof InvalidBookError) {
        deps.showToast(failure, 3000);
        return;
      }
      fail("update", error, "Could not change the book.");
    }
  }

  async function rename(book: BookInfo): Promise<void> {
    const name = await dialogs.promptText({
      title: "Rename book",
      label: "Name",
      value: book.name ?? "",
      confirmLabel: "Rename",
      allowEmpty: true,
    });
    if (name === null) return;
    await updateBook(book, { name: name === "" ? null : name }, "That name cannot be used.");
  }

  async function changeLabel(book: BookInfo): Promise<void> {
    const label = await dialogs.promptText({
      title: "Change label",
      label: "Label (one or two characters)",
      value: book.label,
      confirmLabel: "Change",
      maxLength: 2,
    });
    if (label === null) return;
    await updateBook(book, { label }, "A label is one or two characters.");
  }

  async function changeColour(book: BookInfo): Promise<void> {
    const colour = await dialogs.pickColour({ title: "Change colour", colours: BOOK_COLOURS, current: book.colour });
    if (colour === null) return;
    await updateBook(book, { colour }, "That colour cannot be used.");
  }

  async function move(book: BookInfo, direction: "left" | "right"): Promise<void> {
    try {
      for (const [id, position] of positionsAfterMove(router.books, book.id, direction)) {
        await router.updateBook(id, { position });
      }
      await refresh();
    } catch (error) {
      fail("move", error, "Could not move the tab.");
    }
  }

  async function remove(book: BookInfo): Promise<void> {
    const choice = await dialogs.askRemove(book);
    if (choice === null) return;
    if (!(await deps.beforeRemove(book.id))) return;
    try {
      await router.removeBook(book.id, { moveQuKisToMain: choice === "move" });
    } catch (error) {
      if (error instanceof LockedError) {
        deps.showToast("Unlock the locked QuKi in this book before moving its QuKis.", 4000);
        return;
      }
      fail("remove", error, "Could not remove the book.");
      return;
    }
    const wasCurrent = router.currentBook === book.id;
    await refresh();
    deps.afterRemove(book.id, choice === "move");
    if (wasCurrent) router.setCurrentBook(MAIN_BOOK_ID);
    render();
    deps.onSelect();
  }

  function openMenu(book: BookInfo, opener: HTMLElement): void {
    closeMenu?.();
    const books = router.books;
    const at = books.findIndex((b) => b.id === book.id);
    const entries: { id: string; label: string; disabled?: boolean; run: () => Promise<void> }[] = [
      { id: "rename", label: "Rename", run: () => rename(book) },
      { id: "label", label: "Change label", run: () => changeLabel(book) },
      { id: "colour", label: "Change colour", run: () => changeColour(book) },
      { id: "left", label: "Move left", disabled: at <= 0, run: () => move(book, "left") },
      { id: "right", label: "Move right", disabled: at < 0 || at >= books.length - 1, run: () => move(book, "right") },
    ];
    if (book.id !== MAIN_BOOK_ID) entries.push({ id: "remove", label: "Remove", run: () => remove(book) });

    const overlay = document.createElement("div");
    overlay.className = "quki-menu-overlay";
    const menu = document.createElement("div");
    menu.className = "quki-menu book-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", bookTitle(book));
    menu.tabIndex = -1;
    const title = document.createElement("div");
    title.className = "book-menu-title";
    title.textContent = `${book.label}: ${bookTitle(book)}`;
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
      await router.refreshBooks();
    } catch (error) {
      console.error("QuKi books could not be read:", error);
      recordFailure("book-list", error);
    }
    render();
  }

  return { element, refresh, newBook, showBook };
}
