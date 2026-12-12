export interface TagMatch {
  /** Offset of the `#` in the text. */
  start: number;
  /** Offset just past the tag's last character. */
  end: number;
  /** The tag as written, `#` included. */
  tag: string;
}

const TAG_AT = /#([\p{L}\p{M}\p{N}_-]+)/gu;
const HAS_LETTER_OR_UNDERSCORE = /[\p{L}\p{M}_]/u;
const HAS_LETTER_DIGIT_OR_UNDERSCORE = /[\p{L}\p{M}\p{N}_]/u;
// What may sit right before the `#`: nothing, whitespace, or an opening or
// separating mark. Anything else (a word character, `/` or `=` in a URL, `&`,
// another `#`, a backslash escape) means the `#` belongs to something that is
// not a tag.
const MAY_PRECEDE = /^[\s([{"'“‘«*~|,;:!?—–]$/u;

/**
 * The `#tag`s in a run of plain text, by shape alone: `#`, then letters,
 * digits, `_` or `-`, with at least one letter or underscore, not preceded by
 * a word character, trailing `-` and `_` left off. With `numbers`, a run of
 * only digits (`#2026`) is a tag too. Whether the run is code, a link or a
 * heading marker is the caller's to decide.
 */
export function findTags(text: string, options: { numbers?: boolean } = {}): TagMatch[] {
  const needs = options.numbers === true ? HAS_LETTER_DIGIT_OR_UNDERSCORE : HAS_LETTER_OR_UNDERSCORE;
  const tags: TagMatch[] = [];
  for (const m of text.matchAll(TAG_AT)) {
    const start = m.index;
    if (start > 0 && !MAY_PRECEDE.test(String.fromCodePoint(text.codePointAt(textBefore(text, start))!))) continue;
    const body = m[1].replace(/[-_]+$/, '');
    if (body === '' || !needs.test(body)) continue;
    const end = start + 1 + body.length;
    tags.push({ start, end, tag: text.slice(start, end) });
  }
  return tags;
}

function textBefore(text: string, index: number): number {
  const low = text.charCodeAt(index - 1);
  return low >= 0xdc00 && low <= 0xdfff && index >= 2 ? index - 2 : index - 1;
}
