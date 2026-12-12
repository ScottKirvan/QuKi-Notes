import { describe, expect, it } from "vitest";
import { findMatches, matchAtOrAfter, matchCountLabel, stepMatch } from "./findMatches";

describe("findMatches", () => {
  it("finds every occurrence, left to right", () => {
    expect(findMatches("one two one", "one", false)).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
    ]);
  });

  it("ignores case by default and honours it when asked", () => {
    expect(findMatches("Apple apple APPLE", "apple", false)).toHaveLength(3);
    expect(findMatches("Apple apple APPLE", "apple", true)).toEqual([{ from: 6, to: 11 }]);
  });

  it("folds Unicode case and keeps offsets exact", () => {
    expect(findMatches("ÉCOLE école", "école", false)).toEqual([
      { from: 0, to: 5 },
      { from: 6, to: 11 },
    ]);
    expect(findMatches("İ x i", "x", false)).toEqual([{ from: 2, to: 3 }]);
  });

  it("treats regex characters literally", () => {
    expect(findMatches("a.b a+b (c) [d] a|b", ".", false)).toEqual([{ from: 1, to: 2 }]);
    expect(findMatches("a.b a+b (c) [d] a|b", "(c)", false)).toEqual([{ from: 8, to: 11 }]);
    expect(findMatches("a.b a+b (c) [d] a|b", "[d]", false)).toHaveLength(1);
    expect(findMatches("a.b a+b (c) [d] a|b", "a|b", false)).toEqual([{ from: 16, to: 19 }]);
  });

  it("does not overlap matches but finds adjacent ones", () => {
    expect(findMatches("aaa", "aa", false)).toEqual([{ from: 0, to: 2 }]);
    expect(findMatches("abab", "ab", false)).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
  });

  it("finds nothing for an empty query", () => {
    expect(findMatches("anything", "", false)).toEqual([]);
  });

  it("does not match across a newline", () => {
    expect(findMatches("one\ntwo", "one\ntwo", false)).toEqual([]);
    expect(findMatches("one\ntwo", "e\nt", false)).toEqual([]);
    expect(findMatches("one\ntwo", "ne", false)).toHaveLength(1);
  });

  it("finds astral characters whole", () => {
    expect(findMatches("a😀b😀", "😀", false)).toEqual([
      { from: 1, to: 3 },
      { from: 4, to: 6 },
    ]);
  });
});

describe("matchAtOrAfter", () => {
  const matches = [
    { from: 2, to: 4 },
    { from: 10, to: 12 },
  ];
  it("picks the first match at or after the position", () => {
    expect(matchAtOrAfter(matches, 0)).toBe(0);
    expect(matchAtOrAfter(matches, 2)).toBe(0);
    expect(matchAtOrAfter(matches, 3)).toBe(1);
    expect(matchAtOrAfter(matches, 10)).toBe(1);
  });
  it("wraps to the first match past the last", () => {
    expect(matchAtOrAfter(matches, 11)).toBe(0);
  });
  it("is -1 with no matches", () => {
    expect(matchAtOrAfter([], 0)).toBe(-1);
  });
});

describe("stepMatch", () => {
  it("wraps in both directions", () => {
    expect(stepMatch(0, 3, 1)).toBe(1);
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
    expect(stepMatch(1, 3, -1)).toBe(0);
  });
  it("handles one match and none", () => {
    expect(stepMatch(0, 1, 1)).toBe(0);
    expect(stepMatch(0, 1, -1)).toBe(0);
    expect(stepMatch(-1, 0, 1)).toBe(-1);
  });
  it("starts from the ends when nothing is current", () => {
    expect(stepMatch(-1, 3, 1)).toBe(0);
    expect(stepMatch(-1, 3, -1)).toBe(2);
  });
});

describe("matchCountLabel", () => {
  it("reads 3 of 12, No matches, or nothing", () => {
    expect(matchCountLabel("a", 2, 12)).toBe("3 of 12");
    expect(matchCountLabel("a", -1, 0)).toBe("No matches");
    expect(matchCountLabel("", -1, 0)).toBe("");
  });
});
