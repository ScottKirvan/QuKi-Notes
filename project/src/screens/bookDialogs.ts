import type { BookInfo } from "quki-core";

import type { BackDismissStack } from "../backDismissStack";
import { bookTitle, readableTextOn } from "../bookLogic";

export type RemoveChoice = "move" | "leave";

export interface BookDialogs {
  /** A one-line text prompt; null when cancelled. */
  promptText: (options: {
    title: string;
    label: string;
    value?: string;
    confirmLabel: string;
    maxLength?: number;
    allowEmpty?: boolean;
    message?: string;
  }) => Promise<string | null>;
  /** Pick one of `books`, each shown with its label, colour and name; null when cancelled. */
  pickBook: (options: { title: string; books: readonly BookInfo[] }) => Promise<BookInfo | null>;
  /** Pick a colour from `colours`; null when cancelled. */
  pickColour: (options: { title: string; colours: readonly string[]; current: string }) => Promise<string | null>;
  /** What to do with a removed book's QuKis; null when cancelled. */
  askRemove: (book: BookInfo) => Promise<RemoveChoice | null>;
  /** A choice between a short list of actions, for the "+" tab on a platform with more than one. */
  pickAction: (options: { title: string; actions: readonly { id: string; label: string }[] }) => Promise<string | null>;
}

export function paintBookChip(chip: HTMLElement, book: Pick<BookInfo, "label" | "colour">): void {
  chip.textContent = book.label;
  chip.style.backgroundColor = book.colour;
  const text = readableTextOn(book.colour);
  if (text !== null) chip.style.color = text;
}

/**
 * The dialogs the book tabs and Move/Copy to book use. Each is a modal in the
 * same overlay as the confirmation dialog, closed by its Cancel button, a tap
 * outside, Escape or Back.
 */
