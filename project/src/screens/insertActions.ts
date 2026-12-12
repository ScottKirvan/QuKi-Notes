import { CalendarClock, CalendarDays, ImagePlus, Link } from "lucide";
import { formatDate, formatTimestamp } from "../insertText";
import type { ActionRegistry } from "./actionRegistry";
import type { QuKiMenuEntry } from "./quKiMenu";

/** The Insert panel's entries, in order. More slot in with gaps between the numbers. */
export const INSERT_ORDER = {
  photo: 100,
  timestamp: 200,
  date: 300,
  link: 400,
} as const;

export interface InsertDeps {
  isLocked: () => boolean;
  now: () => Date;
  insertText: (text: string) => void;
  pickPhoto: () => void;
  /** True when the caret is inside a link the editor can change, so the entry is Edit link. */
  isEditingLink: () => boolean;
  openLink: () => void;
}

export function registerInsertActions(registry: ActionRegistry<QuKiMenuEntry>, deps: InsertDeps): void {
  const disabled = (): boolean => deps.isLocked();
  registry.register({
    id: "photo",
    order: INSERT_ORDER.photo,
    label: "Photo",
    icon: ImagePlus,
    disabled,
    run: () => deps.pickPhoto(),
  });
  registry.register({
    id: "timestamp",
    order: INSERT_ORDER.timestamp,
    label: "Timestamp",
    icon: CalendarClock,
    disabled,
    run: () => deps.insertText(formatTimestamp(deps.now())),
  });
  registry.register({
    id: "date",
    order: INSERT_ORDER.date,
    label: "Date",
    icon: CalendarDays,
    disabled,
    run: () => deps.insertText(formatDate(deps.now())),
  });
  registry.register({
    id: "link",
    order: INSERT_ORDER.link,
    get label() {
      return deps.isEditingLink() ? "Edit link" : "Link";
    },
    icon: Link,
    disabled,
    run: () => deps.openLink(),
  });
}
