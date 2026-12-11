import { describe, expect, it } from "vitest";

import { rubberBand, shouldCommit, slideOffsets, velocityOf } from "./flipSlide";

describe("shouldCommit", () => {
  it("commits past the distance", () => {
    expect(shouldCommit(-80, 0, 70)).toBe(true);
    expect(shouldCommit(80, 0.05, 70)).toBe(true);
  });

  it("snaps back a short, slow release", () => {
    expect(shouldCommit(-40, -0.1, 70)).toBe(false);
  });

  it("commits a short flick the same way", () => {
    expect(shouldCommit(-40, -0.6, 70)).toBe(true);
  });

  it("ignores a flick that is barely a drag", () => {
    expect(shouldCommit(-10, -0.9, 70)).toBe(false);
  });

  it("snaps back when the finger is flicked back after a long drag", () => {
    expect(shouldCommit(-150, 0.8, 70)).toBe(false);
  });
});

describe("velocityOf", () => {
  it("is the speed over the recent window", () => {
    expect(velocityOf([{ t: 0, x: 0 }, { t: 50, x: -25 }, { t: 100, x: -50 }])).toBeCloseTo(-0.5);
  });

  it("ignores samples older than the window", () => {
    expect(velocityOf([{ t: 0, x: 0 }, { t: 400, x: -300 }, { t: 450, x: -300 }, { t: 500, x: -300 }])).toBe(0);
  });

  it("is zero with fewer than two samples or no elapsed time", () => {
    expect(velocityOf([])).toBe(0);
    expect(velocityOf([{ t: 5, x: 1 }, { t: 5, x: 90 }])).toBe(0);
  });
});

describe("rubberBand", () => {
  it("resists: moves less than the finger and tops out", () => {
    expect(Math.abs(rubberBand(-100))).toBeLessThan(50);
    expect(Math.abs(rubberBand(-5000))).toBeLessThan(60);
  });

  it("keeps the direction and grows with the pull", () => {
    expect(rubberBand(-40)).toBeLessThan(0);
    expect(rubberBand(40)).toBeGreaterThan(0);
    expect(Math.abs(rubberBand(-200))).toBeGreaterThan(Math.abs(rubberBand(-100)));
  });
});

describe("slideOffsets", () => {
  it("brings the next page in from the right and the previous from the left", () => {
    expect(slideOffsets("next", -100, 400)).toEqual({ page: -100, incoming: 300 });
    expect(slideOffsets("previous", 100, 400)).toEqual({ page: 100, incoming: -300 });
  });
});