export function createBookDialogs(host: HTMLElement, backDismiss?: BackDismissStack): BookDialogs {
  function open<T>(
    build: (finish: (value: T) => void, dialog: HTMLElement) => HTMLElement | void,
    cancelled: T,
    role = "dialog",
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "confirm-overlay";
      const dialog = document.createElement("div");
      dialog.className = "confirm-dialog book-dialog";
      dialog.setAttribute("role", role);
      dialog.setAttribute("aria-modal", "true");
      overlay.append(dialog);
      const returnFocusTo = document.activeElement;
      let done = false;
      const finish = (value: T): void => {
        if (done) return;
        done = true;
        unregisterBack();
        overlay.remove();
        if (returnFocusTo instanceof HTMLElement) returnFocusTo.focus({ preventScroll: true });
        resolve(value);
      };
      const unregisterBack = backDismiss?.push(() => finish(cancelled)) ?? ((): void => {});
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) finish(cancelled);
      });
      overlay.addEventListener("keydown", (e) => {
        if (e.key === "Escape") finish(cancelled);
      });
      const focusTarget = build(finish, dialog);
      host.append(overlay);
      (focusTarget ?? dialog.querySelector<HTMLElement>("button"))?.focus();
    });
  }

  const heading = (text: string): HTMLElement => {
    const h = document.createElement("h2");
    h.className = "confirm-title";
    h.textContent = text;
    return h;
  };
  const button = (text: string, className = ""): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    if (className) b.className = className;
    return b;
  };
  const actionsRow = (...buttons: HTMLElement[]): HTMLElement => {
    const row = document.createElement("div");
    row.className = "confirm-actions";
    row.append(...buttons);
    return row;
  };

  return {
    promptText: (options) =>
      open<string | null>((finish, dialog) => {
        const form = document.createElement("form");
        form.className = "book-dialog-form";
        const label = document.createElement("label");
        label.className = "book-dialog-field";
        const caption = document.createElement("span");
        caption.textContent = options.label;
        const input = document.createElement("input");
        input.type = "text";
        input.className = "book-dialog-input";
        input.value = options.value ?? "";
        input.maxLength = options.maxLength ?? 100;
        input.autocomplete = "off";
        input.spellcheck = false;
        label.append(caption, input);
        const cancel = button("Cancel", "book-dialog-cancel");
        const ok = button(options.confirmLabel, "book-dialog-ok");
        ok.type = "submit";
        const sync = (): void => {
          ok.disabled = !options.allowEmpty && input.value.trim() === "";
        };
        input.addEventListener("input", sync);
        sync();
        cancel.addEventListener("click", () => finish(null));
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          if (!ok.disabled) finish(input.value.trim());
        });
        form.append(label, actionsRow(cancel, ok));
        dialog.append(heading(options.title));
        if (options.message) {
          const message = document.createElement("p");
          message.className = "confirm-message";
          message.textContent = options.message;
          dialog.append(message);
        }
        dialog.append(form);
        return input;
      }, null),

    pickBook: (options) =>
      open<BookInfo | null>((finish, dialog) => {
        const list = document.createElement("div");
        list.className = "book-dialog-list";
        list.setAttribute("role", "group");
        for (const book of options.books) {
          const row = button("", "book-dialog-row");
          row.dataset.book = book.id;
          const chip = document.createElement("span");
          chip.className = "book-chip";
          paintBookChip(chip, book);
          const name = document.createElement("span");
          name.className = "book-dialog-name";
          name.textContent = bookTitle(book);
          row.append(chip, name);
          row.addEventListener("click", () => finish(book));
          list.append(row);
        }
        const cancel = button("Cancel", "book-dialog-cancel");
        cancel.addEventListener("click", () => finish(null));
        dialog.append(heading(options.title), list, actionsRow(cancel));
      }, null),

    pickColour: (options) =>
      open<string | null>((finish, dialog) => {
        const grid = document.createElement("div");
        grid.className = "book-dialog-swatches";
        for (const colour of options.colours) {
          const swatch = button("", "book-swatch");
          swatch.dataset.colour = colour;
          swatch.style.backgroundColor = colour;
          swatch.setAttribute("aria-label", colour);
          swatch.setAttribute("aria-pressed", String(colour.toLowerCase() === options.current.toLowerCase()));
          swatch.addEventListener("click", () => finish(colour));
          grid.append(swatch);
        }
        const cancel = button("Cancel", "book-dialog-cancel");
        cancel.addEventListener("click", () => finish(null));
        dialog.append(heading(options.title), grid, actionsRow(cancel));
      }, null),

    askRemove: (book) =>
      open<RemoveChoice | null>(
        (finish, dialog) => {
          const message = document.createElement("p");
          message.className = "confirm-message";
          message.textContent =
            "Move its QuKis into the main folder, or leave them where they are? If you leave them, they leave the list, and nothing is deleted.";
          const stack = document.createElement("div");
          stack.className = "book-dialog-stack";
          const move = button("Move QuKis to the main folder", "book-remove-move");
          const leave = button("Leave them", "book-remove-leave");
          const cancel = button("Cancel", "book-dialog-cancel");
          move.addEventListener("click", () => finish("move"));
          leave.addEventListener("click", () => finish("leave"));
          cancel.addEventListener("click", () => finish(null));
          stack.append(move, leave, cancel);
          dialog.append(heading(`Remove ${bookTitle(book)}?`), message, stack);
        },
        null,
        "alertdialog",
      ),

    pickAction: (options) =>
      open<string | null>((finish, dialog) => {
        const stack = document.createElement("div");
        stack.className = "book-dialog-stack";
        for (const action of options.actions) {
          const b = button(action.label, "book-dialog-action");
          b.dataset.action = action.id;
          b.addEventListener("click", () => finish(action.id));
          stack.append(b);
        }
        const cancel = button("Cancel", "book-dialog-cancel");
        cancel.addEventListener("click", () => finish(null));
        stack.append(cancel);
        dialog.append(heading(options.title), stack);
      }, null),
  };
}
