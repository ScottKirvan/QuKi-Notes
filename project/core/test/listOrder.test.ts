import { describe, expect, it } from "vitest";
import type { MarksPatch, QuKiMarks } from "../src/marks.js";
import { isPinned, orderItems, planMove, togglePinPatch, type OrderItem } from "../src/listOrder.js";

const T = (minutes: number): string => new Date(Date.UTC(2026, 0, 1, 10, minutes)).toISOString();
const item = (id: string, minutes: number, marks: QuKiMarks = {}): OrderItem => ({ id, modifiedAt: T(minutes), marks });
const ids = (items: readonly OrderItem[]): string => items.map((i) => i.id).join(",");
const NOW = Date.UTC(2026, 5, 1);

/** Applies a plan the way the store would, then returns the list as it would show. */
function apply(items: OrderItem[], plan: Map<string, MarksPatch>, mode: "newest" | "manual"): OrderItem[] {
  const next = items.map((i) => {
    const patch = plan.get(i.id);
    if (!patch) return i;
    const marks: Record<string, unknown> = { ...i.marks };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete marks[k];
      else marks[k] = v;
    }
    return { ...i, marks: marks as QuKiMarks };
  });
  return orderItems(next, mode);
}

describe("pin patches", () => {
  it("pins with the time and unpins by clearing it", () => {
    expect(togglePinPatch({}, new Date(NOW))).toEqual({ pinnedAt: new Date(NOW).toISOString() });
    expect(togglePinPatch({ pinnedAt: T(1) }, new Date(NOW))).toEqual({ pinnedAt: null });
    expect(isPinned({ pinnedAt: T(1) })).toBe(true);
    expect(isPinned({})).toBe(false);
  });
});

describe("orderItems", () => {
  it("Newest first sorts by modification time, newest on top", () => {
    expect(ids(orderItems([item("a", 1), item("b", 3), item("c", 2)], "newest"))).toBe("b,c,a");
  });

  it("puts pinned QuKis first, the most recently pinned first, in both orders", () => {
    const list = [item("a", 5), item("b", 1, { pinnedAt: T(10) }), item("c", 2, { pinnedAt: T(20) }), item("d", 4)];
    expect(ids(orderItems(list, "newest"))).toBe("c,b,a,d");
    expect(ids(orderItems(list, "manual"))).toBe("c,b,a,d");
  });

  it("uses a valid sortAt in place of the modification time", () => {
    const list = [item("a", 1, { sortAt: T(9), sortAtFor: T(1) }), item("b", 5), item("c", 3)];
    expect(ids(orderItems(list, "newest"))).toBe("a,b,c");
  });

  it("goes back to the modification time once the file changed after the drag", () => {
    const list = [item("a", 7, { sortAt: T(9), sortAtFor: T(1) }), item("b", 5), item("c", 8)];
    expect(ids(orderItems(list, "newest"))).toBe("c,a,b");
  });

  it("breaks ties by modification time, then id", () => {
    const list = [item("b", 1, { sortAt: T(5), sortAtFor: T(1) }), item("a", 5), item("c", 5)];
    expect(ids(orderItems(list, "newest"))).toBe("a,c,b");
    expect(ids(orderItems([item("b", 1), item("a", 1)], "newest"))).toBe("a,b");
  });

  it("Manual sorts by order, ignoring modification time and sortAt", () => {
    const list = [item("a", 9, { order: 2 }), item("b", 1, { order: 0 }), item("c", 5, { order: 1, sortAt: T(30), sortAtFor: T(5) })];
    expect(ids(orderItems(list, "manual"))).toBe("b,c,a");
  });

  it("Manual puts QuKis with no order on top, newest first, above the ordered ones", () => {
    const list = [item("a", 9, { order: 0 }), item("n1", 3), item("b", 1, { order: 1 }), item("n2", 6)];
    expect(ids(orderItems(list, "manual"))).toBe("n2,n1,a,b");
  });

  it("Manual treats a non-numeric order as no place", () => {
    const bad = item("x", 2, { order: Number.NaN });
    expect(ids(orderItems([item("a", 1, { order: 0 }), bad], "manual"))).toBe("x,a");
  });

  it("Manual ties on order fall back to modification time", () => {
    expect(ids(orderItems([item("a", 1, { order: 1 }), item("b", 2, { order: 1 })], "manual"))).toBe("b,a");
  });

  it("does not change the list it is given", () => {
    const list = [item("a", 1), item("b", 2)];
    orderItems(list, "newest");
    expect(ids(list)).toBe("a,b");
  });
});

