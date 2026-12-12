import { describe, expect, it } from "vitest";

import { previewText } from "./preview";
import { stripSlots, stripVisible, timerShortText, titleScrolledOff, TITLE_SCROLLED_OFF_THRESHOLD_PX } from "./statusStripModel";

const TITLE = { text: "Groceries", bottom: -50 };

describe("titleScrolledOff", () => {
  it("is false while the line is on screen or only just clipped", () => {
    expect(titleScrolledOff(20)).toBe(false);
    expect(titleScrolledOff(0)).toBe(false);
    expect(titleScrolledOff(-TITLE_SCROLLED_OFF_THRESHOLD_PX)).toBe(false);
  });
  it("is true once the line is past the threshold above the top", () => {
    expect(titleScrolledOff(-TITLE_SCROLLED_OFF_THRESHOLD_PX - 1)).toBe(true);
    expect(titleScrolledOff(-500)).toBe(true);
  });
});

describe("stripSlots", () => {
  it("shows no slot for a QuKi at the top with nothing set", () => {
    const slots = stripSlots({ title: { text: "x", bottom: 10 }, expiresAt: null, showWordCount: false });
    expect(slots).toEqual({ title: false, timer: false, count: false });
    expect(stripVisible(slots)).toBe(false);
  });
  it("shows the title only when scrolled off", () => {
    expect(stripSlots({ title: TITLE, expiresAt: null, showWordCount: false }).title).toBe(true);
  });
  it("has no title slot for an empty QuKi", () => {
    expect(stripSlots({ title: null, expiresAt: null, showWordCount: false }).title).toBe(false);
  });
  it("shows the timer slot only when a self-destruct is set", () => {
    expect(stripSlots({ title: null, expiresAt: 5, showWordCount: false })).toEqual({ title: false, timer: true, count: false });
  });
  it("shows the count slot only when the setting is on, and the strip needs any one slot", () => {
    const slots = stripSlots({ title: null, expiresAt: null, showWordCount: true });
    expect(slots).toEqual({ title: false, timer: false, count: true });
    expect(stripVisible(slots)).toBe(true);
  });
  it("shows all three together", () => {
    const slots = stripSlots({ title: TITLE, expiresAt: 5, showWordCount: true });
    expect(slots).toEqual({ title: true, timer: true, count: true });
  });
});

describe("the title text", () => {
  it("is the list's preview: first non-blank line, heading markers removed", () => {
    expect(previewText("\n\n## Plans\nmore")).toBe("Plans");
  });
  it("is null for an empty QuKi or a lone marker", () => {
    expect(previewText("")).toBeNull();
    expect(previewText("  \n ")).toBeNull();
    expect(previewText("###  ")).toBeNull();
  });
});

describe("timerShortText", () => {
  it("is the compact countdown with no wording", () => {
    expect(timerShortText(1_000_000 + 3_597_000, 1_000_000)).toBe("59m 57s");
    expect(timerShortText(1_000_000 + 7_500_000, 1_000_000)).toBe("2h 5m");
    expect(timerShortText(1_000_000 + 97_200_000, 1_000_000)).toBe("1d 3h");
  });
  it("reads now once the time has passed", () => {
    expect(timerShortText(1000, 1000)).toBe("now");
    expect(timerShortText(1000, 5000)).toBe("now");
  });
});
