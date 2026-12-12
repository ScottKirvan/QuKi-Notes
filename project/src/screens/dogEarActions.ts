import { Bookmark, BookmarkMinus } from "lucide";
import type { MarksPatch, QuKiMarks } from "quki-core";

import { isDogEared, toggleDogEarPatch } from "../dogEar";
import { PROPERTIES_ORDER, type PropertiesSection } from "./propertiesDialog";
import { TRAY_ORDER, type TrayAction } from "./trayActions";

export interface DogEarDeps {
  setMarks: (id: string, patch: MarksPatch) => Promise<QuKiMarks>;
  /** Called with the QuKi's marks after a change, so the open editor can follow. */
  onChanged: (id: string, marks: QuKiMarks) => void;
  onError: (error: unknown) => void;
  now?: () => Date;
}

export function createDogEarTrayAction(deps: DogEarDeps): TrayAction {
  return {
    id: "dog-ear",
    order: TRAY_ORDER.dogEar,
    label: "Dog-ear",
    icon: Bookmark,
    look: (item) => (isDogEared(item.marks) ? { label: "Unfold", icon: BookmarkMinus } : { label: "Dog-ear", icon: Bookmark }),
    changesList: true,
    run: async ({ item }) => {
      try {
        deps.onChanged(item.id, await deps.setMarks(item.id, toggleDogEarPatch(item.marks, (deps.now ?? (() => new Date()))())));
      } catch (error) {
        deps.onError(error);
      }
    },
  };
}

export function createDogEarSection(deps: DogEarDeps): PropertiesSection {
  return {
    id: "dog-ear",
    order: PROPERTIES_ORDER.marks,
    title: "Dog-ear",
    icon: Bookmark,
    render: ({ detail }) => {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "properties-dog-ear-toggle";

      let marks = detail.marks;
      function show(): void {
        toggle.textContent = isDogEared(marks) ? "Unfold" : "Dog-ear";
      }
      toggle.addEventListener("click", () => {
        void (async () => {
          try {
            marks = await deps.setMarks(detail.id, toggleDogEarPatch(marks, (deps.now ?? (() => new Date()))()));
          } catch (error) {
            deps.onError(error);
            return;
          }
          deps.onChanged(detail.id, marks);
          show();
        })();
      });
      show();
      return toggle;
    },
  };
}
