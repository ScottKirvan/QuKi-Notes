import type { FlipDirection } from "./dogEar";

/** Pulling past the end of the set moves the page at most this far, in px. */
const RUBBER_BAND_MAX_PX = 60;
const PREVIEW_MAX_CHARS = 4000;
const ANIMATION_MS = 180;

/** A release faster than this (px per ms) commits even a short drag. */
export const FLICK_VELOCITY = 0.4;
const FLICK_MIN_DISTANCE_PX = 24;

/** How far the page moves for a drag of dx when there is no page to reveal: it resists and tops out. */
export function rubberBand(dx: number): number {
  const pull = Math.abs(dx) * 0.5;
  return Math.sign(dx) * (pull * RUBBER_BAND_MAX_PX) / (pull + RUBBER_BAND_MAX_PX);
}

/** Whether a release completes the slide: far enough, or flicked the same way, and never when flicked back. */
export function shouldCommit(dx: number, velocity: number, minDistancePx: number): boolean {
  const travelled = Math.abs(dx);
  const towardsDrag = Math.sign(velocity) === Math.sign(dx);
  if (!towardsDrag && Math.abs(velocity) >= FLICK_VELOCITY) return false;
  if (travelled >= minDistancePx) return true;
  return towardsDrag && Math.abs(velocity) >= FLICK_VELOCITY && travelled >= FLICK_MIN_DISTANCE_PX;
}

/** Pointer speed in px per ms from the recent samples (oldest to newest), over the last windowMs. */
export function velocityOf(samples: readonly { t: number; x: number }[], windowMs = 100): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1]!;
  let first = last;
  for (let i = samples.length - 2; i >= 0 && last.t - samples[i]!.t <= windowMs; i--) first = samples[i]!;
  const elapsed = last.t - first.t;
  return elapsed > 0 ? (last.x - first.x) / elapsed : 0;
}

/** Where the page and the incoming page sit for a drag offset: the incoming one is a screen width beyond the finger. */
export function slideOffsets(direction: FlipDirection, offset: number, width: number): { page: number; incoming: number } {
  return { page: offset, incoming: offset + (direction === "next" ? width : -width) };
}

export interface SlideOptions {
  /** The editor's own element, the page that slides. */
  page: HTMLElement;
  /** The element that clips the page; the incoming preview lives in it. */
  host: HTMLElement;
  /** The text of the QuKi a flip in that direction would reveal, or null at the end of the set. */
  resolve: (direction: FlipDirection) => Promise<{ text: string } | null>;
  /** The real flip; true when the editor now shows the other QuKi. */
  flip: (direction: FlipDirection, before: { anchor: number; head: number }) => Promise<boolean>;
  reducedMotion: () => boolean;
}

export interface SlideController {
  enabled(): boolean;
  busy(): boolean;
  begin(direction: FlipDirection): void;
  move(dx: number): void;
  release(direction: FlipDirection, commit: boolean, before: { anchor: number; head: number }): Promise<void>;
  cancel(): void;
}

/**
 * The page follows the finger (transform only, so it is composited and never
 * lays out) with a read-only preview of the QuKi it reveals coming in from the
 * side. The real editor swaps in underneath once the flip has loaded it.
 */
export function createSlideController(options: SlideOptions): SlideController {
  const { page, host } = options;
  let direction: FlipDirection | null = null;
  let preview: HTMLElement | null = null;
  let resolved: { text: string } | null | undefined;
  let pending: Promise<{ text: string } | null> | null = null;
  let rawDx = 0;
  let animating = false;

  function width(): number {
    return host.clientWidth || window.innerWidth;
  }

  function place(pageX: number, incomingX: number, animate: boolean): void {
    const transition = animate ? `transform ${ANIMATION_MS}ms ease-out` : "none";
    page.style.transition = transition;
    page.style.transform = `translate3d(${pageX}px, 0, 0)`;
    if (preview) {
      preview.style.transition = transition;
      preview.style.transform = `translate3d(${incomingX}px, 0, 0)`;
    }
  }

  function settled(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ANIMATION_MS + 40));
  }

  function clear(): void {
    preview?.remove();
    preview = null;
    page.style.transition = "";
    page.style.transform = "";
    page.style.willChange = "";
    host.classList.remove("flip-sliding");
    direction = null;
    pending = null;
    resolved = undefined;
    rawDx = 0;
  }

  function buildPreview(): HTMLElement {
    const element = document.createElement("div");
    element.className = "flip-preview";
    element.setAttribute("aria-hidden", "true");
    element.style.fontSize = getComputedStyle(page).fontSize;
    host.appendChild(element);
    return element;
  }

  function move(dx: number): void {
    if (!direction) return;
    rawDx = dx;
    const w = width();
    const offset = resolved === null ? rubberBand(dx) : Math.max(-w, Math.min(w, dx));
    const { page: pageX, incoming } = slideOffsets(direction, offset, w);
    place(pageX, incoming, false);
  }

  async function snapBack(): Promise<void> {
    if (!direction) return;
    const { page: pageX, incoming } = slideOffsets(direction, 0, width());
    animating = true;
    place(pageX, incoming, true);
    await settled();
    animating = false;
    clear();
  }

  return {
    enabled: () => !options.reducedMotion(),
    busy: () => animating,
    begin(next) {
      preview?.remove();
      direction = next;
      resolved = undefined;
      host.classList.add("flip-sliding");
      page.style.willChange = "transform";
      preview = buildPreview();
      const shown = preview;
      const request = options.resolve(next).catch(() => null);
      pending = request;
      void request.then((target) => {
        if (pending !== request) return;
        resolved = target;
        if (target) shown.textContent = target.text.slice(0, PREVIEW_MAX_CHARS);
        else shown.hidden = true;
        move(rawDx);
      });
    },
    move,
    async release(dir, commit, before) {
      if (!direction || animating) return;
      if (resolved === undefined && pending) await pending;
      if (!commit || !resolved) {
        await snapBack();
        return;
      }
      const w = width();
      const out = slideOffsets(dir, dir === "next" ? -w : w, w);
      animating = true;
      place(out.page, out.incoming, true);
      const [flipped] = await Promise.all([options.flip(dir, before), settled()]);
      if (flipped) {
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        animating = false;
        clear();
        return;
      }
      animating = false;
      await snapBack();
    },
    cancel() {
      if (animating) return;
      void snapBack();
    },
  };
}
