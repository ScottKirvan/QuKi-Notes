import { Bomb } from "lucide";

import { countdownText } from "../selfDestruct";
import { stripSlots, stripVisible, timerShortText } from "../statusStripModel";
import { countText, formatCount } from "../wordCount";
import { createIcon } from "./icons";

export interface StripTitle {
  text: string;
  /** The title line's bottom edge relative to the scroller's visible top. */
  bottom: number;
}

export interface StatusStrip {
  setShowWordCount(enabled: boolean): void;
  /** The open QuKi's self-destruct time; null hides the bomb slot. */
  setExpiresAt(expiresAt: number | null): void;
  /** Redraws the bomb slot's time; call about once a second. */
  tick(now: number): void;
  /** Call when the text changes; redrawn on the next frame. */
  refresh(): void;
  /** Call on scroll; the title is re-checked on the next frame. */
  onScroll(): void;
  /** Call when the toolbar shows or hides, or the editor's size changes. */
  reposition(): void;
}

const GAP_PX = 4;
const EDGE_PX = 8;

/**
 * The strip at the editor's bottom edge (BEHAVIOR_SPEC.md §4 "Status strip"):
 * title, bomb and time left, word count, each only when it applies. Taps
 * pass through it to the text underneath.
 */
export function createStatusStrip(
  container: HTMLElement,
  scroller: HTMLElement,
  source: { text: () => string; title: () => StripTitle | null },
  toolbarHeight: () => number,
  showWordCount: boolean,
): StatusStrip {
  const strip = document.createElement("div");
  strip.className = "status-strip";
  strip.hidden = true;

  const titleSlot = document.createElement("span");
  titleSlot.className = "status-slot status-title";
  titleSlot.hidden = true;

  const timerSlot = document.createElement("span");
  timerSlot.className = "status-slot status-timer";
  timerSlot.setAttribute("role", "timer");
  timerSlot.hidden = true;
  const timerText = document.createElement("span");
  timerSlot.append(createIcon(Bomb, 12), timerText);

  const countSlot = document.createElement("span");
  countSlot.className = "status-slot status-count";
  countSlot.setAttribute("aria-live", "polite");
  countSlot.hidden = true;

  strip.append(titleSlot, timerSlot, countSlot);
  container.appendChild(strip);

  let wordCountOn = showWordCount;
  let expiresAt: number | null = null;
  let frame: number | null = null;
  let countStale = true;

  function drawTimer(now: number): void {
    if (expiresAt === null) return;
    timerText.textContent = timerShortText(expiresAt, now);
    timerSlot.setAttribute("aria-label", countdownText(expiresAt, now));
  }

  function redraw(): void {
    const title = source.title();
    const slots = stripSlots({ title, expiresAt, showWordCount: wordCountOn });
    titleSlot.hidden = !slots.title;
    if (slots.title && title !== null && titleSlot.textContent !== title.text) titleSlot.textContent = title.text;
    timerSlot.hidden = !slots.timer;
    countSlot.hidden = !slots.count;
    if (slots.count && countStale) {
      countSlot.textContent = formatCount(countText(source.text()));
      countStale = false;
    }
    strip.hidden = !stripVisible(slots);
    reposition();
  }

  function schedule(): void {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      redraw();
    });
  }

  function reposition(): void {
    if (strip.hidden) return;
    strip.style.bottom = `${toolbarHeight() + GAP_PX}px`;
    const scrollbar = scroller.offsetWidth - scroller.clientWidth;
    strip.style.right = `${scrollbar + EDGE_PX}px`;
  }

  redraw();

  return {
    setShowWordCount(next) {
      wordCountOn = next;
      countStale = true;
      redraw();
    },
    setExpiresAt(next) {
      expiresAt = next;
      drawTimer(Date.now());
      redraw();
    },
    tick: drawTimer,
    refresh() {
      countStale = true;
      schedule();
    },
    onScroll: schedule,
    reposition,
  };
}
