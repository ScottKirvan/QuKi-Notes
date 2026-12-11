import type { NotebookInfo } from "quki-core";
import { describe, expect, it } from "vitest";

import { notebookTitle, positionsAfterMove, readableTextOn, tabBarShows, uniqueFolderName } from "./notebookLogic";

function notebook(id: string, position: number | null = null, name: string | null = null): NotebookInfo {
  return { id, label: id || "A", name, colour: "#e5534b", listOrder: "newest", position };
}

describe("notebookTitle", () => {
  it("prefers the name, then the folder, and calls the main folder that", () => {
    expect(notebookTitle(notebook("Work", null, "Day job"))).toBe("Day job");
    expect(notebookTitle(notebook("Work"))).toBe("Work");
    expect(notebookTitle(notebook(""))).toBe("Main folder");
  });
});

describe("readableTextOn", () => {
  it("is black on light and mid colours and white on dark ones", () => {
    expect(readableTextOn("#d4a72c")).toBe("#000000");
    expect(readableTextOn("#ffffff")).toBe("#000000");
    expect(readableTextOn("#102040")).toBe("#ffffff");
    expect(readableTextOn("#000")).toBe("#ffffff");
  });

  it("gives nothing for a colour it cannot read", () => {
    expect(readableTextOn("rebeccapurple")).toBeNull();
  });

  it("reads on every colour the rainbow default offers", async () => {
    const { NOTEBOOK_COLOURS } = await import("quki-core");
    for (const colour of NOTEBOOK_COLOURS) expect(readableTextOn(colour)).not.toBeNull();
  });
});

describe("positionsAfterMove", () => {
  const notebooks = [notebook(""), notebook("A"), notebook("B")];

  it("swaps with the neighbour and numbers every notebook that changed place", () => {
    expect(Object.fromEntries(positionsAfterMove(notebooks, "B", "left"))).toEqual({ "": 0, B: 1, A: 2 });
  });

  it("stores positions for all notebooks on the first move, since none had one", () => {
    expect(positionsAfterMove(notebooks, "A", "right").size).toBe(3);
  });

  it("only writes the notebooks whose place changed once positions exist", () => {
    const placed = [notebook("", 0), notebook("A", 1), notebook("B", 2)];
    expect([...positionsAfterMove(placed, "A", "right")].sort()).toEqual([
      ["A", 2],
      ["B", 1],
    ]);
  });

  it("does nothing at either end or for an unknown notebook", () => {
    expect(positionsAfterMove(notebooks, "", "left").size).toBe(0);
    expect(positionsAfterMove(notebooks, "B", "right").size).toBe(0);
    expect(positionsAfterMove(notebooks, "nope", "left").size).toBe(0);
  });
});

describe("tabBarShows", () => {
  it("shows nothing with Codex mode off, only the plus tab with one notebook, and the tabs from two", () => {
    expect(tabBarShows(false, 3)).toEqual({ notebookTabs: false, plusTab: false });
    expect(tabBarShows(true, 1)).toEqual({ notebookTabs: false, plusTab: true });
    expect(tabBarShows(true, 2)).toEqual({ notebookTabs: true, plusTab: true });
  });
});

describe("uniqueFolderName", () => {
  it("keeps a free name and numbers a taken one without regard to case", () => {
    expect(uniqueFolderName("Notes", ["a.md"])).toBe("Notes");
    expect(uniqueFolderName("Notes", ["notes"])).toBe("Notes 2");
    expect(uniqueFolderName("Notes", ["Notes", "notes 2"])).toBe("Notes 3");
  });
});
