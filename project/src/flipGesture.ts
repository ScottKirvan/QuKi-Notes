import type { FlipDirection } from "./dogEar";
import { shouldCommit, velocityOf } from "./flipSlide";

export interface FlipConfig {
  /** Horizontal travel needed to flip, in px. */
  minDistancePx: number;
  /** Horizontal travel must exceed vertical by this factor, so a scroll never flips. */
  axisRatio: number;
  /** A drag slower than this is a deliberate pointer drag, not a swipe. */
  maxDurationMs: number;
  /** Horizontal travel after which a drag counts as a slide (it must also pass axisRatio). */
  slopPx: number;
}

export const DEFAULT_FLIP_CONFIG: FlipConfig = { minDistancePx: 70, axisRatio: 2, maxDurationMs: 800, slopPx: 12 };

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
  /** When present, a drag only starts a flip when it begins on a target this accepts (the gesture may be attached to a wider element than the editor). */
  startsOn?: (target: EventTarget | null) => boolean;
  onFlip: (direction: FlipDirection, before: S) => void;
  /** When present and enabled, the page follows the finger and the release decides; onFlip is then not used. */
  slide?: {
    enabled: () => boolean;
    begin: (direction: FlipDirection) => void;
    move: (dx: number) => void;
    release: (direction: FlipDirection, commit: boolean, before: S, dx: number) => void;
    cancel: () => void;
  };
}

function scrollsSideways(target: EventTarget | null, boundary: HTMLElement): boolean {
  for (let node = target instanceof Element ? target : null; node && node !== boundary; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/** A drag that began on a button must not also tap it when the finger lifts over it. */
function swallowNextClick(): void {
  const swallow = (event: Event): void => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, true);
  setTimeout(() => window.removeEventListener("click", swallow, true), 100);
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
  let active: { id: number; x: number; y: number; at: number; onText: boolean; before: S; slides: boolean; sliding: FlipDirection | null; dead: boolean; samples: { t: number; x: number }[] } | null = null;

  function stop(): void {
    active = null;
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", cancel, true);
    window.removeEventListener("pointermove", move, true);
  }
  function move(event: PointerEvent): void {
    if (!active || event.pointerId !== active.id || !active.slides || active.dead || !hooks.slide) return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    active.samples.push({ t: performance.now(), x: event.clientX });
    if (active.samples.length > 12) active.samples.shift();
    if (active.onText && hooks.hasSelection()) {
      if (active.sliding) hooks.slide.cancel();
      active.sliding = null;
      active.dead = true;
      return;
    }
    if (!active.sliding && (Math.abs(dx) < config.slopPx || Math.abs(dx) < Math.abs(dy) * config.axisRatio)) return;
    const direction: FlipDirection = dx < 0 ? "next" : "previous";
    if (active.sliding !== direction) {
      active.sliding = direction;
      hooks.slide.begin(direction);
    }
    hooks.slide.move(dx);
  }
  function end(event: PointerEvent): void {
    if (!active || event.pointerId !== active.id) return;
    const { x, y, at, onText, before, slides, sliding, samples } = active;
    stop();
    if (sliding) swallowNextClick();
    if (slides && hooks.slide) {
      if (!sliding) return;
      if (onText && hooks.hasSelection()) {
        hooks.slide.cancel();
        return;
      }
      const dx = event.clientX - x;
      hooks.slide.release(sliding, shouldCommit(dx, velocityOf(samples), config.minDistancePx), before, dx);
      return;
    }
    if (onText && hooks.hasSelection()) return;
    const direction = flipDirectionOf(event.clientX - x, event.clientY - y, performance.now() - at, config);
    if (direction) hooks.onFlip(direction, before);
  }
  function cancel(event: PointerEvent): void {
    if (!active || event.pointerId !== active.id) return;
    const sliding = active.sliding;
    stop();
    if (sliding) hooks.slide?.cancel();
  }

  scroller.addEventListener(
    "pointerdown",
    (event) => {
      if (active && event.pointerId !== active.id && event.pointerType === "touch") {
        // A second finger makes this a pinch, never a flip: whatever started is undone.
        const sliding = active.sliding;
        stop();
        if (sliding) hooks.slide?.cancel();
        return;
      }
      if (active || !hooks.enabled()) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!event.isPrimary || hooks.hasSelection() || (hooks.startsOn && !hooks.startsOn(event.target)) || scrollsSideways(event.target, scroller)) return;
      active = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), onText: event.target instanceof Element && event.target.closest(".cm-line") !== null, before: hooks.snapshot(), slides: hooks.slide?.enabled() ?? false, sliding: null, dead: false, samples: [{ t: performance.now(), x: event.clientX }] };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", end, true);
      window.addEventListener("pointercancel", cancel, true);
    },
    true,
  );
}
