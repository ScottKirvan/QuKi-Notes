import { describe, expect, it } from "vitest";

import { dogEarPatch, flipSet, flipTarget, toggleDogEarPatch, unfoldPatch } from "./dogEar";

const item = (id: string, dogEaredAt?: string) => ({ id, marks: dogEaredAt ? { dogEaredAt } : {} });

describe("flipSet", () => {
  it("is the list in its own order when nothing is dog-eared", () => {
    expect(flipSet([item("c"), item("a"), item("b")])).toEqual(["c", "a", "b"]);
  });

  it("is only the dog-eared QuKis, oldest dog-ear first", () => {
    const items = [item("a", "2026-12-03T00:00:00Z"), item("b"), item("c", "2026-12-01T00:00:00Z"), item("d", "2026-12-02T00:00:00Z")];
    expect(flipSet(items)).toEqual(["c", "d", "a"]);
  });

  it("keeps the list's order for equal dog-ear times", () => {
    const at = "2026-12-01T00:00:00Z";
    expect(flipSet([item("x", at), item("y", at)])).toEqual(["x", "y"]);
  });

  it("is empty for an empty list", () => {
    expect(flipSet([])).toEqual([]);
  });
});

describe("flipTarget", () => {
  const set = ["a", "b", "c"];

  it("goes to the next and previous QuKi", () => {
    expect(flipTarget(set, "b", "next")).toBe("c");
    expect(flipTarget(set, "b", "previous")).toBe("a");
  });

  it("does nothing at either end", () => {
    expect(flipTarget(set, "c", "next")).toBeNull();
    expect(flipTarget(set, "a", "previous")).toBeNull();
  });

  it("does nothing with one QuKi or none", () => {
    expect(flipTarget(["a"], "a", "next")).toBeNull();
    expect(flipTarget(["a"], "a", "previous")).toBeNull();
    expect(flipTarget([], "a", "next")).toBeNull();
    expect(flipTarget([], null, "previous")).toBeNull();
  });

  it("enters the set at its first, in either direction, when the open QuKi is not in it", () => {
    expect(flipTarget(set, "z", "next")).toBe("a");
    expect(flipTarget(set, "z", "previous")).toBe("a");
    expect(flipTarget(set, null, "next")).toBe("a");
    expect(flipTarget(set, null, "previous")).toBe("a");
  });
});

describe("patches", () => {
  const now = new Date("2026-12-10T01:02:03.000Z");

  it("dog-ears with the time and unfolds by clearing it", () => {
    expect(dogEarPatch(now)).toEqual({ dogEaredAt: "2026-12-10T01:02:03.000Z" });
    expect(unfoldPatch()).toEqual({ dogEaredAt: null });
  });

  it("toggles from the current marks", () => {
    expect(toggleDogEarPatch({}, now)).toEqual(dogEarPatch(now));
    expect(toggleDogEarPatch({ dogEaredAt: "2026-12-01T00:00:00Z" }, now)).toEqual(unfoldPatch());
  });
});
