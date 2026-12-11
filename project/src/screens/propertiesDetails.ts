export interface DetailRow {
  label: string;
  /** The time as the user reads it; "Unknown" when the stored value is not a date. */
  text: string;
  /** The stored ISO time, kept on the element so a test (or a script) can read the exact value. */
  iso: string;
}

const TIME_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatPropertyTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Unknown" : TIME_FORMAT.format(date);
}

/** The read-only facts Properties shows about a QuKi (BEHAVIOR_SPEC.md §4 "Properties"). */
export function detailRows(times: { createdAt: string; modifiedAt: string }): DetailRow[] {
  return [
    { label: "Created", text: formatPropertyTime(times.createdAt), iso: times.createdAt },
    { label: "Last changed", text: formatPropertyTime(times.modifiedAt), iso: times.modifiedAt },
  ];
}
