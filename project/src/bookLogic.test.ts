import type { BookInfo } from "quki-core";
import { describe, expect, it } from "vitest";

import { bookTitle, positionsAfterMove, readableTextOn, tabBarShows, uniqueFolderName } from "./bookLogic";

function book(id: string, position: number | null = null, name: string | null = null): BookInfo {
  return { id, label: id || "A", name, colour: "#e5534b", listOrder: "newest", position };
}

describe("bookTitle", () => {
  it("prefers the name, then the folder, and calls the main folder that", () => {
    expect(bookTitle(book("Work", null, "Day job"))).toBe("Day job");
    expect(bookTitle(book("Work"))).toBe("Work");
    expect(bookTitle(book(""))).toBe("Main folder");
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
    const { BOOK_COLOURS } = await import("quki-core");
    for (const colour of BOOK_COLOURS) expect(readableTextOn(colour)).not.toBeNull();
  });
});

describe("positionsAfterMove", () => {
  const books = [book(""), book("A"), book("B")];

  it("swaps with the neighbour and numbers every book that changed place", () => {
    expect(Object.fromEntries(positionsAfterMove(books, "B", "left"))).toEqual({ "": 0, B: 1, A: 2 });
  });

  it("stores positions for all books on the first move, since none had one", () => {
    expect(positionsAfterMove(books, "A", "right").size).toBe(3);
  });

  it("only writes the books whose place changed once positions exist", () => {
    const placed = [book("", 0), book("A", 1), book("B", 2)];
    expect([...positionsAfterMove(placed, "A", "right")].sort()).toEqual([
      ["A", 2],
      ["B", 1],
    ]);
  });

  it("does nothing at either end or for an unknown book", () => {
    expect(positionsAfterMove(books, "", "left").size).toBe(0);
    expect(positionsAfterMove(books, "B", "right").size).toBe(0);
    expect(positionsAfterMove(books, "nope", "left").size).toBe(0);
  });
});

describe("tabBarShows", () => {
  it("shows nothing with Codex mode off, only the plus tab with one book, and the tabs from two", () => {
    expect(tabBarShows(false, 3)).toEqual({ bookTabs: false, plusTab: false });
    expect(tabBarShows(true, 1)).toEqual({ bookTabs: false, plusTab: true });
    expect(tabBarShows(true, 2)).toEqual({ bookTabs: true, plusTab: true });
  });
});

describe("uniqueFolderName", () => {
  it("keeps a free name and numbers a taken one without regard to case", () => {
    expect(uniqueFolderName("Notes", ["a.md"])).toBe("Notes");
    expect(uniqueFolderName("Notes", ["notes"])).toBe("Notes 2");
    expect(uniqueFolderName("Notes", ["Notes", "notes 2"])).toBe("Notes 3");
  });
});
