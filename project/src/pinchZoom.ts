import type { EditorView } from "@codemirror/view";

import { fontSizePx, type FontSize } from "./fontSize";
import { clampPx, nearestStep, pinchPx, wheelFactor } from "./textZoom";

export interface TextZoomHooks {
  view: EditorView;
  /** The element the gesture is attached to (the same one the flip gesture uses). */
  host: HTMLElement;
  /** False off the QuKi editor page. */
  enabled: () => boolean;
  current: () => FontSize;
  /** Saves the step as the Text size setting and applies it. */
  commit: (size: FontSize) => void;
  /** Called when a pinch or wheel settles, with the step it settled on. */
  settled: (size: FontSize) => void;
}

const MIN_START_DISTANCE_PX = 24;
const WHEEL_SETTLE_MS = 180;
const CLICK_GUARD_MS = 100;

interface Anchor {
  lineFrom: number;
  fraction: number;
}

function swallowNextClick(): void {
  const swallow = (event: Event): void => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, true);
  setTimeout(() => window.removeEventListener("click", swallow, true), CLICK_GUARD_MS);
}

/**
 * A two-finger pinch on the editor (and Ctrl+wheel, which is also what a
 * trackpad pinch arrives as) changes the editor's text size live, then
 * snaps to the nearest step and saves it as the Text size setting.
 *
 * The scroller's touch-action (pan-y, no pinch-zoom) is what keeps the
 * browser from zooming the page; the pointer events here only watch, they
 * never preventDefault, so tapping, selecting and typing are untouched. The
 * wheel listener is the one non-passive listener: without preventDefault the
 * browser would also zoom the whole page on Ctrl+wheel.
 */
export function attachTextZoom(hooks: TextZoomHooks): void {
  const { view, host } = hooks;
  const touches = new Map<number, { x: number; y: number }>();
  let session: { startPx: number; startDistance: number; livePx: number; anchor: Anchor | null; moved: boolean; lastY: number } | null = null;
  let wheel: { startPx: number; livePx: number; anchor: Anchor | null; timer: number } | null = null;

  function anchorAt(x: number, y: number): Anchor | null {
    const pos = view.posAtCoords({ x, y }, false);
    const line = view.state.doc.lineAt(pos);
    const el = lineElement(line.from);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { lineFrom: line.from, fraction: rect.height > 0 ? Math.min(1, Math.max(0, (y - rect.top) / rect.height)) : 0 };
  }
  function lineElement(lineFrom: number): HTMLElement | null {
    try {
      const node = view.domAtPos(lineFrom).node;
      const element = node instanceof Element ? node : node.parentElement;
      return element?.closest<HTMLElement>(".cm-line") ?? null;
    } catch {
      return null;
    }
  }
  /** Scrolls so the line the fingers started on is still under them. */
  function keepAnchored(anchor: Anchor | null, y: number): void {
    if (!anchor) return;
    const el = lineElement(anchor.lineFrom);
    if (!el || !el.isConnected) return;
    const rect = el.getBoundingClientRect();
    view.scrollDOM.scrollTop += rect.top + anchor.fraction * rect.height - y;
  }
  function applyLive(px: number): void {
    view.dom.style.fontSize = `${px}px`;
  }
  function settle(livePx: number, anchor: Anchor | null, y: number): FontSize {
    const step = nearestStep(livePx);
    view.dom.style.fontSize = "";
    hooks.commit(step);
    keepAnchored(anchor, y);
    hooks.settled(step);
    return step;
  }
  function centre(): { x: number; y: number } {
    const [a, b] = [...touches.values()];
    return { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
  }
  function distance(): number {
    const [a, b] = [...touches.values()];
    return Math.hypot(a!.x - b!.x, a!.y - b!.y);
  }

  function begin(): void {
    const start = distance();
    if (start < MIN_START_DISTANCE_PX) return;
    const mid = centre();
    session = { startPx: fontSizePx(hooks.current()), startDistance: start, livePx: fontSizePx(hooks.current()), anchor: anchorAt(mid.x, mid.y), moved: false, lastY: mid.y };
  }
  function finish(): void {
    if (!session) return;
    const done = session;
    session = null;
    swallowNextClick();
    if (done.moved) settle(done.livePx, done.anchor, done.lastY);
  }

  host.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType !== "touch" || !hooks.enabled()) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size === 2 && !session) begin();
    },
    true,
  );
  window.addEventListener(
    "pointermove",
    (event) => {
      const touch = touches.get(event.pointerId);
      if (!touch) return;
      touch.x = event.clientX;
      touch.y = event.clientY;
      if (!session || touches.size !== 2) return;
      const px = pinchPx(session.startPx, session.startDistance, distance());
      const mid = centre();
      session.lastY = mid.y;
      if (px === session.livePx && !session.moved) return;
      session.moved = true;
      session.livePx = px;
      applyLive(px);
      keepAnchored(session.anchor, mid.y);
    },
    true,
  );
  const lift = (event: PointerEvent): void => {
    if (!touches.delete(event.pointerId)) return;
    finish();
  };
  window.addEventListener("pointerup", lift, true);
  window.addEventListener("pointercancel", lift, true);

  host.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey || !hooks.enabled()) return;
      event.preventDefault();
      if (!wheel) {
        const px = fontSizePx(hooks.current());
        wheel = { startPx: px, livePx: px, anchor: anchorAt(event.clientX, event.clientY), timer: 0 };
      }
      wheel.livePx = clampPx(wheel.livePx * wheelFactor(event.deltaY, event.deltaMode));
      applyLive(wheel.livePx);
      keepAnchored(wheel.anchor, event.clientY);
      clearTimeout(wheel.timer);
      const y = event.clientY;
      const current = wheel;
      current.timer = window.setTimeout(() => {
        wheel = null;
        settle(current.livePx, current.anchor, y);
      }, WHEEL_SETTLE_MS);
    },
    { passive: false },
  );
}
