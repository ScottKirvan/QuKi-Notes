import type { ListOrder } from "./folderConfig.js";
import { listSortTime, type MarksPatch, type QuKiMarks } from "./marks.js";
import type { QuKiSummary } from "./types.js";

export type OrderItem = Pick<QuKiSummary, "id" | "modifiedAt" | "marks">;

/** What a renumbered `order` steps by, so a later drag can usually sit between two neighbours. */
const ORDER_STEP = 1024;
/** What a time-placed QuKi steps by when it has no neighbour on one side, or the neighbours leave no gap. */
const TIME_STEP_MS = 1000;

export function isPinned(marks: Pick<QuKiMarks, "pinnedAt">): boolean {
  return marks.pinnedAt !== undefined;
}

export function pinPatch(now: Date): MarksPatch {
  return { pinnedAt: now.toISOString() };
}

export function unpinPatch(): MarksPatch {
  return { pinnedAt: null };
}

export function togglePinPatch(marks: Pick<QuKiMarks, "pinnedAt">, now: Date): MarksPatch {
  return isPinned(marks) ? unpinPatch() : pinPatch(now);
}

const ms = (iso: string | undefined): number => (iso === undefined ? Number.NaN : Date.parse(iso));

export function newestFirst(a: OrderItem, b: OrderItem): number {
  return ms(b.modifiedAt) - ms(a.modifiedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function sortTimeOf(item: OrderItem): number {
  return ms(listSortTime(item.modifiedAt, item.marks));
}

export function pinTimeOf(item: OrderItem): number {
  return ms(item.marks.pinnedAt);
}

function hasOrder(item: OrderItem): item is OrderItem & { marks: { order: number } } {
  return typeof item.marks.order === "number" && Number.isFinite(item.marks.order);
}

/** Most recently pinned first; ties fall back to the file's modification time, then the id. */
export function byPinTime(a: OrderItem, b: OrderItem): number {
  return pinTimeOf(b) - pinTimeOf(a) || newestFirst(a, b);
}

/**
 * The list's order (BEHAVIOR_SPEC.md §5 "Rows"): pinned first, the most
 * recently pinned first; then the rest by the list's order setting. Ties fall
 * back to the file's modification time, then the id, so the order is stable.
 */
export function orderItems<T extends OrderItem>(items: readonly T[], mode: ListOrder): T[] {
  const pinned = items.filter((item) => isPinned(item.marks)).sort(byPinTime);
  const rest = items.filter((item) => !isPinned(item.marks));
  if (mode === "newest") {
    rest.sort((a, b) => sortTimeOf(b) - sortTimeOf(a) || newestFirst(a, b));
  } else {
    const placed = rest.filter(hasOrder).sort((a, b) => a.marks.order! - b.marks.order! || newestFirst(a, b));
    const unplaced = rest.filter((item) => !hasOrder(item)).sort(newestFirst);
    rest.splice(0, rest.length, ...unplaced, ...placed);
  }
  return [...pinned, ...rest];
}

const iso = (time: number): string => new Date(time).toISOString();

/** A time strictly between the neighbours' (descending) times, or null when they leave no room. */
function timeBetween(above: number | undefined, below: number | undefined, nowMs: number): number | null {
  if (above === undefined && below === undefined) return null;
  if (above === undefined) return Math.max(nowMs, below! + 1);
  if (below === undefined) return above - TIME_STEP_MS;
  return above - below >= 2 ? Math.floor((above + below) / 2) : null;
}

/**
 * The patches that move one QuKi to `toIndex` in the list as it now shows
 * (`ordered`, from orderItems), or an empty map when nothing would change.
 *
 * A pinned QuKi stays among the pinned and an unpinned one among the rest, so
 * `toIndex` is clamped to the dragged QuKi's own group. Among the pinned the
 * place is the pin time; otherwise it is `sortAt` (with `sortAtFor` the file's
 * modification time) in Newest first, and `order` in Manual. Only the dragged
 * QuKi is written unless its neighbours leave no room, when its group is
 * renumbered. The file's modification time is never touched.
 */
export function planMove(ordered: readonly OrderItem[], id: string, toIndex: number, mode: ListOrder, nowMs: number): Map<string, MarksPatch> {
  const patches = new Map<string, MarksPatch>();
  const from = ordered.findIndex((item) => item.id === id);
  if (from === -1) return patches;
  const moved = ordered[from]!;
  const pinned = isPinned(moved.marks);
  const pinnedCount = ordered.filter((item) => isPinned(item.marks)).length;
  const group = pinned ? ordered.slice(0, pinnedCount) : ordered.slice(pinnedCount);
  const groupStart = pinned ? 0 : pinnedCount;
  const target = Math.max(0, Math.min(group.length - 1, toIndex - groupStart));
  if (target === from - groupStart) return patches;

  const others = group.filter((item) => item.id !== id);
  const final = [...others.slice(0, target), moved, ...others.slice(target)];
  const above = others[target - 1];
  const below = others[target];

  const timeKind = pinned ? "pin" : mode === "newest" ? "sort" : null;
  if (timeKind !== null) {
    const timeOf = timeKind === "pin" ? pinTimeOf : sortTimeOf;
    const patchFor = (item: OrderItem, time: number): MarksPatch =>
      timeKind === "pin" ? { pinnedAt: iso(time) } : { sortAt: iso(time), sortAtFor: item.modifiedAt };
    const placed = timeBetween(above && timeOf(above), below && timeOf(below), nowMs);
    if (placed !== null) {
      patches.set(id, patchFor(moved, placed));
      return patches;
    }
    const top = timeOf(others[0]!);
    final.forEach((item, index) => {
      const time = top - index * TIME_STEP_MS;
      if (item === moved || timeOf(item) !== time) patches.set(item.id, patchFor(item, time));
    });
    return patches;
  }

  const single = orderBetween(above, below);
  if (single !== null) {
    patches.set(id, { order: single });
    return patches;
  }
  final.forEach((item, index) => {
    const order = index * ORDER_STEP;
    if (item === moved || !hasOrder(item) || item.marks.order !== order) patches.set(item.id, { order });
  });
  return patches;
}

/**
 * Manual order: QuKis with no place yet sit above every placed one, so a
 * single value fits only when the dragged QuKi lands among or below placed
 * ones with a gap to spare, or below every unplaced one.
 */
function orderBetween(above: OrderItem | undefined, below: OrderItem | undefined): number | null {
  if (below === undefined) return above !== undefined && hasOrder(above) ? above.marks.order + ORDER_STEP : 0;
  if (!hasOrder(below)) return null;
  if (above === undefined || !hasOrder(above)) return below.marks.order - ORDER_STEP;
  const middle = (above.marks.order + below.marks.order) / 2;
  return middle > above.marks.order && middle < below.marks.order ? middle : null;
}
