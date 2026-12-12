import { Bomb } from "lucide";
import type { QuKiMarks } from "quki-core";

import { countdownText, expiresAtMs } from "../selfDestruct";
import { timerShortText } from "../statusStripModel";
import { createIcon } from "./icons";

const SELECTOR = ".list-row-bomb[data-expires-at]";

/** What a row's bomb shows at `now`: the strip's compact time and its full sentence. */
export function rowSelfDestructView(expiresAt: number, now: number): { text: string; label: string } {
  return { text: timerShortText(expiresAt, now), label: countdownText(expiresAt, now) };
}

function draw(slot: HTMLElement, expiresAt: number, now: number): void {
  const { text, label } = rowSelfDestructView(expiresAt, now);
  const target = slot.querySelector(".list-row-bomb-text");
  if (target !== null && target.textContent !== text) target.textContent = text;
  if (slot.getAttribute("aria-label") !== label) slot.setAttribute("aria-label", label);
}

/** The bomb and time left that follow a row's age; null when the QuKi has no self-destruct time. */
export function createRowSelfDestruct(marks: QuKiMarks, now: number): HTMLElement | null {
  const expiresAt = expiresAtMs(marks);
  if (expiresAt === null) return null;
  const slot = document.createElement("span");
  slot.className = "list-row-bomb";
  slot.dataset.expiresAt = String(expiresAt);
  slot.setAttribute("role", "timer");
  const text = document.createElement("span");
  text.className = "list-row-bomb-text";
  slot.append(createIcon(Bomb, 12), text);
  draw(slot, expiresAt, now);
  return slot;
}

/** Redraws every bomb under `root` in place; touches nothing else, so a swipe, drag or scroll is undisturbed. */
export function tickRowSelfDestructs(root: ParentNode, now: number): void {
  for (const slot of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    draw(slot, Number(slot.dataset.expiresAt), now);
  }
}
