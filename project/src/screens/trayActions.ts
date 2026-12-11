import type { QuKiSummary } from "quki-core";

import type { OrderedAction } from "./actionRegistry";
import type { IconNode } from "./icons";

export interface TrayActionContext {
  item: QuKiSummary;
  /** The action's own button, for a menu or dialog it opens to anchor to and return focus to. */
  opener: HTMLElement;
}

/**
 * One button in a list row's swipe tray (BEHAVIOR_SPEC.md §5). The list view
 * draws whatever is registered, in order, so a new action is a registration
 * and no change to the swipe or the list.
 */
export interface TrayAction extends OrderedAction {
  label: string;
  icon: IconNode;
  /** The label and icon for this row when they depend on its marks (Lock or Unlock); `label` and `icon` are the defaults. */
  look?: (item: QuKiSummary) => { label: string; icon: IconNode };
  /** Set apart from the others, as Delete is. */
  danger?: boolean;
  /** True when the action is left out of the tray altogether (Move to notebook with Codex mode off). */
  hidden?: () => boolean;
  disabled?: (item: QuKiSummary) => boolean;
  /** True when running it changes the list, so the list re-reads after it. The tray closes either way. */
  changesList?: boolean;
  run: (context: TrayActionContext) => void | Promise<void>;
}

/** Orders for the actions the spec lists (§5), with room between for later ones. */
export const TRAY_ORDER = {
  dogEar: 100,
  pin: 200,
  lock: 300,
  moveToNotebook: 400,
  copyToNotebook: 500,
  more: 900,
  delete: 1000,
} as const;