describe("planMove in Newest first", () => {
  const list = [item("a", 50), item("b", 40), item("c", 30), item("d", 20)];

  it("sets sortAt midway between the new neighbours, with sortAtFor the file's modification time", () => {
    const plan = planMove(list, "d", 1, "newest", NOW);
    expect([...plan.keys()]).toEqual(["d"]);
    const patch = plan.get("d") as { sortAt: string; sortAtFor: string };
    expect(patch.sortAtFor).toBe(list[3]!.modifiedAt);
    expect(Date.parse(patch.sortAt)).toBe((Date.parse(T(50)) + Date.parse(T(40))) / 2);
    expect(ids(apply(list, plan, "newest"))).toBe("a,d,b,c");
  });

  it("puts a QuKi on top at least as new as now", () => {
    const plan = planMove(list, "c", 0, "newest", NOW);
    expect(Date.parse((plan.get("c") as { sortAt: string }).sortAt)).toBe(NOW);
    expect(ids(apply(list, plan, "newest"))).toBe("c,a,b,d");
  });

  it("puts a QuKi on top even when the top one is dated in the future", () => {
    const future = [item("a", 0, { sortAt: new Date(NOW + 5000).toISOString(), sortAtFor: T(0) }), item("b", 1)];
    expect(ids(apply(future, planMove(orderItems(future, "newest"), "b", 0, "newest", NOW), "newest"))).toBe("b,a");
  });

  it("puts a QuKi at the bottom below the last one", () => {
    expect(ids(apply(list, planMove(list, "a", 3, "newest", NOW), "newest"))).toBe("b,c,d,a");
  });

  it("changes nothing when dropped where it already is", () => {
    expect(planMove(list, "b", 1, "newest", NOW).size).toBe(0);
  });

  it("changes nothing for an unknown id", () => {
    expect(planMove(list, "zzz", 1, "newest", NOW).size).toBe(0);
  });

  it("renumbers the group when the neighbours leave no room", () => {
    const tied = [item("a", 10), item("b", 10), item("c", 10), item("d", 5)];
    const ordered = orderItems(tied, "newest");
    const plan = planMove(ordered, "d", 1, "newest", NOW);
    expect(plan.size).toBeGreaterThan(1);
    expect(ids(apply(tied, plan, "newest"))).toBe(`${ordered[0]!.id},d,${ordered[1]!.id},${ordered[2]!.id}`);
  });

  it("every item it writes keeps sortAtFor equal to its own modification time", () => {
    const tied = [item("a", 10), item("b", 10), item("c", 10), item("d", 5)];
    const plan = planMove(orderItems(tied, "newest"), "d", 1, "newest", NOW);
    for (const [id, patch] of plan) expect((patch as { sortAtFor: string }).sortAtFor).toBe(tied.find((i) => i.id === id)!.modifiedAt);
  });

  it("a QuKi edited after the drag goes back to its modification time place", () => {
    const moved = apply(list, planMove(list, "d", 1, "newest", NOW), "newest");
    const edited = moved.map((i) => (i.id === "d" ? { ...i, modifiedAt: T(90) } : i));
    expect(ids(orderItems(edited, "newest"))).toBe("d,a,b,c");
  });
});

