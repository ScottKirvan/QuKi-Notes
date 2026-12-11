import type { FlipDirection } from "./dogEar";

export interface FlipConfig {
  /** Horizontal travel needed to flip, in px. */
  minDistancePx: number;
  /** Horizontal travel must exceed vertical by this factor, so a scroll never flips. */
  axisRatio: number;
  /** A drag slower than this is a deliberate pointer drag, not a swipe. */
  maxDurationMs: number;
}

export const DEFAULT_FLIP_CONFIG: FlipConfig = { minDistancePx: 70, axisRatio: 2, maxDurationMs: 800 };

/** Left means the next QuKi, right the previous one (BEHAVIOR_SPEC.md §4). */
export function flipDirectionOf(dx: number, dy: number, elapsedMs: number, config: FlipConfig = DEFAULT_FLIP_CONFIG): FlipDirection | null {
  if (Math.abs(dx) < config.minDistancePx) return null;
  if (Math.abs(dx) < Math.abs(dy) * config.axisRatio) return null;
  if (elapsedMs > config.maxDurationMs) return null;
  return dx < 0 ? "next" : "previous";
}

export interface FlipGestureHooks<S> {
  /** Called when a gesture starts; the value comes back with the flip (the caret and selection before the gesture). */
  snapshot: () => S;
  /** True when text is selected: a swipe never flips then, and a selection handle drag is never one. */
  hasSelection: () => boolean;
  /** False while a flip is in progress or flipping is otherwise unavailable. */
  enabled: () => boolean;
  onFlip: (direction: FlipDirection, before: S) => void;
}

function scrollsSideways(target: EventTarget | null, boundary: HTMLElement): boolean {
  for (let node = target instanceof Element ? target : null; node && node !== boundary; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/**
 * Wires pointer events (touch, pen and mouse alike) on the editor's scroller
 * to a flip. It never takes over the gesture: a drag that starts on text and
 * ends with a selection (a mouse drag selecting) does not flip, a drag that
 * starts on blank space can only be a swipe, and the touch-action on the scroller
 * (pan-y) is what lets the browser keep vertical scrolling and hand
 * horizontal travel to us.
 */
export function attachFlipGesture<S>(scroller: HTMLElement, hooks: FlipGestureHooks<S>, config: FlipConfig = DEFAULT_FLIP_CONFIG): void {
  let active: { id: number; x: number; y: number; at: number; onText: boolean; before: S } | null = null;

  function stop(): void {
    active = null;
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", cancel, true);
  }
  function end(event: PointerEvent): void {
    if (!active || event.pointerId !== active.id) return;
    const { x, y, at, onText, before } = active;
    stop();
    if (onText && hooks.hasSelection()) return;
    const direction = flipDirectionOf(event.clientX - x, event.clientY - y, performance.now() - at, config);
    if (direction) hooks.onFlip(direction, before);
  }
  function cancel(event: PointerEvent): void {
    if (active && event.pointerId === active.id) stop();
  }

  scroller.addEventListener(
    "pointerdown",
    (event) => {
      if (active || !hooks.enabled()) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!event.isPrimary || hooks.hasSelection() || scrollsSideways(event.target, scroller)) return;
      active = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), onText: event.target instanceof Element && event.target.closest(".cm-line") !== null, before: hooks.snapshot() };
      window.addEventListener("pointerup", end, true);
      window.addEventListener("pointercancel", cancel, true);
    },
    true,
  );
}
