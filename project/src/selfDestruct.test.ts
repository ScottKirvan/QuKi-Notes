import { describe, expect, it } from "vitest";

import {
  cancelSelfDestructPatch,
  countdownText,
  DURATION_PRESETS,
  expiresAtFor,
  expiresAtMs,
  formatCountdown,
  parseCustomDuration,
  setSelfDestructPatch,
} from "./selfDestruct";

const NOW = new Date("2026-12-10T12:00:00.000Z");

describe("durations", () => {
  it("turns each preset into an exact time", () => {
    const at = (id: string): string => expiresAtFor(DURATION_PRESETS.find((p) => p.id === id)!.duration, NOW);
    expect(at("1h")).toBe("2026-12-10T13:00:00.000Z");
    expect(at("1d")).toBe("2026-12-11T12:00:00.000Z");
    expect(at("1w")).toBe("2026-12-17T12:00:00.000Z");
  });

  it("turns a custom number of hours or days into an exact time", () => {
    expect(expiresAtFor(parseCustomDuration("36", "hours")!, NOW)).toBe("2026-12-12T00:00:00.000Z");
    expect(expiresAtFor(parseCustomDuration(" 3 ", "days")!, NOW)).toBe("2026-12-13T12:00:00.000Z");
  });

  it.each(["", "0", "-2", "1.5", "abc", "1e3", "99999999999999999999"])("rejects %j as a custom amount", (text) => {
    expect(parseCustomDuration(text, "hours")).toBeNull();
  });

  it("rejects more than ten years", () => {
    expect(parseCustomDuration("3650", "days")).not.toBeNull();
    expect(parseCustomDuration("3651", "days")).toBeNull();
    expect(parseCustomDuration("87601", "hours")).toBeNull();
  });

  it("builds a patch that sets, and one that cancels, only expiresAt", () => {
    expect(setSelfDestructPatch({ amount: 1, unit: "hours" }, NOW)).toEqual({ expiresAt: "2026-12-10T13:00:00.000Z" });
    expect(cancelSelfDestructPatch()).toEqual({ expiresAt: null });
  });

  it("reads expiresAt as a time, or null when absent or bad", () => {
    expect(expiresAtMs({ expiresAt: "2026-12-10T13:00:00.000Z" })).toBe(Date.parse("2026-12-10T13:00:00.000Z"));
    expect(expiresAtMs({})).toBeNull();
    expect(expiresAtMs({ expiresAt: "soon" })).toBeNull();
  });
});

describe("formatCountdown", () => {
  it.each([
    [0, "0s"],
    [-5000, "0s"],
    [42_000, "42s"],
    [42_001, "43s"],
    [60_000, "1m 00s"],
    [12 * 60_000 + 5000, "12m 05s"],
    [3_600_000, "1h 0m"],
    [5 * 3_600_000 + 12 * 60_000 + 59_000, "5h 12m"],
    [86_400_000, "1d 0h"],
    [3 * 86_400_000 + 4 * 3_600_000, "3d 4h"],
    [7 * 86_400_000, "7d 0h"],
  ])("%d ms reads %s", (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});

describe("countdownText", () => {
  it("counts down while pending", () => {
    expect(countdownText(1_000_000 + 90_000, 1_000_000, false)).toBe("Self-destructs in 1m 30s");
  });

  it("says it is due once passed, and that a locked QuKi waits for the unlock", () => {
    expect(countdownText(1000, 2000, false)).toBe("Self-destructing");
    expect(countdownText(1000, 2000, true)).toContain("unlock");
  });
});
