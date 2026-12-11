import { describe, expect, it } from "vitest";

import { dropIndex } from "./rowDrag";

describe("dropIndex", () => {
  const mids = [10, 30, 50];

  it("is the number of other rows whose centre is above the dragged row's centre", () => {
    expect(dropIndex(mids, 5, { min: 0, max: 3 })).toBe(0);
    expect(dropIndex(mids, 20, { min: 0, max: 3 })).toBe(1);
    expect(dropIndex(mids, 100, { min: 0, max: 3 })).toBe(3);
  });

  it("stays inside the bounds of the dragged row's group", () => {
    expect(dropIndex(mids, 5, { min: 2, max: 3 })).toBe(2);
    expect(dropIndex(mids, 100, { min: 0, max: 1 })).toBe(1);
  });
});
