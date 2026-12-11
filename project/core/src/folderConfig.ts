import type { StorageBackend } from './storageBackend.js';

/** The list orders a book has (STORAGE_CONTRACT.md rule 30). */
export type ListOrder = 'newest' | 'manual';

export const DEFAULT_LIST_ORDER: ListOrder = 'newest';

/** The folder's own configuration (rules 20, 21 and 30). The main folder is the first book. */
export const FOLDER_CONFIG_PATH = '.quki/book.json';

type RawConfig = Record<string, unknown>;

async function readRawConfig(backend: StorageBackend): Promise<RawConfig> {
  try {
    if (!(await backend.exists(FOLDER_CONFIG_PATH))) return {};
    const parsed = JSON.parse(await backend.readText(FOLDER_CONFIG_PATH)) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as RawConfig;
  } catch {
    return {};
  }
}

/** A missing, unreadable or unrecognised configuration is the default (rule 21), never an error. */
export async function readListOrder(backend: StorageBackend): Promise<ListOrder> {
  const value = (await readRawConfig(backend)).listOrder;
  return value === 'manual' || value === 'newest' ? value : DEFAULT_LIST_ORDER;
}

/** Read-modify-write: every other field of the file, known or not, is kept. */
export async function writeListOrder(backend: StorageBackend, order: ListOrder): Promise<void> {
  const raw = await readRawConfig(backend);
  raw.listOrder = order;
  await backend.mkdirp('.quki');
  await backend.writeTextAtomic(FOLDER_CONFIG_PATH, JSON.stringify(raw));
}
