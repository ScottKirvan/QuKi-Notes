import { recordFailure } from "./failureLog";

const PREVIEW_MAX_LENGTH = 80;
const EMPTY_PREVIEW = "(empty)";
export const UNREADABLE_PREVIEW = "Could not read this QuKi";

/**
 * A heading marker only strips when it is a real heading per
 * BEHAVIOR_SPEC.md §12's block-detection rule ("# " followed by a space) -
 * "#notaheading" is plain text and is left alone, matching how the reveal
 * engine itself decides what counts as a heading.
 */
const HEADING_MARKER = /^#{1,6}(?=\s)\s*/;

function truncate(text: string): string {
  if (text.length <= PREVIEW_MAX_LENGTH) return text;
  return `${text.slice(0, PREVIEW_MAX_LENGTH)}…`;
}

/**
 * BEHAVIOR_SPEC.md §5: "the first non-blank line, with any leading heading
 * markers stripped, truncated to 80 characters with an ellipsis. Empty or
 * unreadable QuKis show (empty)." That wording is superseded: a QuKi whose
 * read failed shows UNREADABLE_PREVIEW (see readRowPreview); null/undefined
 * here is only an absent body.
 */
export function extractPreview(body: string | null | undefined): string {
  return previewText(body) ?? EMPTY_PREVIEW;
}

/** The same text as `extractPreview`, or null where that shows (empty). */
export function previewText(body: string | null | undefined): string | null {
  if (!body) return null;

  for (const rawLine of body.split(/\r\n|\r|\n/)) {
    if (rawLine.trim() === "") continue;

    // Trim only the leading edge before matching the heading marker - a
    // trailing-whitespace-only marker line (e.g. "###   ") must still match
    // the marker's own trailing \s*, which a full trim() would have already
    // eaten.
    const leftTrimmed = rawLine.replace(/^\s+/, "");
    const text = leftTrimmed.replace(HEADING_MARKER, "").trim();
    if (text === "") return null;
    return truncate(text);
  }

  return null;
}

export interface RowPreview {
  text: string;
  unreadable: boolean;
}

/**
 * The preview for one row. A failed read is its own state, not `(empty)`, and
 * is recorded by operation name only - never the error's text, which may name
 * a file.
 */
export async function readRowPreview(
  read: () => Promise<{ body: string }>,
  op: string,
  record: (op: string, error: unknown) => void = recordFailure,
): Promise<RowPreview> {
  try {
    return { text: extractPreview((await read()).body), unreadable: false };
  } catch (error) {
    console.error(`QuKi preview read (${op}) failed unexpectedly`);
    record(op, error);
    return { text: UNREADABLE_PREVIEW, unreadable: true };
  }
}
