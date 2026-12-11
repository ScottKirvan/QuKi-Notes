import type { MarksPatch, QuKiMarks } from "quki-core";

export type DurationUnit = "hours" | "days";

export interface Duration {
  amount: number;
  unit: DurationUnit;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MAX_DURATION_MS = 3650 * DAY_MS;

/** The fixed choices in Properties (BEHAVIOR_SPEC.md §4 "Self-destruct"). */
export const DURATION_PRESETS: readonly { id: string; label: string; duration: Duration }[] = [
  { id: "1h", label: "1 hour", duration: { amount: 1, unit: "hours" } },
  { id: "1d", label: "1 day", duration: { amount: 1, unit: "days" } },
  { id: "1w", label: "1 week", duration: { amount: 7, unit: "days" } },
];

export function durationMs(duration: Duration): number {
  return duration.amount * (duration.unit === "hours" ? HOUR_MS : DAY_MS);
}

/** A custom duration is a whole number of hours or days, at least 1 and at most ten years; null otherwise. */
export function parseCustomDuration(text: string, unit: DurationUnit): Duration | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  if (!Number.isSafeInteger(amount) || amount < 1) return null;
  const duration: Duration = { amount, unit };
  return durationMs(duration) > MAX_DURATION_MS ? null : duration;
}

export function expiresAtFor(duration: Duration, now: Date): string {
  return new Date(now.getTime() + durationMs(duration)).toISOString();
}

export function setSelfDestructPatch(duration: Duration, now: Date): MarksPatch {
  return { expiresAt: expiresAtFor(duration, now) };
}

/** Never. */
export function cancelSelfDestructPatch(): MarksPatch {
  return { expiresAt: null };
}

export function expiresAtMs(marks: Pick<QuKiMarks, "expiresAt">): number | null {
  if (marks.expiresAt === undefined) return null;
  const ms = Date.parse(marks.expiresAt);
  return Number.isNaN(ms) ? null : ms;
}

/** "3d 4h", "5h 12m", "12m 05s", "42s": the two largest units that are not zero-padded away. */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

export function countdownText(expiresAt: number, now: number, locked: boolean): string {
  if (expiresAt <= now) return locked ? "Self-destruct due: unlock to send it to Trash" : "Self-destructing";
  return `Self-destructs in ${formatCountdown(expiresAt - now)}`;
}