describe("planMove with pins", () => {
  const list = orderItems(
    [item("p1", 1, { pinnedAt: T(20) }), item("p2", 2, { pinnedAt: T(10) }), item("a", 50), item("b", 40), item("c", 30)],
    "newest",
  );

  it("clamps an unpinned QuKi dropped among the pinned to the top of the rest", () => {
    expect(ids(apply(list, planMove(list, "c", 0, "newest", NOW), "newest"))).toBe("p1,p2,c,a,b");
  });

  it("clamps a pinned QuKi dropped among the rest to the bottom of the pinned", () => {
    expect(ids(apply(list, planMove(list, "p1", 4, "newest", NOW), "newest"))).toBe("p2,p1,a,b,c");
  });

  it("moves a pinned QuKi within the pinned by its pin time, leaving other marks alone", () => {
    const plan = planMove(list, "p2", 0, "newest", NOW);
    expect(Object.keys(plan.get("p2")!)).toEqual(["pinnedAt"]);
    expect(ids(apply(list, plan, "newest"))).toBe("p2,p1,a,b,c");
  });

  it("in Manual a drag among the rest also stays below the pinned", () => {
    const manual = orderItems(list, "manual");
    expect(ids(apply(manual, planMove(manual, "c", 1, "manual", NOW), "manual")).startsWith("p1,p2,c")).toBe(true);
  });
});

describe("planMove in Manual", () => {
  it("sets one order midway between placed neighbours", () => {
    const list = orderItems([item("a", 1, { order: 0 }), item("b", 2, { order: 1024 }), item("c", 3, { order: 2048 })], "manual");
    const plan = planMove(list, "c", 1, "manual", NOW);
    expect(plan).toEqual(new Map([["c", { order: 512 }]]));
    expect(ids(apply(list, plan, "manual"))).toBe("a,c,b");
  });

  it("goes above the first and below the last placed QuKi by a step", () => {
    const list = orderItems([item("a", 1, { order: 0 }), item("b", 2, { order: 1024 }), item("c", 3, { order: 2048 })], "manual");
    expect(planMove(list, "c", 0, "manual", NOW)).toEqual(new Map([["c", { order: -1024 }]]));
    expect(planMove(list, "a", 2, "manual", NOW)).toEqual(new Map([["a", { order: 3072 }]]));
  });

  it("renumbers when two neighbours leave no room between them", () => {
    const list = orderItems([item("a", 1, { order: 1 }), item("b", 2, { order: 1 }), item("c", 3, { order: 5 })], "manual");
    const plan = planMove(list, "c", 1, "manual", NOW);
    expect(plan.size).toBeGreaterThan(1);
    expect(ids(apply(list, plan, "manual"))).toBe(`${list[0]!.id},c,${list[1]!.id}`);
  });

  it("first drag with nothing placed numbers every QuKi", () => {
    const list = orderItems([item("a", 3), item("b", 2), item("c", 1)], "manual");
    const plan = planMove(list, "c", 0, "manual", NOW);
    expect(plan).toEqual(
      new Map([
        ["c", { order: 0 }],
        ["a", { order: 1024 }],
        ["b", { order: 2048 }],
      ]),
    );
    expect(ids(apply(list, plan, "manual"))).toBe("c,a,b");
  });

  it("dropping a QuKi among unplaced ones numbers them all so it stays there", () => {
    const list = orderItems([item("n1", 9), item("n2", 8), item("n3", 7), item("a", 1, { order: 0 })], "manual");
    const plan = planMove(list, "a", 1, "manual", NOW);
    expect(ids(apply(list, plan, "manual"))).toBe("n1,a,n2,n3");
  });

  it("dropping an unplaced QuKi below every unplaced one sets a single order above the placed ones", () => {
    const list = orderItems([item("n1", 9), item("n2", 8), item("a", 1, { order: 0 })], "manual");
    const plan = planMove(list, "n1", 1, "manual", NOW);
    expect(ids(apply(list, plan, "manual"))).toBe("n2,n1,a");
  });

  it("keeps the position a QuKi was dragged to after it is edited", () => {
    const list = orderItems([item("a", 1, { order: 0 }), item("b", 2, { order: 1024 }), item("c", 3, { order: 2048 })], "manual");
    const moved = apply(list, planMove(list, "c", 0, "manual", NOW), "manual");
    const edited = moved.map((i) => (i.id === "c" ? { ...i, modifiedAt: T(99) } : i));
    expect(ids(orderItems(edited, "manual"))).toBe("c,a,b");
  });

  it("never writes a mark other than order", () => {
    const list = orderItems([item("a", 3), item("b", 2)], "manual");
    for (const patch of planMove(list, "b", 0, "manual", NOW).values()) expect(Object.keys(patch)).toEqual(["order"]);
  });
});
