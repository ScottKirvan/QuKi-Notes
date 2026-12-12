import { FONT_SIZES, type FontSize } from "./fontSize";

const MIN_PX = FONT_SIZES[0].px;
const MAX_PX = FONT_SIZES[FONT_SIZES.length - 1]!.px;

export function clampPx(px: number): number {
  return Math.min(MAX_PX, Math.max(MIN_PX, px));
}

/** The live size under a pinch: the size when the fingers landed, scaled by how far they have spread, held between Teeny and Huge. */
export function pinchPx(startPx: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance >= 0)) return clampPx(startPx);
  return clampPx((startPx * distance) / startDistance);
}

/** The step a released pinch settles on: the one whose size is closest. Halfway between two steps goes to the larger one. */
export function nearestStep(px: number): FontSize {
  const target = clampPx(px);
  let best = FONT_SIZES[0] as (typeof FONT_SIZES)[number];
  for (const step of FONT_SIZES) {
    if (Math.abs(step.px - target) <= Math.abs(best.px - target)) best = step;
  }
  return best.id;
}

/** One step bigger (positive) or smaller (negative), stopping at Huge and Teeny. */
export function stepBy(size: FontSize, delta: number): FontSize {
  const index = FONT_SIZES.findIndex((step) => step.id === size);
  const next = Math.min(FONT_SIZES.length - 1, Math.max(0, index + delta));
  return FONT_SIZES[next]!.id;
}

export type ZoomKey = "in" | "out" | "reset";

export function zoomKeyOf(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): ZoomKey | null {
  if (event.ctrlKey === event.metaKey || event.altKey) return null;
  if (event.key === "+" || event.key === "=") return "in";
  if (event.shiftKey) return null;
  if (event.key === "-" || event.key === "_") return "out";
  if (event.key === "0") return "reset";
  return null;
}

export function applyZoomKey(size: FontSize, key: ZoomKey): FontSize {
  if (key === "reset") return "normal";
  return stepBy(size, key === "in" ? 1 : -1);
}

/**
 * Ctrl+wheel (and a trackpad pinch, which browsers report as Ctrl+wheel) as a size factor. A mouse-wheel
 * notch reports about 100 and a trackpad pinch a few per event, so each event is capped before it counts.
 */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const lines = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 100 : deltaY;
  return Math.exp((-Math.max(-20, Math.min(20, lines)) * 0.01));
}

export function stepLabel(size: FontSize): string {
  return FONT_SIZES.find((step) => step.id === size)!.label;
}
