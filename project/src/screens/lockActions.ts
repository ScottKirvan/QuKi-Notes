import { Lock, LockOpen } from "lucide";
import type { MarksPatch, QuKiMarks } from "quki-core";

import { allowChecksPatch, lockPatch, lockStateOf, unlockPatch } from "../lockState";
import { PROPERTIES_ORDER, type PropertiesSection } from "./propertiesDialog";
import { TRAY_ORDER, type TrayAction } from "./trayActions";

export interface LockDeps {
  setMarks: (id: string, patch: MarksPatch) => Promise<QuKiMarks>;
  /** Called with the QuKi's marks after a change, so the open editor can follow. */
  onChanged: (id: string, marks: QuKiMarks) => void;
  onError: (error: unknown) => void;
  now?: () => Date;
}

export function createLockTrayAction(deps: LockDeps): TrayAction {
  return {
    id: "lock",
    order: TRAY_ORDER.lock,
    label: "Lock",
    icon: Lock,
    look: (item) => (item.marks.lockedAt === undefined ? { label: "Lock", icon: Lock } : { label: "Unlock", icon: LockOpen }),
    changesList: true,
    run: async ({ item }) => {
      const patch = item.marks.lockedAt === undefined ? lockPatch((deps.now ?? (() => new Date()))()) : unlockPatch();
      try {
        deps.onChanged(item.id, await deps.setMarks(item.id, patch));
      } catch (error) {
        deps.onError(error);
      }
    },
  };
}

export function createLockSection(deps: LockDeps): PropertiesSection {
  return {
    id: "lock",
    order: PROPERTIES_ORDER.lock,
    title: "Lock",
    icon: Lock,
    render: ({ detail }) => {
      const root = document.createElement("div");
      root.className = "properties-lock";

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "properties-lock-toggle";

      const checksLabel = document.createElement("label");
      checksLabel.className = "properties-lock-checks";
      const checks = document.createElement("input");
      checks.type = "checkbox";
      checks.className = "properties-lock-checks-input";
      checksLabel.append(checks, document.createTextNode(" Checkboxes still work while locked"));

      root.append(toggle, checksLabel);

      let marks = detail.marks;
      function show(): void {
        const lock = lockStateOf(marks);
        toggle.textContent = lock.locked ? "Unlock" : "Lock";
        checks.checked = lock.allowsChecks;
        checks.disabled = !lock.locked;
      }
      async function change(patch: MarksPatch): Promise<void> {
        try {
          marks = await deps.setMarks(detail.id, patch);
        } catch (error) {
          deps.onError(error);
          return;
        }
        deps.onChanged(detail.id, marks);
        show();
      }
      toggle.addEventListener("click", () => {
        void change(lockStateOf(marks).locked ? unlockPatch() : lockPatch((deps.now ?? (() => new Date()))()));
      });
      checks.addEventListener("change", () => {
        void change(allowChecksPatch(checks.checked));
      });
      show();
      return root;
    },
  };
}
