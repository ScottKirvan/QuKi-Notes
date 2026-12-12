import type { QuKiDetail } from "quki-core";

import type { BackDismissStack } from "../backDismissStack";
import type { ActionRegistry, OrderedAction } from "./actionRegistry";
import { createIcon, type IconNode } from "./icons";
import { detailRows } from "./propertiesDetails";

export interface PropertiesContext {
  detail: QuKiDetail;
}

/**
 * One block of the Properties screen (BEHAVIOR_SPEC.md §4 "Properties").
 * Later steps register their controls (Lock, Dog-ear, Pin, Self-destruct,
 * notebook) as sections; returning null leaves the section out.
 */
export interface PropertiesSection extends OrderedAction {
  title: string | null;
  /** Drawn to the left of the title; decoration only. */
  icon?: IconNode;
  render: (context: PropertiesContext) => HTMLElement | null;
}

const SECTION_ICON_SIZE = 16;

export const PROPERTIES_ORDER = {
  marks: 100,
  lock: 200,
  selfDestruct: 300,
  notebook: 400,
  details: 900,
} as const;

export interface PropertiesDialog {
  open: (id: string) => Promise<void>;
}

export function createDetailsSection(): PropertiesSection {
  return {
    id: "details",
    order: PROPERTIES_ORDER.details,
    title: null,
    render: ({ detail }) => {
      const list = document.createElement("dl");
      list.className = "properties-details";
      for (const row of detailRows(detail)) {
        const term = document.createElement("dt");
        term.textContent = row.label;
        const value = document.createElement("dd");
        const time = document.createElement("time");
        time.dateTime = row.iso;
        time.textContent = row.text;
        value.append(time);
        list.append(term, value);
      }
      return list;
    },
  };
}

interface OpenDialog {
  overlay: HTMLElement;
  unregisterBack: () => void;
  returnFocusTo: Element | null;
}

/** The dialog is in the page only while it is open, so a closed one never shows up as a second dialog. */
export function createPropertiesDialog(
  host: HTMLElement,
  options: {
    read: (id: string) => Promise<QuKiDetail>;
    sections: ActionRegistry<PropertiesSection>;
    backDismiss?: BackDismissStack;
    onError: (error: unknown) => void;
  },
): PropertiesDialog {
  let current: OpenDialog | null = null;

  function close(): void {
    if (current === null) return;
    const { overlay, unregisterBack, returnFocusTo } = current;
    current = null;
    unregisterBack();
    overlay.remove();
    if (returnFocusTo instanceof HTMLElement) returnFocusTo.focus({ preventScroll: true });
  }

  function build(): HTMLElement {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    overlay.innerHTML = `
      <div class="confirm-dialog properties-dialog" role="dialog" aria-modal="true" aria-labelledby="properties-title">
        <h2 class="confirm-title" id="properties-title">Properties</h2>
        <div class="properties-body"></div>
        <div class="confirm-actions">
          <button type="button" class="properties-close">Close</button>
        </div>
      </div>
    `;
    overlay.querySelector(".properties-close")!.addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "Escape") close();
    });
    return overlay;
  }

  return {
    async open(id) {
      let detail: QuKiDetail;
      try {
        detail = await options.read(id);
      } catch (error) {
        options.onError(error);
        return;
      }
      const returnFocusTo = current?.returnFocusTo ?? document.activeElement;
      current?.unregisterBack();
      current?.overlay.remove();

      const overlay = build();
      const body = overlay.querySelector<HTMLElement>(".properties-body")!;
      for (const section of options.sections.list()) {
        const content = section.render({ detail });
        if (content === null) continue;
        const block = document.createElement("section");
        block.className = "properties-section";
        block.dataset.section = section.id;
        if (section.title !== null) {
          const heading = document.createElement("h3");
          heading.className = "properties-section-title";
          if (section.icon !== undefined) {
            const icon = createIcon(section.icon, SECTION_ICON_SIZE);
            icon.classList.add("properties-section-icon");
            heading.append(icon);
          }
          const text = document.createElement("span");
          text.textContent = section.title;
          heading.append(text);
          block.append(heading);
        }
        block.append(content);
        body.append(block);
      }
      current = { overlay, unregisterBack: options.backDismiss?.push(close) ?? ((): void => {}), returnFocusTo };
      host.append(overlay);
      overlay.querySelector<HTMLButtonElement>(".properties-close")!.focus();
    },
  };
}
