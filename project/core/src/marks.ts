/**
 * Marks (STORAGE_CONTRACT.md rules 23 and 24): what the app knows about a
 * QuKi that is not its text. They live in the sidecar, never in the .md file.
 * Every field is optional; absent means the default.
 */
export interface QuKiMarks {
  dogEaredAt?: string;
  pinnedAt?: string;
  order?: number;
  sortAt?: string;
  sortAtFor?: string;
  lockedAt?: string;
  lockAllowsChecks?: boolean;
  expiresAt?: string;
  caret?: number;
}

export type MarkName = keyof QuKiMarks;

/** A patch changes only the fields it names; `null` clears a field. */
export type MarksPatch = { [K in MarkName]?: QuKiMarks[K] | null };

const isoTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

const validators: { [K in MarkName]: (v: unknown) => boolean } = {
  dogEaredAt: isoTime,
  pinnedAt: isoTime,
  order: (v) => typeof v === 'number' && Number.isFinite(v),
  sortAt: isoTime,
  sortAtFor: isoTime,
  lockedAt: isoTime,
  lockAllowsChecks: (v) => typeof v === 'boolean',
  expiresAt: isoTime,
  caret: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0,
};

export const MARK_NAMES = Object.keys(validators) as MarkName[];

export function isMarkName(name: string): name is MarkName {
  return Object.prototype.hasOwnProperty.call(validators, name);
}

/** Keeps the valid marks of a parsed sidecar; a bad or wrongly typed value is just the default. */
export function pickMarks(data: Record<string, unknown>): QuKiMarks {
  const marks: Record<string, unknown> = {};
  for (const name of MARK_NAMES) {
    if (validators[name](data[name])) marks[name] = data[name];
  }
  return marks as QuKiMarks;
}

/** Throws a TypeError for a caller-supplied patch holding a value the contract does not allow. */
export function assertValidPatch(patch: MarksPatch): void {
  for (const [name, value] of Object.entries(patch)) {
    if (!isMarkName(name)) throw new TypeError(`Unknown mark: ${name}`);
    if (value === undefined || value === null) continue;
    if (!validators[name](value)) throw new TypeError(`Invalid value for mark ${name}: ${JSON.stringify(value)}`);
  }
}

/**
 * When a QuKi sorts in the list: its `sortAt` while the file's modification
 * time still equals `sortAtFor` (rule 24), otherwise the modification time.
 */
export function listSortTime(modifiedAt: string, marks: Pick<QuKiMarks, 'sortAt' | 'sortAtFor'>): string {
  const { sortAt, sortAtFor } = marks;
  if (!isoTime(sortAt) || !isoTime(sortAtFor)) return modifiedAt;
  return Date.parse(sortAtFor) === Date.parse(modifiedAt) ? sortAt : modifiedAt;
}
