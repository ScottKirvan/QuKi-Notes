import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { MarksPatch, QuKiMarks } from "quki-core";

export interface LockState {
  locked: boolean;
  /** Only meaningful while locked: task checkbox taps still work. */
  allowsChecks: boolean;
}

export const unlockedState: LockState = { locked: false, allowsChecks: false };

export function lockStateOf(marks: Pick<QuKiMarks, "lockedAt" | "lockAllowsChecks">): LockState {
  const locked = marks.lockedAt !== undefined;
  return { locked, allowsChecks: locked && marks.lockAllowsChecks === true };
}

export function lockPatch(now: Date): MarksPatch {
  return { lockedAt: now.toISOString() };
}

/** The checkbox setting belongs to a lock, so unlocking returns it to its default. */
export function unlockPatch(): MarksPatch {
  return { lockedAt: null, lockAllowsChecks: null };
}

export function allowChecksPatch(allow: boolean): MarksPatch {
  return { lockAllowsChecks: allow ? true : null };
}

export const setLockState = StateEffect.define<LockState>();

export const lockField = StateField.define<LockState>({
  create: () => unlockedState,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setLockState)) value = effect.value;
    return value;
  },
});

/**
 * A locked QuKi is not editable at all (contenteditable off, so no caret and
 * no software keyboard on Android) and read-only for every command. A task
 * checkbox tap is a programmatic dispatch, which read-only does not stop;
 * the widget asks `checksAllowed` first.
 */
export const lockExtension = [
  lockField,
  EditorView.editable.from(lockField, (lock) => !lock.locked),
  EditorState.readOnly.from(lockField, (lock) => lock.locked),
];

export function isLocked(state: EditorState): boolean {
  return state.field(lockField, false)?.locked ?? false;
}

export function checksAllowed(state: EditorState): boolean {
  const lock = state.field(lockField, false);
  return lock === undefined || !lock.locked || lock.allowsChecks;
}
