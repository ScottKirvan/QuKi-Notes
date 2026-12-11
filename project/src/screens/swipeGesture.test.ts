import { describe, expect, it } from "vitest";

import { DEFAULT_SWIPE_CONFIG, classifyAxis, clampDragX, clampTrayOffset, hasExceededTapThreshold, shouldCommitSwipe, shouldSettleTrayOpen } from "./swipeGesture.js";

describe("classifyAxis", () => {
  it("reads a mostly-leftward drag as horizontal", () => {
    expect(classifyAxis(-40, 5)).toBe("horizontal");
  });

  it("reads a mostly-rightward drag as horizontal too (axis, not direction)", () => {
    expect(classifyAxis(40, 5)).toBe("horizontal");
  });

  it("reads a mostly-vertical drag as vertical", () => {
    expect(classifyAxis(5, 40)).toBe("vertical");
  });

  it("favours vertical on an exact tie, so ambiguous diagonal drags scroll rather than swipe", () => {
    expect(classifyAxis(20, 20)).toBe("vertical");
  });
});

describe("hasExceededTapThreshold", () => {
  it("is false for jitter well under the threshold", () => {
    expect(hasExceededTapThreshold(2, -3, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("is false exactly at the boundary minus one", () => {
    expect(hasExceededTapThreshold(9, 0, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("is true once horizontal movement reaches the threshold", () => {
    expect(hasExceededTapThreshold(10, 0, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });

  it("is true once vertical movement reaches the threshold, even with no horizontal movement", () => {
    expect(hasExceededTapThreshold(0, 10, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });
});

describe("clampDragX", () => {
  it("passes a leftward (negative) delta through unchanged", () => {
    expect(clampDragX(-55)).toBe(-55);
  });

  it("clamps a rightward (positive) delta to 0", () => {
    expect(clampDragX(30)).toBe(0);
  });

  it("leaves 0 as 0", () => {
    expect(clampDragX(0)).toBe(0);
  });
});

describe("shouldCommitSwipe", () => {
  it("commits once dragged distance crosses the commit ratio, even released slowly", () => {
    // 45% of a 200px row, over 2 full seconds - far too slow to read as a flick.
    expect(shouldCommitSwipe(-90, 200, 2000, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });

  it("does not commit a short, slow drag", () => {
    // 10% of a 200px row, released slowly.
    expect(shouldCommitSwipe(-20, 200, 1000, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("commits a fast flick even short of the distance ratio", () => {
    // Only 15% of a 200px row, but released in 30ms (~1px/ms velocity).
    expect(shouldCommitSwipe(-30, 200, 30, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });

  it("treats a zero-width row as never committing rather than dividing by zero", () => {
    expect(shouldCommitSwipe(-50, 0, 100, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("floors elapsed time at 1ms so an instantaneous release can't produce infinite velocity", () => {
    expect(() => shouldCommitSwipe(-5, 200, 0, DEFAULT_SWIPE_CONFIG)).not.toThrow();
  });

  it("does not commit an accidental quick flick of only a few pixels, even though its average velocity clears the flick threshold", () => {
    // A 12px nudge on a realistic ~360px-wide row, released in 15ms: pure
    // distance/elapsedMs velocity is ~0.8px/ms - comfortably over
    // commitVelocityPxPerMs - despite covering only ~3% of the row. This is
    // the accidental-touch case fix/android-input-edge-cases addresses: a
    // real deliberate flick still needs to cover a meaningful fraction of
    // the row, not just clear a velocity number computed from almost no
    // distance at all.
    expect(shouldCommitSwipe(-12, 360, 15, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("still commits a genuine fast flick that covers a meaningful fraction of the row, short of the full distance ratio", () => {
    // 20% of a 300px row in 40ms (1.5px/ms) - well short of the 40%
    // distance-ratio commit, but a real flick that travelled somewhere,
    // not just a few pixels of jitter.
    expect(shouldCommitSwipe(-60, 300, 40, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });
});

describe("clampTrayOffset", () => {
  it("follows a leftward drag from rest", () => {
    expect(clampTrayOffset(0, -30, 112)).toBe(-30);
  });

  it("stops at the tray's width", () => {
    expect(clampTrayOffset(0, -300, 112)).toBe(-112);
  });

  it("never goes right of rest", () => {
    expect(clampTrayOffset(0, 40, 112)).toBe(0);
    expect(clampTrayOffset(-112, 500, 112)).toBe(0);
  });

  it("drags an open tray back from its open offset", () => {
    expect(clampTrayOffset(-112, 40, 112)).toBe(-72);
  });
});

describe("shouldSettleTrayOpen", () => {
  it("opens when let go past half the tray, however slowly", () => {
    expect(shouldSettleTrayOpen(-60, -60, 112, 3000, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });

  it("closes when let go short of half the tray, however slowly", () => {
    expect(shouldSettleTrayOpen(-40, -40, 112, 3000, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("opens on a leftward flick that stops short of half", () => {
    expect(shouldSettleTrayOpen(-30, -30, 112, 40, DEFAULT_SWIPE_CONFIG)).toBe(true);
  });

  it("closes on a rightward flick from an open tray", () => {
    expect(shouldSettleTrayOpen(-90, 40, 112, 50, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("does not let a negligible, fast brush decide it", () => {
    expect(shouldSettleTrayOpen(-12, -12, 112, 1, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });

  it("stays closed with no tray to open", () => {
    expect(shouldSettleTrayOpen(0, -50, 0, 100, DEFAULT_SWIPE_CONFIG)).toBe(false);
  });
});
