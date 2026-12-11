import { Bookmark, Lock, Pin, Timer } from "lucide";
import type { QuKiMarks } from "quki-core";

import { createIcon, type IconNode } from "./icons";

interface RowMark {
  id: string;
  /** Lower comes first. */
  order: number;
  label: string;
  icon: IconNode;
  has: (marks: QuKiMarks) => boolean;
}

/** The small icons a list row shows for its marks (BEHAVIOR_SPEC.md §5); a later mark is one more entry. */
const ROW_MARKS: readonly RowMark[] = [
  { id: "dog-ear", order: 100, label: "Dog-eared", icon: Bookmark, has: (marks) => marks.dogEaredAt !== undefined },
  { id: "pin", order: 150, label: "Pinned", icon: Pin, has: (marks) => marks.pinnedAt !== undefined },
  { id: "self-destruct", order: 175, label: "Self-destructs", icon: Timer, has: (marks) => marks.expiresAt !== undefined },
  { id: "lock", order: 200, label: "Locked", icon: Lock, has: (marks) => marks.lockedAt !== undefined },
];

export function rowMarkIds(marks: QuKiMarks): string[] {
  return ROW_MARKS.filter((mark) => mark.has(marks))
    .sort((a, b) => a.order - b.order)
    .map((mark) => mark.id);
}

export function createRowMarks(marks: QuKiMarks): HTMLElement | null {
  const shown = ROW_MARKS.filter((mark) => mark.has(marks)).sort((a, b) => a.order - b.order);
  if (shown.length === 0) return null;
  const container = document.createElement("div");
  container.className = "list-row-marks";
  for (const mark of shown) {
    const icon = document.createElement("span");
    icon.className = "list-row-mark";
    icon.dataset.mark = mark.id;
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", mark.label);
    icon.title = mark.label;
    icon.append(createIcon(mark.icon, 16));
    container.append(icon);
  }
  return container;
}
