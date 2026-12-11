import { describe, expect, it } from "vitest";

import { detailRows, formatPropertyTime } from "./propertiesDetails";

describe("formatPropertyTime", () => {
  it("shows a stored time as a readable date and time", () => {
    const text = formatPropertyTime("2026-03-04T15:30:00.000Z");
    expect(text).toMatch(/2026/);
    expect(text).not.toBe("Unknown");
  });

  it("says Unknown for something that is not a date", () => {
    expect(formatPropertyTime("not a date")).toBe("Unknown");
    expect(formatPropertyTime("")).toBe("Unknown");
  });
});

describe("detailRows", () => {
  it("lists created, then last changed, keeping the stored times", () => {
    const rows = detailRows({ createdAt: "2026-01-01T00:00:00.000Z", modifiedAt: "2026-02-02T00:00:00.000Z" });
    expect(rows.map((r) => r.label)).toEqual(["Created", "Last changed"]);
    expect(rows.map((r) => r.iso)).toEqual(["2026-01-01T00:00:00.000Z", "2026-02-02T00:00:00.000Z"]);
  });
});
