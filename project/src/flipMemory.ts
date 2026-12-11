/**
 * Where an offset in `before` lands in `after`, for a QuKi whose text changed
 * while its page was away (edited from the list, the CLI, or another device).
 * The text both versions share at the start and the end stays put; an offset
 * after the changed stretch moves by the change in length, one inside it goes
 * to the end of what replaced it.
 */
export function mapOffsetAcrossEdit(before: string, after: string, offset: number): number {
  if (before === after) return Math.min(offset, after.length);
  let prefix = 0;
  const shorter = Math.min(before.length, after.length);
  while (prefix < shorter && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  let suffix = 0;
  while (suffix < shorter - prefix && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) suffix++;
  if (offset <= prefix) return Math.min(offset, after.length);
  if (offset >= before.length - suffix) return Math.max(0, Math.min(after.length, offset + (after.length - before.length)));
  return after.length - suffix;
}
