import { hasExceededTapThreshold, DEFAULT_SWIPE_CONFIG } from "./swipeGesture.js";

export const LONG_PRESS_MS = 450;
const EDGE_SCROLL_ZONE_PX = 56;
const EDGE_SCROLL_PX_PER_FRAME = 12;

export interface RowDragOptions {
  /** The element holding every row; a row's place is its index among the container's children. */
  container: HTMLElement;
  /** Whether a press on this row may start a drag now (not while searching, not while its tray is open). */
  enabled: () => boolean;
  /** The first and last place the row may be dropped on. */
  bounds: () => { min: number; max: number };
  /** The row was dropped on a different place. The caller saves and re-reads the list. */
  onDrop: (toIndex: number) => void | Promise<void>;
}

export interface RowDrag {
  /** True from the moment a long-press turned into a drag until the next press on the row, so the swipe and the tap leave it alone. */
  consumed: () => boolean;
}

interface Slot {
  element: HTMLElement;
  mid: number;
  height: number;
}

/** Where a dragged row's centre lands among the other rows' centres, kept inside the bounds. */
export function dropIndex(otherMids: readonly number[], centre: number, bounds: { min: number; max: number }): number {
  const above = otherMids.filter((mid) => mid < centre).length;
  return Math.max(bounds.min, Math.min(bounds.max, above));
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>(".view");
}

/**
 * Long-press and then drag a row to move it (BEHAVIOR_SPEC.md §5 "Rows"), for
 * touch and mouse alike. A press that moves before the hold is up is left to
 * the swipe and to scrolling; a press that stays put for LONG_PRESS_MS lifts
 * the row, and it then follows the pointer while the rows between slide out
 * of its way. Near the top or bottom of the view the list scrolls.
 */
export function attachRowDrag(row: HTMLElement, content: HTMLElement, options: RowDragOptions): RowDrag {
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastY = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dragging = false;
  let consumed = false;
  let slots: Slot[] = [];
  let from = 0;
  let target = 0;
  let scroller: HTMLElement | null = null;
  let scrollStart = 0;
  let frame = 0;

  const blockTouchScroll = (e: TouchEvent): void => {
    if (e.cancelable) e.preventDefault();
  };

  function disarm(): void {
    clearTimeout(timer);
    timer = undefined;
    pointerId = null;
  }

  function measure(): void {
    const view = scroller ?? document.documentElement;
    slots = Array.from(options.container.children).map((child) => {
      const rect = (child as HTMLElement).getBoundingClientRect();
      return { element: child as HTMLElement, mid: rect.top + view.scrollTop + rect.height / 2, height: rect.height };
    });
  }

  function layout(): void {
    const dy = lastY - startY + ((scroller?.scrollTop ?? 0) - scrollStart);
    const dragged = slots[from]!;
    row.style.transform = `translateY(${dy}px)`;
    const others = slots.filter((_, index) => index !== from).map((slot) => slot.mid);
    target = dropIndex(others, dragged.mid + dy, options.bounds());
    slots.forEach((slot, index) => {
      if (index === from) return;
      let shift = 0;
      if (from < index && index <= target) shift = -dragged.height;
      else if (target <= index && index < from) shift = dragged.height;
      slot.element.style.transform = shift === 0 ? "" : `translateY(${shift}px)`;
    });
  }

  function edgeScroll(): void {
    frame = 0;
    if (!dragging || scroller === null) return;
    const rect = scroller.getBoundingClientRect();
    let step = 0;
    if (lastY < rect.top + EDGE_SCROLL_ZONE_PX) step = -EDGE_SCROLL_PX_PER_FRAME;
    else if (lastY > rect.bottom - EDGE_SCROLL_ZONE_PX) step = EDGE_SCROLL_PX_PER_FRAME;
    if (step !== 0) {
      const before = scroller.scrollTop;
      scroller.scrollTop += step;
      if (scroller.scrollTop !== before) layout();
    }
    frame = requestAnimationFrame(edgeScroll);
  }

  function begin(): void {
    timer = undefined;
    if (pointerId === null || !options.enabled()) return;
    dragging = true;
    consumed = true;
    scroller = scrollParent(row);
    scrollStart = scroller?.scrollTop ?? 0;
    from = Array.from(options.container.children).indexOf(row);
    target = from;
    measure();
    try {
      content.setPointerCapture(pointerId);
    } catch {
      // the pointer is already gone; the next event ends the drag
    }
    document.addEventListener("touchmove", blockTouchScroll, { passive: false });
    row.classList.add("row-dragging");
    for (const slot of slots) if (slot.element !== row) slot.element.classList.add("row-shifting");
    try {
      navigator.vibrate?.(15);
    } catch {
      // no haptics here
    }
    frame = requestAnimationFrame(edgeScroll);
  }

  function cleanup(): void {
    dragging = false;
    cancelAnimationFrame(frame);
    document.removeEventListener("touchmove", blockTouchScroll);
    row.classList.remove("row-dragging");
    for (const slot of slots) {
      slot.element.classList.remove("row-shifting");
      slot.element.style.transform = "";
    }
    row.style.transform = "";
    slots = [];
    disarm();
  }

  content.addEventListener("pointerdown", (e) => {
    if (pointerId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    consumed = false;
    if (!options.enabled()) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    lastY = e.clientY;
    timer = setTimeout(begin, LONG_PRESS_MS);
  });

  content.addEventListener("pointermove", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    if (!dragging) {
      if (timer !== undefined && hasExceededTapThreshold(e.clientX - startX, e.clientY - startY, DEFAULT_SWIPE_CONFIG)) disarm();
      return;
    }
    e.preventDefault();
    lastY = e.clientY;
    layout();
  });

  content.addEventListener("pointerup", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    if (!dragging) {
      disarm();
      return;
    }
    if (content.hasPointerCapture(e.pointerId)) content.releasePointerCapture(e.pointerId);
    const dropped = target;
    const moved = dropped !== from;
    if (!moved) {
      cleanup();
      return;
    }
    const resting = slots.slice();
    const draggedHeightSum = resting
      .slice(Math.min(from, dropped) + (dropped > from ? 1 : 0), Math.max(from, dropped) + (dropped > from ? 1 : 0))
      .reduce((sum, slot) => sum + slot.height, 0);
    row.style.transform = `translateY(${dropped > from ? draggedHeightSum : -draggedHeightSum}px)`;
    row.classList.remove("row-dragging");
    cancelAnimationFrame(frame);
    document.removeEventListener("touchmove", blockTouchScroll);
    dragging = false;
    disarm();
    void Promise.resolve(options.onDrop(dropped)).finally(() => {
      for (const slot of resting) {
        slot.element.classList.remove("row-shifting");
        slot.element.style.transform = "";
      }
      row.style.transform = "";
      slots = [];
    });
  });

  content.addEventListener("pointercancel", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    if (dragging) cleanup();
    else disarm();
  });

  content.addEventListener("contextmenu", (e) => {
    if (timer !== undefined || dragging) e.preventDefault();
  });

  return { consumed: () => consumed };
}
