import { describe, expect, it } from "vitest";

import { flipDirectionOf } from "./flipGesture";

describe("flipDirectionOf", () => {
  it("a swipe left goes to the next QuKi and right to the previous", () => {
    expect(flipDirectionOf(-120, 5, 200)).toBe("next");
    expect(flipDirectionOf(120, -5, 200)).toBe("previous");
  });

  it("ignores a short drag", () => {
    expect(flipDirectionOf(-30, 0, 100)).toBeNull();
  });

  it("ignores a mostly vertical drag, so scrolling never flips", () => {
    expect(flipDirectionOf(-100, 80, 200)).toBeNull();
  });

  it("ignores a slow drag", () => {
    expect(flipDirectionOf(-200, 0, 2000)).toBeNull();
  });
});
