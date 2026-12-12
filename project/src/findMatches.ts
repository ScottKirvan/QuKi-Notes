export interface FindMatch {
  from: number;
  to: number;
}

const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;

/**
 * Every plain-text occurrence of `query` in `text`, left to right and not
 * overlapping (searching "aa" in "aaa" finds one). Case-insensitive matching
 * uses the regex engine's Unicode case folding, which keeps offsets into
 * `text` exact where lower-casing the text would not. A match never spans a
 * line break, and an empty query matches nothing.
 */
export function findMatches(text: string, query: string, caseSensitive: boolean): FindMatch[] {
  if (query === "" || /[\r\n]/.test(query)) return [];
  const pattern = new RegExp(query.replace(REGEX_SPECIALS, (special) => `\\${special}`), caseSensitive ? "gu" : "giu");
  const matches: FindMatch[] = [];
  for (const m of text.matchAll(pattern)) {
    matches.push({ from: m.index, to: m.index + m[0].length });
  }
  return matches;
}

/** The first match starting at or after `position`, wrapping to the first match; -1 when there are none. */
export function matchAtOrAfter(matches: readonly FindMatch[], position: number): number {
  if (matches.length === 0) return -1;
  const index = matches.findIndex((match) => match.from >= position);
  return index === -1 ? 0 : index;
}

/** The index one step on from `index`, wrapping past either end; -1 when there are no matches. */
export function stepMatch(index: number, count: number, direction: 1 | -1): number {
  if (count === 0) return -1;
  if (index < 0) return direction === 1 ? 0 : count - 1;
  return (index + direction + count) % count;
}

/** "3 of 12", or "No matches"; blank before anything is typed. */
export function matchCountLabel(query: string, index: number, count: number): string {
  if (query === "") return "";
  if (count === 0) return "No matches";
  return `${index + 1} of ${count}`;
}
