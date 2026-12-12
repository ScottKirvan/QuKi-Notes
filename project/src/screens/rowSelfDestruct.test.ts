import { describe, expect, it } from "vitest";

import { rowSelfDestructView } from "./rowSelfDestruct";

const NOW = Date.parse("2026-12-11T10:00:00.000Z");

describe("rowSelfDestructView", () => {
  it("uses the strip's compact text and the full sentence", () => {
    expect(rowSelfDestructView(NOW + 59 * 60_000 + 57_000, NOW)).toEqual({ text: "59m 57s", label: "Self-destructs in 59m 57s" });
    expect(rowSelfDestructView(NOW + 125 * 60_000, NOW).text).toBe("2h 5m");
    expect(rowSelfDestructView(NOW + 27 * 3_600_000, NOW).text).toBe("1d 3h");
  });

  it("reads now once the time has passed", () => {
    expect(rowSelfDestructView(NOW - 1, NOW).text).toBe("now");
  });
});
