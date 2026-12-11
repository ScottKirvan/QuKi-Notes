import { pickMarks, type MarksPatch, type QuKiMarks } from './marks.js';
import type { StorageBackend } from './storageBackend.js';

export interface SidecarData extends QuKiMarks {
  createdAt?: string;
  deletedAt?: string;
  /**
   * Trash sidecar only: the id/filename the QuKi had in the active folder
   * when it was trashed. The on-disk name under .trash/ can differ from this
   * when that name was already taken by an earlier trashed QuKi - this field
   * is what the Trash screen displays and what restore() restores under.
   */
  originalId?: string;
}

/** The sidecar as stored, including fields this version does not know. */
export type RawSidecar = Record<string, unknown>;

/** Fields that belong to the trash, not to the QuKi, and do not survive a restore. */
export const TRASH_ONLY_FIELDS = ['deletedAt', 'originalId', 'expiresAt'] as const;

export async function readRawSidecar(backend: StorageBackend, relPath: string): Promise<RawSidecar> {
  if (!(await backend.exists(relPath))) return {};
  try {
    const parsed = JSON.parse(await backend.readText(relPath)) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as RawSidecar;
  } catch {
    return {};
  }
}

export function parseSidecar(data: RawSidecar): SidecarData {
  const result: SidecarData = pickMarks(data);
  if (typeof data.createdAt === 'string') result.createdAt = data.createdAt;
  if (typeof data.deletedAt === 'string') result.deletedAt = data.deletedAt;
  if (typeof data.originalId === 'string') result.originalId = data.originalId;
  return result;
}

/**
 * A missing, unreadable or malformed sidecar is never an error here - it is
 * just an absence of intrinsic data (STORAGE_CONTRACT.md rule 7). Callers
 * fall back to defaults for whatever field is missing.
 */
export async function readSidecar(backend: StorageBackend, relPath: string): Promise<SidecarData> {
  return parseSidecar(await readRawSidecar(backend, relPath));
}

/** Replaces the whole file with `raw`. Only for building a sidecar from another one. */
export async function writeRawSidecar(backend: StorageBackend, relPath: string, raw: RawSidecar): Promise<void> {
  await backend.writeTextAtomic(relPath, JSON.stringify(raw));
}

/**
 * Read-modify-write: changes only the named fields and keeps every other one,
 * including fields written by a newer version (rule 24). `undefined` and
 * `null` remove a field.
 */
export async function updateSidecar(
  backend: StorageBackend,
  relPath: string,
  patch: SidecarData | MarksPatch,
): Promise<RawSidecar> {
  const raw = await readRawSidecar(backend, relPath);
  for (const [name, value] of Object.entries(patch)) {
    if (value === undefined || value === null) delete raw[name];
    else raw[name] = value;
  }
  await writeRawSidecar(backend, relPath, raw);
  return raw;
}

export async function writeSidecar(backend: StorageBackend, relPath: string, data: SidecarData): Promise<void> {
  await updateSidecar(backend, relPath, data);
}
