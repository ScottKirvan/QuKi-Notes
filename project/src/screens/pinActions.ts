import { Pin, PinOff } from "lucide";
import type { MarksPatch, QuKiMarks } from "quki-core";

import { isPinned, togglePinPatch } from "../listOrder";
import { PROPERTIES_ORDER, type PropertiesSection } from "./propertiesDialog";
import { TRAY_ORDER, type TrayAction } from "./trayActions";

export interface PinDeps {
  setMarks: (id: string, patch: MarksPatch) => Promise<QuKiMarks>;
  onError: (error: unknown) => void;
  now?: () => Date;
}

/** A locked QuKi can still be pinned: a pin is a place in the list, not an edit (BEHAVIOR_SPEC.md §4 "Lock"). */
export function createPinTrayAction(deps: PinDeps): TrayAction {
  return {
    id: "pin",
    order: TRAY_ORDER.pin,
    label: "Pin",
    icon: Pin,
    look: (item) => (isPinned(item.marks) ? { label: "Unpin", icon: PinOff } : { label: "Pin", icon: Pin }),
    changesList: true,
    run: async ({ item }) => {
      try {
        await deps.setMarks(item.id, togglePinPatch(item.marks, (deps.now ?? (() => new Date()))()));
      } catch (error) {
        deps.onError(error);
      }
    },
  };
}

export function createPinSection(deps: PinDeps): PropertiesSection {
  return {
    id: "pin",
    order: PROPERTIES_ORDER.marks + 10,
    title: "Pin",
    render: ({ detail }) => {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "properties-pin-toggle";

      let marks = detail.marks;
      function show(): void {
        toggle.textContent = isPinned(marks) ? "Unpin" : "Pin";
      }
      toggle.addEventListener("click", () => {
        void (async () => {
          try {
            marks = await deps.setMarks(detail.id, togglePinPatch(marks, (deps.now ?? (() => new Date()))()));
          } catch (error) {
            deps.onError(error);
            return;
          }
          show();
        })();
      });
      show();
      return toggle;
    },
  };
}
