import { BookCopy, FolderInput } from "lucide";
import { LockedError } from "quki-core";

import { bookTitle } from "../bookLogic";
import { bookOfRef, type BookRouter } from "../bookRouter";
import { recordFailure } from "../failureLog";
import { paintBookChip, type BookDialogs } from "./bookDialogs";
import { PROPERTIES_ORDER, type PropertiesSection } from "./propertiesDialog";
import type { ShowToast } from "./toast";
import { TRAY_ORDER, type TrayAction } from "./trayActions";

export type BookChangeKind = "move" | "copy";

export interface BookActionDeps {
  router: BookRouter;
  dialogs: BookDialogs;
  showToast: ShowToast;
  /** Saves the editor if it holds this QuKi, so a move or copy takes the latest text. False stops it. */
  beforeChange: (ref: string) => Promise<boolean>;
  /** A QuKi moved: the editor follows it if it holds it. */
  afterMove: (oldRef: string, newRef: string) => Promise<void>;
}

const TITLES: Record<BookChangeKind, string> = { move: "Move to book", copy: "Copy to book" };

/**
 * Move to book and Copy to book (BEHAVIOR_SPEC.md section 5 "Books"): pick one
 * of the other books, do it, and say so in a snackbar with no undo. Resolves
 * to the QuKi's new ref after a move, its own ref after a copy, null when
 * nothing happened.
 */
export function createBookChange(deps: BookActionDeps): (ref: string, kind: BookChangeKind) => Promise<string | null> {
  return async (ref, kind) => {
    const others = deps.router.books.filter((b) => b.id !== bookOfRef(ref));
    if (others.length === 0) return null;
    const target = await deps.dialogs.pickBook({ title: TITLES[kind], books: others });
    if (target === null) return null;
    if (!(await deps.beforeChange(ref))) return null;
    try {
      if (kind === "move") {
        const { id } = await deps.router.moveToBook(ref, target.id);
        await deps.afterMove(ref, id);
        deps.showToast(`Moved to ${target.label}.`, 2500);
        return id;
      }
      await deps.router.copyToBook(ref, target.id);
      deps.showToast(`Copied to ${target.label}.`, 2500);
      return ref;
    } catch (error) {
      if (error instanceof LockedError) {
        deps.showToast("A locked QuKi cannot be moved. Unlock it first.", 3500);
        return null;
      }
      console.error(`QuKi ${kind} to book failed unexpectedly:`, error);
      recordFailure(`${kind}-to-book`, error);
      deps.showToast(kind === "move" ? "Could not move the QuKi." : "Could not copy the QuKi.", 3000);
      return null;
    }
  };
}

const onlyWithCodex = (router: BookRouter) => (): boolean => !router.codexOn;

export function createMoveToBookTrayAction(deps: BookActionDeps, change: ReturnType<typeof createBookChange>): TrayAction {
  return {
    id: "move-to-book",
    order: TRAY_ORDER.moveToBook,
    label: "Move to book",
    icon: FolderInput,
    hidden: onlyWithCodex(deps.router),
    disabled: (item) => item.marks.lockedAt !== undefined || deps.router.books.length < 2,
    changesList: true,
    run: async ({ item }) => {
      await change(item.id, "move");
    },
  };
}

export function createCopyToBookTrayAction(deps: BookActionDeps, change: ReturnType<typeof createBookChange>): TrayAction {
  return {
    id: "copy-to-book",
    order: TRAY_ORDER.copyToBook,
    label: "Copy to book",
    icon: BookCopy,
    hidden: onlyWithCodex(deps.router),
    disabled: () => deps.router.books.length < 2,
    changesList: true,
    run: async ({ item }) => {
      await change(item.id, "copy");
    },
  };
}

/** The QuKi's book, with Move to book and Copy to book; there only with Codex mode on. */
export function createBookSection(deps: BookActionDeps, change: ReturnType<typeof createBookChange>): PropertiesSection {
  return {
    id: "book",
    order: PROPERTIES_ORDER.book,
    title: "Book",
    render: ({ detail }) => {
      if (!deps.router.codexOn) return null;
      let ref = detail.id;
      const locked = detail.marks.lockedAt !== undefined;

      const wrap = document.createElement("div");
      wrap.className = "properties-book";
      const current = document.createElement("div");
      current.className = "properties-book-current";
      const chip = document.createElement("span");
      chip.className = "book-chip";
      const name = document.createElement("span");
      current.append(chip, name);
      const buttons = document.createElement("div");
      buttons.className = "properties-book-actions";
      const move = document.createElement("button");
      move.type = "button";
      move.className = "properties-book-move";
      move.textContent = TITLES.move;
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "properties-book-copy";
      copy.textContent = TITLES.copy;
      buttons.append(move, copy);
      wrap.append(current, buttons);

      function show(): void {
        const book = deps.router.books.find((b) => b.id === bookOfRef(ref));
        if (book) {
          paintBookChip(chip, book);
          name.textContent = bookTitle(book);
        } else {
          chip.textContent = "";
          name.textContent = "";
        }
        const nowhere = deps.router.books.length < 2;
        move.disabled = nowhere || locked;
        copy.disabled = nowhere;
        move.title = locked ? "A locked QuKi cannot be moved." : "";
      }
      move.addEventListener("click", () => {
        void change(ref, "move").then((moved) => {
          if (moved !== null) {
            ref = moved;
            show();
          }
        });
      });
      copy.addEventListener("click", () => void change(ref, "copy"));
      show();
      return wrap;
    },
  };
}
