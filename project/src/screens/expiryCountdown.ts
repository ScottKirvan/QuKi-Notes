import { countdownText } from "../selfDestruct";

export interface ExpiryCountdown {
  /** The open QuKi's self-destruct time and lock state; a null time hides the countdown. */
  set(expiresAt: number | null, locked: boolean): void;
  /** Redraws the text; call about once a second. */
  tick(now: number): void;
  /** Call when the toolbar shows or hides, or the editor's size changes. */
  reposition(): void;
}

const GAP_PX = 4;

/** The countdown at the bottom left of the editor (BEHAVIOR_SPEC.md §4 "Self-destruct"), above the formatting toolbar while it shows. */
export function createExpiryCountdown(container: HTMLElement, toolbarHeight: () => number): ExpiryCountdown {
  const element = document.createElement("div");
  element.id = "expiry-countdown";
  element.setAttribute("role", "timer");
  element.hidden = true;
  container.appendChild(element);

  let expiresAt: number | null = null;
  let locked = false;

  function reposition(): void {
    if (!element.hidden) element.style.bottom = `${toolbarHeight() + GAP_PX}px`;
  }

  function tick(now: number): void {
    if (expiresAt === null) return;
    element.textContent = countdownText(expiresAt, now, locked);
  }

  return {
    set(next, nextLocked) {
      expiresAt = next;
      locked = nextLocked;
      element.hidden = next === null;
      tick(Date.now());
      reposition();
    },
    tick,
    reposition,
  };
}
