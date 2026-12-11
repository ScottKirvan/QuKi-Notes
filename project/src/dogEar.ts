import type { MarksPatch, QuKiMarks, QuKiSummary } from "quki-core";

export type FlipDirection = "next" | "previous";

export function isDogEared(marks: Pick<QuKiMarks, "dogEaredAt">): boolean {
  return marks.dogEaredAt !== undefined;
}

export function dogEarPatch(now: Date): MarksPatch {
  return { dogEaredAt: now.toISOString() };
}

export function unfoldPatch(): MarksPatch {
  return { dogEaredAt: null };
}

export function toggleDogEarPatch(marks: Pick<QuKiMarks, "dogEaredAt">, now: Date): MarksPatch {
  return isDogEared(marks) ? unfoldPatch() : dogEarPatch(now);
}

/**
 * The QuKis flipping moves through (BEHAVIOR_SPEC.md §4 "Dog-ear and
 * flipping"): the dog-eared ones, oldest dog-ear first, or with none the list
 * as given. Equal dog-ear times keep the list's order.
 */
export function flipSet(items: readonly Pick<QuKiSummary, "id" | "marks">[]): string[] {
  const dogEared = items.filter((item) => isDogEared(item.marks));
  if (dogEared.length === 0) return items.map((item) => item.id);
  return dogEared
    .map((item, index) => ({ id: item.id, at: Date.parse(item.marks.dogEaredAt!), index }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map((entry) => entry.id);
}

/**
 * The QuKi a swipe goes to, or null at either end (the set doesn't wrap).
 * When the open QuKi is not in the set (a blank one, or an un-dog-eared one
 * while others are dog-eared) next enters at the first and previous at the last.
 */
export function flipTarget(set: readonly string[], currentId: string | null, direction: FlipDirection): string | null {
  if (set.length === 0) return null;
  const at = currentId === null ? -1 : set.indexOf(currentId);
  if (at === -1) return direction === "next" ? set[0] : set[set.length - 1];
  const target = set[direction === "next" ? at + 1 : at - 1];
  return target ?? null;
}
