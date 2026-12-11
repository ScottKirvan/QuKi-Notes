import { Settings } from "lucide";
import { describe, expect, it } from "vitest";

import { entriesFor, type QuKiMenuEntry } from "./quKiMenu";

function entry(id: string, sources?: QuKiMenuEntry["sources"]): QuKiMenuEntry {
  return { id, order: 0, label: id, icon: Settings, sources, run: () => {} };
}

describe("entriesFor", () => {
  const all = [entry("properties"), entry("settings", ["editor"]), entry("delete", ["editor"]), entry("pick", ["list"])];

  it("given the editor, when entries are chosen, then shared and editor-only entries stay in order", () => {
    expect(entriesFor(all, "editor").map((e) => e.id)).toEqual(["properties", "settings", "delete"]);
  });

  it("given the list tray, when entries are chosen, then editor-only entries are left out", () => {
    expect(entriesFor(all, "list").map((e) => e.id)).toEqual(["properties", "pick"]);
  });
});
