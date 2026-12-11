/**
 * Pure decision logic for the right-to-left swipe-to-delete gesture
 * (BEHAVIOR_SPEC.md §5, §6). Kept free of the DOM so the thresholds are
 * unit-testable without a browser; see swipeToDelete.ts for the Pointer
 * Events wiring that calls into this.
 */

export interface SwipeGestureConfig {
  /** Movement below this, in any direction, reads as a tap rather than a drag. */
  tapThresholdPx: number;
  /** Fraction of the row's width that must be dragged left to commit the delete. */
  commitDistanceRatio: number;
  /** A leftward flick faster than this (px/ms) commits even short of commitDistanceRatio. */
  commitVelocityPxPerMs: number;
  /**
   * Fraction of the row's width a flick must still cover before velocity
   * alone can commit it. Without this floor, velocity is distance/elapsedMs
   * averaged over the *whole* gesture, so a handful of pixels released
   * within a couple of frames (a jitter, an incidental brush of the screen)
   * produces the same "fast" reading as a real flick - the distance is
   * negligible but the elapsed time is too, so the ratio comes out high
   * either way. Requiring a real fraction of the row first is what tells
   * the two apart.
   */
  commitVelocityMinDistanceRatio: number;
}

/**
 * tapThresholdPx: 10px covers normal finger jitter on a tap without
 * mistaking it for a drag.
 * commitDistanceRatio: 0.4 - a deliberate swipe past two-fifths of the row
 * commits; short of that it reads as "just looking" and snaps back.
 * commitVelocityPxPerMs: 0.5 (500px/s) - a fast flick commits even if
 * released before crossing the distance ratio, matching how swipe-to-
 * dismiss feels on Android and iOS.
 * commitVelocityMinDistanceRatio: 0.15 - a flick still has to cover about a
 * seventh of the row before its velocity counts; this is judgment, not a
 * spec value (BEHAVIOR_SPEC.md doesn't set one) - picked to sit well clear
 * of tap-threshold-sized jitter while staying well short of
 * commitDistanceRatio, so a real flick released early still commits.
 */
export const DEFAULT_SWIPE_CONFIG: SwipeGestureConfig = {
  tapThresholdPx: 10,
  commitDistanceRatio: 0.4,
  commitVelocityPxPerMs: 0.5,
  commitVelocityMinDistanceRatio: 0.15,
};

export type GestureAxis = "horizontal" | "vertical";

/**
 * Once movement exceeds the tap threshold, decides whether it reads as a
 * horizontal swipe or a vertical scroll - a diagonal drag must not hijack
 * the row from the page's own scrolling. Ties favour vertical (scrolling),
 * the safer default when direction is ambiguous.
 */
export function classifyAxis(dx: number, dy: number): GestureAxis {
  return Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
}

export function hasExceededTapThreshold(dx: number, dy: number, config: SwipeGestureConfig): boolean {
  return Math.abs(dx) >= config.tapThresholdPx || Math.abs(dy) >= config.tapThresholdPx;
}

/**
 * Only a right-to-left drag can reveal the delete background - both
 * BEHAVIOR_SPEC.md §5 and §6 specify "right-to-left." A rightward drag is
 * clamped to the resting position rather than allowed to overshoot.
 */
export function clampDragX(dx: number): number {
  return Math.min(0, dx);
}

export function shouldCommitSwipe(draggedX: number, rowWidthPx: number, elapsedMs: number, config: SwipeGestureConfig): boolean {
  if (rowWidthPx <= 0) return false;
  const distance = Math.abs(draggedX);
  const distanceRatio = distance / rowWidthPx;
  if (distanceRatio >= config.commitDistanceRatio) return true;

  const velocity = distance / Math.max(1, elapsedMs);
  return distanceRatio >= config.commitVelocityMinDistanceRatio && velocity >= config.commitVelocityPxPerMs;
}

/**
 * The row's tray (BEHAVIOR_SPEC.md §5 "The swipe tray"): the row slides left
 * to reveal it, by at most the tray's own width, never rightward past rest.
 * `startOffset` is where the row sat when the drag began (0 closed, minus the
 * tray width open).
 */
export function clampTrayOffset(startOffset: number, dx: number, trayWidthPx: number): number {
  return Math.max(-trayWidthPx, Math.min(0, startOffset + dx));
}

/**
 * Where a released drag settles. A flick in either direction decides it, as
 * long as it covered a real distance (the same jitter guard as
 * shouldCommitSwipe); otherwise it's whichever side of the half-way point the
 * row was let go on.
 */
export function shouldSettleTrayOpen(offset: number, dx: number, trayWidthPx: number, elapsedMs: number, config: SwipeGestureConfig): boolean {
  if (trayWidthPx <= 0) return false;
  const velocity = Math.abs(dx) / Math.max(1, elapsedMs);
  if (Math.abs(dx) >= config.tapThresholdPx * 2 && velocity >= config.commitVelocityPxPerMs) return dx < 0;
  return offset <= -trayWidthPx / 2;
}
