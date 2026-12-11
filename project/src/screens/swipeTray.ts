import { DEFAULT_SWIPE_CONFIG, classifyAxis, clampTrayOffset, hasExceededTapThreshold, shouldSettleTrayOpen } from "./swipeGesture.js";

export interface SwipeTrayCallbacks {
  /** A release that never crossed the tap threshold, with the tray closed: open the row's QuKi. */
  onTap: () => void;
  /** True once a long-press has turned the press into a row drag, which the swipe and the tap then leave alone. */
  isDragging?: () => boolean;
}

export interface SwipeTray {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
}

const SETTLE_MS = 200;

let openTray: SwipeTray | null = null;

/**
 * Wires the Pointer Events API to a list row so a right-to-left drag slides
 * `content` aside to reveal `tray` (BEHAVIOR_SPEC.md §5 "The swipe tray"),
 * for mouse and touch alike. The tray's buttons live in `tray`; this owns
 * only the sliding, so what the tray holds is none of its business. `row`
 * gets `tray-revealing` while the tray is dragged or open, which is what
 * makes the tray visible and focusable.
 *
 * Only one tray is open at a time. A press anywhere outside the open row, a
 * tap on the row itself, a drag back, or Escape closes it. A right-click
 * (the contextmenu event) or ArrowLeft on the row opens it.
 */
export function attachSwipeTray(row: HTMLElement, content: HTMLElement, tray: HTMLElement, callbacks: SwipeTrayCallbacks): SwipeTray {
  const config = DEFAULT_SWIPE_CONFIG;

  let open = false;
  let trayWidth = 0;
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let startOffset = 0;
  let offset = 0;
  let axisDecided = false;
  let isSwipe = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  function setOffset(x: number, animate: boolean): void {
    offset = x;
    content.style.transition = animate ? `transform ${SETTLE_MS}ms ease` : "none";
    content.style.transform = `translateX(${x}px)`;
  }

  function reveal(): void {
    clearTimeout(hideTimer);
    row.classList.add("tray-revealing");
    trayWidth = tray.offsetWidth;
  }

  function settle(toOpen: boolean): void {
    if (toOpen) {
      reveal();
      setOffset(-trayWidth, true);
      open = true;
      openTray = handle;
      document.addEventListener("pointerdown", onOutsidePress, true);
      tray.removeAttribute("aria-hidden");
    } else {
      setOffset(0, true);
      open = false;
      if (openTray === handle) openTray = null;
      document.removeEventListener("pointerdown", onOutsidePress, true);
      tray.setAttribute("aria-hidden", "true");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => row.classList.remove("tray-revealing"), SETTLE_MS + 50);
    }
  }

  function onOutsidePress(e: PointerEvent): void {
    if (!row.isConnected) {
      document.removeEventListener("pointerdown", onOutsidePress, true);
      return;
    }
    if (e.target instanceof Node && row.contains(e.target)) return;
    settle(false);
  }

  const handle: SwipeTray = {
    open() {
      if (openTray && openTray !== handle) openTray.close();
      settle(true);
    },
    close() {
      if (open) settle(false);
    },
    isOpen: () => open,
  };

  function reset(): void {
    pointerId = null;
    axisDecided = false;
    isSwipe = false;
  }

  content.addEventListener("pointerdown", (e) => {
    if (pointerId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    startOffset = open ? -trayWidth : 0;
    axisDecided = false;
    isSwipe = false;
  });

  content.addEventListener("pointermove", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    if (callbacks.isDragging?.() === true) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!axisDecided) {
      if (!hasExceededTapThreshold(dx, dy, config)) return;
      axisDecided = true;
      isSwipe = classifyAxis(dx, dy) === "horizontal";
      if (isSwipe) {
        if (openTray && openTray !== handle) openTray.close();
        reveal();
        startOffset = open ? -trayWidth : 0;
        content.setPointerCapture(pointerId);
      }
    }
    if (!isSwipe) return;
    e.preventDefault();
    setOffset(clampTrayOffset(startOffset, dx, trayWidth), false);
  });

  content.addEventListener("pointerup", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const elapsed = performance.now() - startTime;
    const dx = e.clientX - startX;
    const wasSwipe = isSwipe;
    if (content.hasPointerCapture(pointerId)) content.releasePointerCapture(pointerId);
    reset();
    if (callbacks.isDragging?.() === true) return;
    if (!wasSwipe) {
      if (open) settle(false);
      else callbacks.onTap();
      return;
    }
    settle(shouldSettleTrayOpen(offset, dx, trayWidth, elapsed, config));
  });

  content.addEventListener("pointercancel", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    if (content.hasPointerCapture(pointerId)) content.releasePointerCapture(pointerId);
    const wasSwipe = isSwipe;
    reset();
    if (wasSwipe) settle(open);
  });

  content.addEventListener("contextmenu", (e) => {
    if ((e as PointerEvent).pointerType === "touch") return;
    e.preventDefault();
    handle.open();
  });

  content.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" && !open) {
      e.preventDefault();
      handle.open();
    } else if ((e.key === "Escape" || e.key === "ArrowRight") && open) {
      e.preventDefault();
      handle.close();
    }
  });

  tray.setAttribute("aria-hidden", "true");
  return handle;
}
