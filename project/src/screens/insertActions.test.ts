import { describe, expect, it, vi } from "vitest";

import { createActionRegistry } from "./actionRegistry";
import { registerInsertActions } from "./insertActions";
import type { QuKiMenuContext, QuKiMenuEntry } from "./quKiMenu";

const context: QuKiMenuContext = { source: "editor", id: null };

function setup(locked = false) {
  const registry = createActionRegistry<QuKiMenuEntry>();
  const insertText = vi.fn();
  const pickPhoto = vi.fn();
  const openLink = vi.fn();
  const state = { editingLink: false };
  registerInsertActions(registry, {
    isLocked: () => locked,
    now: () => new Date(2026, 11, 12, 14, 5),
    insertText,
    pickPhoto,
    isEditingLink: () => state.editingLink,
    openLink,
  });
  return { registry, insertText, pickPhoto, openLink, state };
}

describe("insert actions", () => {
  it("given the registry, when listed, then Photo, Timestamp and Date come in that order with names", () => {
    expect(setup().registry.list().map((e) => [e.id, e.label])).toEqual([
      ["photo", "Photo"],
      ["timestamp", "Timestamp"],
      ["date", "Date"],
      ["link", "Link"],
    ]);
  });

  it("given the caret is in a link, then the entry is named Edit link; otherwise Link", () => {
    const { registry, state } = setup();
    const link = registry.list().find((e) => e.id === "link")!;
    expect(link.label).toBe("Link");
    state.editingLink = true;
    expect(link.label).toBe("Edit link");
  });

  it("given Link is run, then the link dialog opens", () => {
    const { registry, openLink } = setup();
    void registry.list().find((e) => e.id === "link")!.run(context);
    expect(openLink).toHaveBeenCalledOnce();
  });

  it("given Timestamp and Date are run, then local text in the proposed formats is inserted", () => {
    const { registry, insertText } = setup();
    for (const entry of registry.list()) if (entry.id === "timestamp" || entry.id === "date") void entry.run(context);
    expect(insertText.mock.calls).toEqual([["2026-12-12 14:05"], ["2026-12-12"]]);
  });

  it("given Photo is run, then the photo picker opens", () => {
    const { registry, pickPhoto } = setup();
    void registry.list()[0]!.run(context);
    expect(pickPhoto).toHaveBeenCalledOnce();
  });

  it("given a locked QuKi, then every entry is disabled", () => {
    expect(setup(true).registry.list().every((e) => e.disabled?.(context) === true)).toBe(true);
  });
});
