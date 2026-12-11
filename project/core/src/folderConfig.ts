import type { StorageBackend } from './storageBackend.js';

/** The list orders a notebook has (STORAGE_CONTRACT.md rule 30). */
export type ListOrder = 'newest' | 'manual';

export const DEFAULT_LIST_ORDER: ListOrder = 'newest';

/**
 * A notebook's own configuration (rules 20, 21, 28 and 30). In a subfolder the
 * file's existence is the notebook marker; the main folder, the first notebook, has
 * one too but needs none.
 */
export const FOLDER_CONFIG_PATH = '.quki/notebook.json';

export type RawConfig = Record<string, unknown>;

/** A missing, unreadable or non-object file is an empty configuration (rule 21), never an error. */
export async function readFolderConfig(backend: StorageBackend): Promise<RawConfig> {
  try {
    if (!(await backend.exists(FOLDER_CONFIG_PATH))) return {};
    const parsed = JSON.parse(await backend.readText(FOLDER_CONFIG_PATH)) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as RawConfig;
  } catch {
    return {};
  }
}

/** Read-modify-write: every field not named is kept, known or not; `null` removes one. */
export async function updateFolderConfig(backend: StorageBackend, patch: Record<string, unknown>): Promise<RawConfig> {
  const raw = await readFolderConfig(backend);
  for (const [name, value] of Object.entries(patch)) {
    if (value === undefined || value === null) delete raw[name];
    else raw[name] = value;
  }
  await backend.mkdirp('.quki');
  await backend.writeTextAtomic(FOLDER_CONFIG_PATH, JSON.stringify(raw));
  return raw;
}

export function parseListOrder(value: unknown): ListOrder {
  return value === 'manual' || value === 'newest' ? value : DEFAULT_LIST_ORDER;
}

export async function readListOrder(backend: StorageBackend): Promise<ListOrder> {
  return parseListOrder((await readFolderConfig(backend)).listOrder);
}

export async function writeListOrder(backend: StorageBackend, order: ListOrder): Promise<void> {
  await updateFolderConfig(backend, { listOrder: order });
}
