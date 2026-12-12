import type { Line, Text } from "@codemirror/state";

import { formatCountdown } from "./selfDestruct";

/** How far above the scroller's top the title line's bottom must be before the title shows; stops flicker at the edge. */
export const TITLE_SCROLLED_OFF_THRESHOLD_PX = 4;

export interface StripSlots {
  title: boolean;
  timer: boolean;
  count: boolean;
}

/** `titleBottom` is the first line's bottom edge relative to the scroller's visible top; negative is above it. */
export function titleScrolledOff(titleBottom: number): boolean {
  return titleBottom < -TITLE_SCROLLED_OFF_THRESHOLD_PX;
}

export function stripSlots(input: {
  title: { text: string; bottom: number } | null;
  expiresAt: number | null;
  showWordCount: boolean;
}): StripSlots {
  return {
    title: input.title !== null && titleScrolledOff(input.title.bottom),
    timer: input.expiresAt !== null,
    count: input.showWordCount,
  };
}

export function stripVisible(slots: StripSlots): boolean {
  return slots.title || slots.timer || slots.count;
}

/** The strip's compact time: "59m 57s", or "now" once the time has passed. */
export function timerShortText(expiresAt: number, now: number): string {
  return expiresAt <= now ? "now" : formatCountdown(expiresAt - now);
}

/** The first line with text on it: the one the QuKi list's preview reads. */
export function firstContentLine(doc: Text): Line | null {
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.text.trim() !== "") return line;
  }
  return null;
}
