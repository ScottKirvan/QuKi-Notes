import { describe, expect, it } from "vitest";

import { rowMarkIds } from "./rowMarks";

describe("rowMarkIds", () => {
  it("shows no icon for a QuKi with no marks", () => {
    expect(rowMarkIds({})).toEqual([]);
  });

  it("shows the lock icon for a locked QuKi", () => {
    expect(rowMarkIds({ lockedAt: "2026-12-10T00:00:00.000Z" })).toEqual(["lock"]);
  });

  it("shows the dog-ear icon for a dog-eared QuKi, before the lock icon", () => {
    expect(rowMarkIds({ dogEaredAt: "2026-12-10T00:00:00.000Z" })).toEqual(["dog-ear"]);
    expect(rowMarkIds({ lockedAt: "2026-12-10T00:00:00.000Z", dogEaredAt: "2026-12-10T00:00:00.000Z" })).toEqual(["dog-ear", "lock"]);
  });

  it("shows the pin icon for a pinned QuKi, between the dog-ear and the lock", () => {
    expect(rowMarkIds({ pinnedAt: "2026-12-10T00:00:00.000Z" })).toEqual(["pin"]);
    expect(
      rowMarkIds({ lockedAt: "2026-12-10T00:00:00.000Z", pinnedAt: "2026-12-10T00:00:00.000Z", dogEaredAt: "2026-12-10T00:00:00.000Z" }),
    ).toEqual(["dog-ear", "pin", "lock"]);
  });

  it("shows the self-destruct icon for a pending self-destruct, between the pin and the lock", () => {
    expect(rowMarkIds({ expiresAt: "2026-12-11T00:00:00.000Z" })).toEqual(["self-destruct"]);
    expect(
      rowMarkIds({ lockedAt: "2026-12-10T00:00:00.000Z", pinnedAt: "2026-12-10T00:00:00.000Z", expiresAt: "2026-12-11T00:00:00.000Z" }),
    ).toEqual(["pin", "self-destruct", "lock"]);
  });

  it("ignores marks that have no icon yet", () => {
    expect(rowMarkIds({ caret: 4, lockAllowsChecks: true })).toEqual([]);
  });
});
