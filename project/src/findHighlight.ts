import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import type { FindMatch } from "./findMatches";

export interface FindState {
  matches: readonly FindMatch[];
  /** Index into `matches` of the current one; -1 when there is none. */
  current: number;
  decorations: DecorationSet;
}

export const setFind = StateEffect.define<{ matches: readonly FindMatch[]; current: number }>();

const matchMark = Decoration.mark({ class: "cm-quki-find-match" });
const currentMark = Decoration.mark({ class: "cm-quki-find-current" });

function buildFind(matches: readonly FindMatch[], current: number): FindState {
  const ranges = matches.map((match, index) => (index === current ? currentMark : matchMark).range(match.from, match.to));
  return { matches, current, decorations: Decoration.set(ranges) };
}

const noFind = buildFind([], -1);

/**
 * The find bar's matches, drawn as marks over the text (never as a line
 * background, which would hide the selection layer beneath it). Pure view
 * state: it changes no text and no selection.
 */
export const findField = StateField.define<FindState>({
  create: () => noFind,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFind)) return buildFind(effect.value.matches, effect.value.current);
    }
    if (!tr.docChanged || value.matches.length === 0) return value;
    const mapped: FindMatch[] = [];
    let current = -1;
    value.matches.forEach((match, index) => {
      const from = tr.changes.mapPos(match.from, 1);
      const to = tr.changes.mapPos(match.to, -1);
      if (from >= to) return;
      if (index === value.current) current = mapped.length;
      mapped.push({ from, to });
    });
    return buildFind(mapped, current);
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/** Where the current match starts while the find bar is showing one: the rendered source is revealed around it. */
export function findRevealAnchor(state: EditorState): number | null {
  const find = state.field(findField, false);
  if (find === undefined || find.current < 0) return null;
  return find.matches[find.current]?.from ?? null;
}
