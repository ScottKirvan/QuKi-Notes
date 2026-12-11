import { describe, expect, it } from "vitest";

import { mapOffsetAcrossEdit } from "./flipMemory";

describe("mapOffsetAcrossEdit", () => {
  it("keeps an offset when the text is unchanged", () => {
    expect(mapOffsetAcrossEdit("abc", "abc", 2)).toBe(2);
  });

  it("keeps an offset before the changed stretch", () => {
    expect(mapOffsetAcrossEdit("one\ntwo\nthree", "one\ntwo\nthree\nfour", 2)).toBe(2);
  });

  it("moves an offset after a line added above it", () => {
    expect(mapOffsetAcrossEdit("one\ntwo", "zero\none\ntwo", 5)).toBe(10);
  });

  it("moves an offset back after lines deleted above it", () => {
    expect(mapOffsetAcrossEdit("a\nb\nc\nd", "c\nd", 6)).toBe(2);
  });

  it("puts an offset inside a replaced stretch at the end of the replacement", () => {
    expect(mapOffsetAcrossEdit("head MIDDLE tail", "head X tail", 8)).toBe(6);
  });

  it("never lands outside the new text", () => {
    expect(mapOffsetAcrossEdit("long text here", "", 10)).toBe(0);
    expect(mapOffsetAcrossEdit("abcdef", "ab", 6)).toBe(2);
  });
});
