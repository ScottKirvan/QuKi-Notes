import type { BackDismissStack } from "../backDismissStack";
import type { ActionRegistry, OrderedAction } from "./actionRegistry";
import { createIcon, type IconNode } from "./icons";

export interface QuKiMenuContext {
  /** The QuKi the menu was opened for; null for an editor QuKi that has not been saved yet. */
  id: string | null;
}

/** One entry of the QuKi menu, More (...) (BEHAVIOR_SPEC.md §4). The menu draws what is registered, in order. */
export interface QuKiMenuEntry extends OrderedAction {
  label: string;
  icon: IconNode;
  disabled?: (context: QuKiMenuContext) => boolean;
  run: (context: QuKiMenuContext) => void | Promise<void>;
}

export const MENU_ORDER = {
  properties: 100,
} as const;

export interface QuKiMenu {
  open: (context: QuKiMenuContext, opener: HTMLElement) => void;
  close: () => void;
}

const EDGE_GAP = 8;

/**
 * The one More (...) menu, shared by the editor's app bar and the list's
 * tray. It is a real menu even with a single entry. It opens beside `opener`,
 * closes on a press outside, Escape or Back, and puts focus back on `opener`.
 */
export function createQuKiMenu(host: HTMLElement, options: { entries: ActionRegistry<QuKiMenuEntry>; backDismiss?: BackDismissStack }): QuKiMenu {
  let closeCurrent: (() => void) | null = null;

  function open(context: QuKiMenuContext, opener: HTMLElement): void {
    closeCurrent?.();

    const overlay = document.createElement("div");
    overlay.className = "quki-menu-overlay";
    const menu = document.createElement("div");
    menu.className = "quki-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "QuKi menu");
    menu.tabIndex = -1;

    const items: HTMLButtonElement[] = [];
    for (const entry of options.entries.list()) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "quki-menu-item";
      item.setAttribute("role", "menuitem");
      item.dataset.entry = entry.id;
      const label = document.createElement("span");
      label.textContent = entry.label;
      item.append(createIcon(entry.icon, 20), label);
      item.disabled = entry.disabled?.(context) === true;
      item.addEventListener("click", () => {
        close();
        void entry.run(context);
      });
      items.push(item);
      menu.append(item);
    }
    overlay.append(menu);
    host.append(overlay);

    const rect = opener.getBoundingClientRect();
    const width = menu.offsetWidth;
    const left = Math.max(EDGE_GAP, Math.min(rect.right - width, window.innerWidth - width - EDGE_GAP));
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(EDGE_GAP, Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - EDGE_GAP))}px`;

    const unregisterBack = options.backDismiss?.push(() => close()) ?? ((): void => {});
    function close(): void {
      unregisterBack();
      overlay.remove();
      closeCurrent = null;
      opener.focus({ preventScroll: true });
    }
    closeCurrent = close;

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
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const enabled = items.filter((item) => !item.disabled);
      if (enabled.length === 0) return;
      const at = enabled.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === "ArrowDown" ? (at + 1) % enabled.length : (at - 1 + enabled.length) % enabled.length;
      enabled[next]!.focus();
    });
    (items.find((item) => !item.disabled) ?? menu).focus();
  }

  return {
    open,
    close: () => closeCurrent?.(),
  };
}
