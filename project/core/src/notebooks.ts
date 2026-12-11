import { FOLDER_CONFIG_PATH, parseListOrder, type ListOrder, type RawConfig } from './folderConfig.js';
import type { StorageBackend } from './storageBackend.js';

/** The id of the main folder, the first notebook. Any other notebook's id is its folder name. */
export const MAIN_NOTEBOOK_ID = '';

export interface NotebookInfo {
  /** `''` for the main folder, otherwise the notebook's folder name inside it. */
  id: string;
  /** One or two characters. */
  label: string;
  name: string | null;
  colour: string;
  listOrder: ListOrder;
  /** Where the notebook's tab sits; null until the notebooks are first reordered, when the default order applies. */
  position: number | null;
}

/** Rainbow order, mid-tones that read in both the light and the dark theme. */
export const NOTEBOOK_COLOURS: readonly string[] = [
  '#e5534b',
  '#e08b2c',
  '#d4a72c',
  '#3fb950',
  '#2f9fb8',
  '#388bfd',
  '#a371f7',
];

export class InvalidNotebookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidNotebookError';
  }
}

/** A move was refused because the QuKi is locked (rule 26). */
export class LockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LockedError';
  }
}

const isReserved = (folder: string): boolean => folder.toLowerCase() === 'media';

/** A folder name that can hold a notebook: not structural, not a QuKi's name, safe on every platform. */
export function assertValidNotebookFolder(folder: string): void {
  const bad =
    folder === '' ||
    folder.length > 100 ||
    folder.startsWith('.') ||
    // eslint-disable-next-line no-control-regex
    /[\\/:*?"<>|\u0000-\u001f]/.test(folder) ||
    /[ .]$/.test(folder) ||
    /^\s/.test(folder) ||
    folder.toLowerCase().endsWith('.md') ||
    isReserved(folder);
  if (bad) throw new InvalidNotebookError(`Invalid notebook folder name: ${JSON.stringify(folder)}`);
}

const codePoints = (s: string): string[] => [...s];

export function isValidLabel(label: unknown): label is string {
  return typeof label === 'string' && codePoints(label).length >= 1 && codePoints(label).length <= 2 && label.trim() !== '';
}

export function assertValidLabel(label: unknown): void {
  if (!isValidLabel(label)) throw new InvalidNotebookError(`A notebook label is one or two characters: ${JSON.stringify(label)}`);
}

export function assertValidColour(colour: unknown): void {
  if (typeof colour !== 'string' || colour.trim() === '' || colour.length > 64) {
    throw new InvalidNotebookError(`Invalid notebook colour: ${JSON.stringify(colour)}`);
  }
}

export function assertValidPosition(position: unknown): void {
  if (typeof position !== 'number' || !Number.isFinite(position)) {
    throw new InvalidNotebookError(`Invalid notebook position: ${JSON.stringify(position)}`);
  }
}

export function assertValidName(name: unknown): void {
  if (typeof name !== 'string' || name.trim() === '') throw new InvalidNotebookError(`Invalid notebook name: ${JSON.stringify(name)}`);
}

/**
 * The folders directly inside the QuKi folder that carry the marker, sorted.
 * Only the marker's existence is checked, never its content (rules 21 and
 * 28), and nothing deeper than one level is looked at.
 */
export async function discoverNotebookFolders(backend: StorageBackend): Promise<string[]> {
  const names = await backend.listDir('');
  const candidates = names.filter((n) => !n.startsWith('.') && !isReserved(n) && !n.toLowerCase().endsWith('.md'));
  const marked = await Promise.all(
    candidates.map(async (name) => {
      try {
        return (await backend.exists(`${name}/${FOLDER_CONFIG_PATH}`)) ? name : null;
      } catch {
        return null;
      }
    }),
  );
  return marked.filter((n): n is string => n !== null).sort((a, b) => a.localeCompare(b));
}

/**
 * A bad or missing field is the default (rule 21). A missing label is the
 * folder's first character and a missing colour follows the notebook's place in
 * the rainbow; neither is written back.
 */
export function parseNotebookConfig(raw: RawConfig, id: string, position: number): NotebookInfo {
  const fallbackLabel = id === MAIN_NOTEBOOK_ID ? 'A' : (codePoints(id.trim())[0] ?? '?').toUpperCase();
  const name = typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : null;
  return {
    id,
    label: isValidLabel(raw.label) ? raw.label : fallbackLabel,
    name,
    colour:
      typeof raw.colour === 'string' && raw.colour.trim() !== '' ? raw.colour : NOTEBOOK_COLOURS[position % NOTEBOOK_COLOURS.length]!,
    listOrder: parseListOrder(raw.listOrder),
    position: typeof raw.position === 'number' && Number.isFinite(raw.position) ? raw.position : null,
  };
}

/**
 * The notebooks as the tabs show them: those with a stored position by position,
 * then the rest in the order given (the main folder, then folder name).
 */
export function orderNotebooks(notebooks: readonly NotebookInfo[]): NotebookInfo[] {
  const placed = notebooks.filter((b) => b.position !== null).sort((a, b) => a.position! - b.position!);
  return [...placed, ...notebooks.filter((b) => b.position === null)];
}

/** The first of A to Z no notebook uses, then AA, AB, and so on. */
export function nextFreeLabel(used: readonly string[]): string {
  const taken = new Set(used.map((l) => l.toUpperCase()));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const l of letters) if (!taken.has(l)) return l;
  for (const a of letters) for (const b of letters) if (!taken.has(a + b)) return a + b;
  return '?';
}

/** The first rainbow colour no notebook uses; once all are used, the rainbow starts over. */
export function nextColour(used: readonly string[]): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return NOTEBOOK_COLOURS.find((c) => !taken.has(c)) ?? NOTEBOOK_COLOURS[used.length % NOTEBOOK_COLOURS.length]!;
}
