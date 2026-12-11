export interface OrderedAction {
  id: string;
  /** Lower comes first. Gaps are left between the planned actions so a later one slots in without renumbering. */
  order: number;
}

export interface ActionRegistry<T extends OrderedAction> {
  /** Adds an action; returns the function that removes it. Throws on a duplicate id. */
  register: (action: T) => () => void;
  /** The registered actions, in `order` (ties in registration order). */
  list: () => T[];
}

export function createActionRegistry<T extends OrderedAction>(): ActionRegistry<T> {
  const actions: T[] = [];
  return {
    register(action) {
      if (actions.some((existing) => existing.id === action.id)) {
        throw new Error(`action "${action.id}" is already registered`);
      }
      actions.push(action);
      return () => {
        const index = actions.indexOf(action);
        if (index !== -1) actions.splice(index, 1);
      };
    },
    list() {
      return actions
        .map((action, position) => ({ action, position }))
        .sort((a, b) => a.action.order - b.action.order || a.position - b.position)
        .map(({ action }) => action);
    },
  };
}
