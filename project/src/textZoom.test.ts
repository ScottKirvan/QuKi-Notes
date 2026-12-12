import { describe, expect, it } from "vitest";

import { applyZoomKey, clampPx, nearestStep, pinchPx, stepBy, stepLabel, wheelFactor, zoomKeyOf } from "./textZoom";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({ key: k, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("pinch size", () => {
  it("scales the starting size by how far the fingers have spread", () => {
    expect(pinchPx(16, 100, 100)).toBe(16);
    expect(pinchPx(16, 100, 125)).toBe(20);
    expect(pinchPx(16, 100, 75)).toBe(12);
  });

  it("stops at Teeny and Huge however far the fingers go", () => {
    expect(pinchPx(16, 100, 1)).toBe(12);
    expect(pinchPx(16, 100, 1000)).toBe(26);
    expect(clampPx(5)).toBe(12);
    expect(clampPx(99)).toBe(26);
  });

  it("holds the starting size for a degenerate pinch", () => {
    expect(pinchPx(16, 0, 50)).toBe(16);
    expect(pinchPx(16, 100, Number.NaN)).toBe(16);
  });
});

describe("snapping to a step", () => {
  it("picks the nearest step", () => {
    expect(nearestStep(12)).toBe("teeny");
    expect(nearestStep(13.4)).toBe("small");
    expect(nearestStep(15)).toBe("normal");
    expect(nearestStep(17.4)).toBe("normal");
    expect(nearestStep(17.6)).toBe("large");
    expect(nearestStep(20.4)).toBe("large");
    expect(nearestStep(20.6)).toBe("extra-large");
    expect(nearestStep(25)).toBe("huge");
  });

  it("goes up on a tie", () => {
    expect(nearestStep(13)).toBe("small");
    expect(nearestStep(15)).toBe("normal");
  });

  it("clamps outside the range", () => {
    expect(nearestStep(2)).toBe("teeny");
    expect(nearestStep(80)).toBe("huge");
  });
});

describe("stepping", () => {
  it("moves one step and stops at the ends", () => {
    expect(stepBy("normal", 1)).toBe("large");
    expect(stepBy("normal", -1)).toBe("small");
    expect(stepBy("huge", 1)).toBe("huge");
    expect(stepBy("teeny", -1)).toBe("teeny");
  });

  it("labels a step", () => {
    expect(stepLabel("extra-large")).toBe("Extra large");
  });
});

describe("zoom keys", () => {
  it("maps Ctrl+Plus, Ctrl+Equals, Ctrl+Minus and Ctrl+0", () => {
    expect(zoomKeyOf(key("+", { shiftKey: true }))).toBe("in");
    expect(zoomKeyOf(key("="))).toBe("in");
    expect(zoomKeyOf(key("-"))).toBe("out");
    expect(zoomKeyOf(key("0"))).toBe("reset");
  });

  it("accepts Cmd in place of Ctrl", () => {
    expect(zoomKeyOf(key("-", { ctrlKey: false, metaKey: true }))).toBe("out");
  });

  it("ignores plain keys, both modifiers, Alt and other keys", () => {
    expect(zoomKeyOf(key("-", { ctrlKey: false }))).toBeNull();
    expect(zoomKeyOf(key("-", { metaKey: true }))).toBeNull();
    expect(zoomKeyOf(key("-", { altKey: true }))).toBeNull();
    expect(zoomKeyOf(key("a"))).toBeNull();
    expect(zoomKeyOf(key("-", { shiftKey: true }))).toBeNull();
  });

  it("steps through the sizes and resets to Normal", () => {
    expect(applyZoomKey("normal", "in")).toBe("large");
    expect(applyZoomKey("normal", "out")).toBe("small");
    expect(applyZoomKey("huge", "in")).toBe("huge");
    expect(applyZoomKey("teeny", "reset")).toBe("normal");
  });
});

describe("wheel zoom", () => {
  it("grows on a pinch-out (negative deltaY) and shrinks on a pinch-in", () => {
    expect(wheelFactor(-5)).toBeGreaterThan(1);
    expect(wheelFactor(5)).toBeLessThan(1);
    expect(wheelFactor(0)).toBe(1);
  });

  it("caps a mouse-wheel notch so it moves about one step", () => {
    expect(wheelFactor(-100)).toBe(wheelFactor(-20));
    expect(wheelFactor(100)).toBe(wheelFactor(20));
    expect(16 * wheelFactor(-100)).toBeGreaterThan(18);
    expect(16 * wheelFactor(-100)).toBeLessThan(20);
  });

  it("counts line-mode deltas", () => {
    expect(wheelFactor(1, 1)).toBeLessThan(1);
  });
});
