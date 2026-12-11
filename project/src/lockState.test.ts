import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { allowChecksPatch, checksAllowed, isLocked, lockExtension, lockPatch, lockStateOf, setLockState, unlockPatch } from "./lockState";

describe("lockStateOf", () => {
  it("is unlocked without a lockedAt, whatever the checkbox setting says", () => {
    expect(lockStateOf({})).toEqual({ locked: false, allowsChecks: false });
    expect(lockStateOf({ lockAllowsChecks: true })).toEqual({ locked: false, allowsChecks: false });
  });

  it("is locked with a lockedAt, and allows checks only when the setting is true", () => {
    expect(lockStateOf({ lockedAt: "2026-12-10T00:00:00.000Z" })).toEqual({ locked: true, allowsChecks: false });
    expect(lockStateOf({ lockedAt: "2026-12-10T00:00:00.000Z", lockAllowsChecks: true })).toEqual({ locked: true, allowsChecks: true });
    expect(lockStateOf({ lockedAt: "2026-12-10T00:00:00.000Z", lockAllowsChecks: false })).toEqual({ locked: true, allowsChecks: false });
  });
});

describe("mark patches", () => {
  it("locks with the time", () => {
    expect(lockPatch(new Date("2026-12-10T08:00:00.000Z"))).toEqual({ lockedAt: "2026-12-10T08:00:00.000Z" });
  });

  it("unlocks by clearing the lock and its checkbox setting", () => {
    expect(unlockPatch()).toEqual({ lockedAt: null, lockAllowsChecks: null });
  });

  it("stores the checkbox setting only when on, and clears it when off", () => {
    expect(allowChecksPatch(true)).toEqual({ lockAllowsChecks: true });
    expect(allowChecksPatch(false)).toEqual({ lockAllowsChecks: null });
  });
});

describe("lockExtension", () => {
  const make = (): EditorState => EditorState.create({ doc: "- [ ] a", extensions: [lockExtension] });

  it("starts editable and not read-only", () => {
    const state = make();
    expect(isLocked(state)).toBe(false);
    expect(state.facet(EditorView.editable)).toBe(true);
    expect(state.readOnly).toBe(false);
    expect(checksAllowed(state)).toBe(true);
  });

  it("is not editable and is read-only once locked", () => {
    const state = make().update({ effects: setLockState.of({ locked: true, allowsChecks: false }) }).state;
    expect(isLocked(state)).toBe(true);
    expect(state.facet(EditorView.editable)).toBe(false);
    expect(state.readOnly).toBe(true);
    expect(checksAllowed(state)).toBe(false);
  });

  it("allows checks only when the lock's setting says so", () => {
    const state = make().update({ effects: setLockState.of({ locked: true, allowsChecks: true }) }).state;
    expect(checksAllowed(state)).toBe(true);
  });

  it("is editable again after unlocking", () => {
    let state = make().update({ effects: setLockState.of({ locked: true, allowsChecks: true }) }).state;
    state = state.update({ effects: setLockState.of({ locked: false, allowsChecks: false }) }).state;
    expect(state.facet(EditorView.editable)).toBe(true);
    expect(state.readOnly).toBe(false);
  });

  it("allows checks on a state with no lock field at all", () => {
    expect(checksAllowed(EditorState.create({ doc: "x" }))).toBe(true);
  });
});
