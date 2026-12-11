import { describe, expect, it } from "vitest";

import { createActionRegistry } from "./actionRegistry";

describe("createActionRegistry", () => {
  it("lists actions by order, not by registration order", () => {
    const registry = createActionRegistry<{ id: string; order: number }>();
    registry.register({ id: "delete", order: 1000 });
    registry.register({ id: "pin", order: 200 });
    registry.register({ id: "more", order: 900 });
    expect(registry.list().map((a) => a.id)).toEqual(["pin", "more", "delete"]);
  });

  it("keeps registration order between equal orders", () => {
    const registry = createActionRegistry<{ id: string; order: number }>();
    registry.register({ id: "b", order: 1 });
    registry.register({ id: "a", order: 1 });
    expect(registry.list().map((a) => a.id)).toEqual(["b", "a"]);
  });

  it("refuses a second action with the same id", () => {
    const registry = createActionRegistry<{ id: string; order: number }>();
    registry.register({ id: "pin", order: 1 });
    expect(() => registry.register({ id: "pin", order: 2 })).toThrow(/already registered/);
  });

  it("removes an action through the function register returns", () => {
    const registry = createActionRegistry<{ id: string; order: number }>();
    const remove = registry.register({ id: "pin", order: 1 });
    remove();
    expect(registry.list()).toEqual([]);
  });
});
