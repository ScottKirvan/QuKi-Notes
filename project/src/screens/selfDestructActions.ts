import { Bomb } from "lucide";
import type { MarksPatch, QuKiMarks } from "quki-core";

import {
  cancelSelfDestructPatch,
  countdownText,
  DURATION_PRESETS,
  expiresAtMs,
  parseCustomDuration,
  setSelfDestructPatch,
  type Duration,
  type DurationUnit,
} from "../selfDestruct";
import { PROPERTIES_ORDER, type PropertiesSection } from "./propertiesDialog";

export interface SelfDestructDeps {
  setMarks: (id: string, patch: MarksPatch) => Promise<QuKiMarks>;
  /** Called with the QuKi's marks after a change, so the open editor and the sweep schedule can follow. */
  onChanged: (id: string, marks: QuKiMarks) => void;
  onError: (error: unknown) => void;
  now?: () => Date;
}

/** BEHAVIOR_SPEC.md §4 "Self-destruct": choose a duration, see the time left, or choose Never. */
export function createSelfDestructSection(deps: SelfDestructDeps): PropertiesSection {
  const now = (): Date => (deps.now ?? (() => new Date()))();
  return {
    id: "self-destruct",
    order: PROPERTIES_ORDER.selfDestruct,
    title: "Self-destruct",
    icon: Bomb,
    render: ({ detail }) => {
      const root = document.createElement("div");
      root.className = "properties-self-destruct";

      const status = document.createElement("p");
      status.className = "properties-self-destruct-status";
      status.setAttribute("aria-live", "polite");

      const choices = document.createElement("div");
      choices.className = "properties-self-destruct-choices";
      const button = (label: string, id: string, duration: Duration | null): HTMLButtonElement => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "properties-self-destruct-choice";
        el.dataset.choice = id;
        el.textContent = label;
        el.addEventListener("click", () => {
          void change(duration === null ? cancelSelfDestructPatch() : setSelfDestructPatch(duration, now()));
        });
        return el;
      };
      for (const preset of DURATION_PRESETS) choices.append(button(preset.label, preset.id, preset.duration));
      const never = button("Never", "never", null);
      choices.append(never);

      const custom = document.createElement("form");
      custom.className = "properties-self-destruct-custom";
      const amount = document.createElement("input");
      amount.type = "text";
      amount.inputMode = "numeric";
      amount.className = "properties-self-destruct-amount";
      amount.setAttribute("aria-label", "Custom number");
      amount.placeholder = "Other";
      const unit = document.createElement("select");
      unit.className = "properties-self-destruct-unit";
      unit.setAttribute("aria-label", "Custom unit");
      for (const value of ["hours", "days"] as const) unit.append(new Option(value, value));
      const set = document.createElement("button");
      set.type = "submit";
      set.className = "properties-self-destruct-set";
      set.textContent = "Set";
      const problem = document.createElement("p");
      problem.className = "properties-self-destruct-problem";
      problem.hidden = true;
      custom.append(amount, unit, set);
      custom.addEventListener("submit", (event) => {
        event.preventDefault();
        const duration = parseCustomDuration(amount.value, unit.value as DurationUnit);
        problem.hidden = duration !== null;
        if (duration === null) {
          problem.textContent = "Enter a whole number of hours or days, up to ten years.";
          return;
        }
        amount.value = "";
        void change(setSelfDestructPatch(duration, now()));
      });

      root.append(status, choices, custom, problem);

      let marks = detail.marks;
      function show(): void {
        const at = expiresAtMs(marks);
        status.textContent = at === null ? "Never" : countdownText(at, now().getTime());
        never.disabled = at === null;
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
      const timer = window.setInterval(() => {
        if (!root.isConnected) window.clearInterval(timer);
        else show();
      }, 1000);
      show();
      return root;
    },
  };
}
