import { InvalidNotebookError, LockedError, type NotebookInfo } from './notebooks.js';
import type { ListOrder } from './folderConfig.js';
import { listSortTime, type MarksPatch, type QuKiMarks } from './marks.js';
import type { QuKiStore } from './quKiStore.js';
import {
  NotFoundError,
  type QuKiDetail,
  type QuKiSummary,
  type SearchMatch,
  type TrashedQuKiSummary,
} from './types.js';

/**
 * The notebook-aware operations the CLI and the MCP server share. Everything goes
 * through QuKiStore, so marks and unknown sidecar fields are only ever
 * changed by its read-modify-write, and the rules the app enforces (a lock
 * makes a QuKi read-only, a passed self-destruct time sends it to Trash)
 * hold for every front end.
 */

export interface NotebookTag {
  notebookId: string;
  notebookLabel: string;
  notebookName: string | null;
}

export type InNotebook<T> = T & NotebookTag & { locked: boolean };

function tagNotebook<T extends QuKiSummary | QuKiDetail>(item: T, notebook: NotebookInfo): InNotebook<T> {
  const tag: NotebookTag & { locked: boolean } = {
    notebookId: notebook.id,
    notebookLabel: notebook.label,
    notebookName: notebook.name,
    locked: item.marks.lockedAt !== undefined,
  };
  return Object.assign({}, item, tag);
}

/**
 * A notebook named by the user: its folder name, or `main` (or an empty string)
 * for the QuKi folder itself. A folder really named `main` wins over the alias.
 */
export async function resolveNotebook(store: QuKiStore, notebook: string | undefined): Promise<NotebookInfo> {
  const notebooks = await store.listNotebooks();
  if (notebook === undefined || notebook === '') return notebooks[0]!;
  const found = notebooks.find((b) => b.id === notebook);
  if (found) return found;
  if (notebook.toLowerCase() === 'main') return notebooks[0]!;
  throw new NotFoundError(
    `Notebook not found: ${notebook}. Notebooks: ${notebooks.map((b) => JSON.stringify(b.id === '' ? 'main' : b.id)).join(', ')}`,
  );
}

async function notebooksFor(store: QuKiStore, notebook: string | undefined): Promise<NotebookInfo[]> {
  return notebook === undefined ? store.listNotebooks() : [await resolveNotebook(store, notebook)];
}

/** The self-destruct sweep (rule 27), to run before anything is presented or edited. */
export async function sweepExpired(store: QuKiStore, now?: Date): Promise<{ notebookId: string; id: string }[]> {
  return (await store.trashExpiredAll({ now })).trashed;
}

// ---- Order (BEHAVIOR_SPEC.md section 5 "Rows") ---------------------------

const ms = (iso: string | undefined): number => (iso === undefined ? Number.NaN : Date.parse(iso));

type OrderItem = Pick<QuKiSummary, 'id' | 'modifiedAt' | 'marks'>;

const isPinned = (item: OrderItem): boolean => item.marks.pinnedAt !== undefined;

function newestFirst(a: OrderItem, b: OrderItem): number {
  return ms(b.modifiedAt) - ms(a.modifiedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const sortTimeOf = (item: OrderItem): number => ms(listSortTime(item.modifiedAt, item.marks));

const hasOrder = (item: OrderItem): boolean => typeof item.marks.order === 'number' && Number.isFinite(item.marks.order);

const byPinTime = (a: OrderItem, b: OrderItem): number => ms(b.marks.pinnedAt) - ms(a.marks.pinnedAt) || newestFirst(a, b);

/**
 * One notebook's list as the app shows it: pinned first (most recently pinned
 * first), then Newest first (by sort time) or Manual (unplaced QuKis on top,
 * newest first, then by `order`).
 */
export function orderItems<T extends OrderItem>(items: readonly T[], mode: ListOrder): T[] {
  const pinned = items.filter(isPinned).sort(byPinTime);
  const rest = items.filter((item) => !isPinned(item));
  if (mode === 'newest') {
    rest.sort((a, b) => sortTimeOf(b) - sortTimeOf(a) || newestFirst(a, b));
    return [...pinned, ...rest];
  }
  const placed = rest.filter(hasOrder).sort((a, b) => a.marks.order! - b.marks.order! || newestFirst(a, b));
  const unplaced = rest.filter((item) => !hasOrder(item)).sort(newestFirst);
  return [...pinned, ...unplaced, ...placed];
}

/**
 * The QuKis of one notebook, or of every notebook, in the app's order. Across notebooks
 * the pinned come first (most recently pinned first), then each notebook's other
 * QuKis in that notebook's own order, notebooks in the order listNotebooks gives; a
 * Manual `order` only means something inside its own notebook.
 */
export async function listLibrary(store: QuKiStore, options: { notebook?: string } = {}): Promise<InNotebook<QuKiSummary>[]> {
  const perNotebook: InNotebook<QuKiSummary>[][] = [];
  for (const notebook of await notebooksFor(store, options.notebook)) {
    const items = await (await store.notebook(notebook.id)).list();
    perNotebook.push(orderItems(items, notebook.listOrder).map((item) => tagNotebook(item, notebook)));
  }
  if (perNotebook.length === 1) return perNotebook[0]!;
  const all = perNotebook.flat();
  return [...all.filter(isPinned).sort(byPinTime), ...all.filter((item) => !isPinned(item))];
}

/** Trashed QuKis of one notebook or every notebook, most recently trashed first (unknown times last). */
export async function listLibraryTrash(store: QuKiStore, options: { notebook?: string } = {}): Promise<InNotebook<TrashedQuKiSummary>[]> {
  const out: InNotebook<TrashedQuKiSummary>[] = [];
  for (const notebook of await notebooksFor(store, options.notebook)) {
    for (const item of await (await store.notebook(notebook.id)).listTrash()) out.push(tagNotebook(item, notebook));
  }
  return out.sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '') || newestFirst(a, b));
}

export async function searchLibrary(
  store: QuKiStore,
  query: string,
  options: { notebook?: string; includeTrash?: boolean } = {},
): Promise<SearchMatch<InNotebook<QuKiSummary>>[]> {
  const out: SearchMatch<InNotebook<QuKiSummary>>[] = [];
  for (const notebook of await notebooksFor(store, options.notebook)) {
    const matches = await (await store.notebook(notebook.id)).searchWithSnippets(query, { includeTrash: options.includeTrash });
    for (const m of matches) out.push({ item: tagNotebook(m.item, notebook), snippet: m.snippet });
  }
  return out.sort((a, b) => b.item.modifiedAt.localeCompare(a.item.modifiedAt));
}

// ---- Finding a QuKi by id ------------------------------------------------

export interface Located {
  notebook: NotebookInfo;
  store: QuKiStore;
}

/**
 * The notebook holding `id`. With `notebook` given that notebook is used (and the QuKi
 * must be in it); without it every notebook is searched, and a name found in
 * more than one is an error that asks for the notebook.
 */
export async function locate(
  store: QuKiStore,
  id: string,
  options: { notebook?: string; trash?: boolean } = {},
): Promise<Located> {
  const hits: Located[] = [];
  for (const notebook of await notebooksFor(store, options.notebook)) {
    const notebookStore = await store.notebook(notebook.id);
    try {
      await (options.trash ? notebookStore.readTrash(id) : notebookStore.read(id));
      hits.push({ notebook, store: notebookStore });
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  if (hits.length === 0) throw new NotFoundError(`${options.trash ? 'Trashed QuKi' : 'QuKi'} not found: ${id}`);
  if (hits.length > 1) {
    const names = hits.map((h) => JSON.stringify(h.notebook.id === '' ? 'main' : h.notebook.id)).join(', ');
    throw new InvalidNotebookError(`More than one notebook has "${id}" (${names}); name the notebook`);
  }
  return hits[0]!;
}

export async function readInLibrary(
  store: QuKiStore,
  id: string,
  options: { notebook?: string; trash?: boolean } = {},
): Promise<InNotebook<QuKiDetail>> {
  const { notebook, store: notebookStore } = await locate(store, id, options);
  return tagNotebook(options.trash ? await notebookStore.readTrash(id) : await notebookStore.read(id), notebook);
}

// ---- The lock ------------------------------------------------------------

/**
 * A lock is the app's rule, not the filesystem's (rule 26): through the app a
 * locked QuKi can be neither edited, deleted nor moved, so the CLI and MCP
 * refuse the same. Copying is allowed. Checkbox taps (`lockAllowsChecks`)
 * are an editor gesture; a text write is always a full edit and is refused.
 */
export async function assertUnlocked(notebookStore: QuKiStore, id: string): Promise<void> {
  const { marks } = await notebookStore.read(id);
  if (marks.lockedAt !== undefined) {
    throw new LockedError(`QuKi "${id}" is locked (since ${marks.lockedAt}) and read-only. Unlock it first.`);
  }
}

// ---- Marks ---------------------------------------------------------------

export interface MarkChanges {
  dogEar?: boolean;
  pin?: boolean;
  lock?: boolean;
  lockAllowsChecks?: boolean;
  /** `1h`, `3d`, `2w` (whole hours, days or weeks), or `never` to cancel. */
  selfDestruct?: string;
  /** Manual-order place; `null` returns the QuKi to unplaced. */
  order?: number | null;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MAX_DURATION_MS = 3650 * DAY_MS;

/** The durations the app's Properties offers: whole hours or days (a week is 7 days), at least 1 and at most ten years. */
export function selfDestructAt(text: string, now: Date): string | null {
  const trimmed = text.trim().toLowerCase();
  if (trimmed === 'never') return null;
  const m = /^(\d+)\s*([hdw])$/.exec(trimmed);
  const amount = m ? Number(m[1]) : 0;
  const unitMs = m ? (m[2] === 'h' ? HOUR_MS : m[2] === 'd' ? DAY_MS : 7 * DAY_MS) : 0;
  const total = amount * unitMs;
  if (!m || !Number.isSafeInteger(amount) || amount < 1 || total > MAX_DURATION_MS) {
    throw new TypeError(
      `Invalid self-destruct duration ${JSON.stringify(text)}: use 1h, 3d, 2w (whole hours, days or weeks, up to ten years) or "never"`,
    );
  }
  return new Date(now.getTime() + total).toISOString();
}

/**
 * The patch for a set of mark changes, given the QuKi's current marks: asking
 * for a mark it already has changes nothing (a dog-ear or pin keeps its time,
 * since the time is the order). Unlocking also clears the checkbox setting,
 * as the app's Unlock does. The checkbox setting belongs to a lock, so
 * setting it on an unlocked QuKi is refused.
 */
export function marksPatchFor(changes: MarkChanges, current: QuKiMarks, now: Date): MarksPatch {
  const patch: MarksPatch = {};
  const stamp = (field: 'dogEaredAt' | 'pinnedAt', on: boolean): void => {
    if (!on) patch[field] = null;
    else if (current[field] === undefined) patch[field] = now.toISOString();
  };
  if (changes.dogEar !== undefined) stamp('dogEaredAt', changes.dogEar);
  if (changes.pin !== undefined) stamp('pinnedAt', changes.pin);
  if (changes.lock !== undefined) {
    if (!changes.lock) {
      patch.lockedAt = null;
      patch.lockAllowsChecks = null;
    } else if (current.lockedAt === undefined) patch.lockedAt = now.toISOString();
  }
  if (changes.lockAllowsChecks !== undefined) {
    const locked = changes.lock === undefined ? current.lockedAt !== undefined : changes.lock;
    if (!locked) throw new TypeError('The checkbox setting belongs to a lock: lock the QuKi first');
    patch.lockAllowsChecks = changes.lockAllowsChecks ? true : null;
  }
  if (changes.selfDestruct !== undefined) patch.expiresAt = selfDestructAt(changes.selfDestruct, now);
  if (changes.order !== undefined) {
    if (changes.order !== null && !Number.isFinite(changes.order)) throw new TypeError('order must be a finite number');
    patch.order = changes.order;
  }
  return patch;
}

export async function changeMarks(
  store: QuKiStore,
  id: string,
  changes: MarkChanges,
  options: { notebook?: string; now?: Date } = {},
): Promise<InNotebook<QuKiDetail>> {
  const { notebook, store: notebookStore } = await locate(store, id, { notebook: options.notebook });
  const current = (await notebookStore.read(id)).marks;
  const patch = marksPatchFor(changes, current, options.now ?? new Date());
  if (Object.keys(patch).length > 0) await notebookStore.setMarks(id, patch);
  return tagNotebook(await notebookStore.read(id), notebook);
}

// ---- Writing -------------------------------------------------------------

type SaveOutcome = Awaited<ReturnType<QuKiStore['save']>> & { notebookId: string };

/** Editing an existing QuKi is refused while it is locked. Creating (no id) goes to `notebook`, the main folder by default. */
export async function saveInLibrary(
  store: QuKiStore,
  params: { id?: string | null; body: string; expectedModifiedAt?: string; notebook?: string },
): Promise<SaveOutcome> {
  if (params.id === undefined || params.id === null) {
    const notebook = await resolveNotebook(store, params.notebook);
    const result = await (await store.notebook(notebook.id)).save({ id: null, body: params.body });
    return { ...result, notebookId: notebook.id };
  }
  const { notebook, store: notebookStore } = await locate(store, params.id, { notebook: params.notebook });
  await assertUnlocked(notebookStore, params.id);
  const result = await notebookStore.save({ id: params.id, body: params.body, expectedModifiedAt: params.expectedModifiedAt });
  return { ...result, notebookId: notebook.id };
}

/** Delete (to Trash): refused while the QuKi is locked. Returns the notebook it was in. */
export async function trashInLibrary(store: QuKiStore, id: string, options: { notebook?: string } = {}): Promise<string> {
  const { notebook, store: notebookStore } = await locate(store, id, options);
  await assertUnlocked(notebookStore, id);
  await notebookStore.moveToTrash(id);
  return notebook.id;
}

export async function restoreInLibrary(
  store: QuKiStore,
  id: string,
  options: { notebook?: string } = {},
): Promise<{ id: string; renamed: boolean; notebookId: string }> {
  const { notebook, store: notebookStore } = await locate(store, id, { ...options, trash: true });
  return { ...(await notebookStore.restore(id)), notebookId: notebook.id };
}

/** Permanently deletes a QuKi already in a Trash; returns the notebook it was in. */
export async function deleteTrashedInLibrary(
  store: QuKiStore,
  id: string,
  options: { notebook?: string; deleteOrphanedImages?: boolean } = {},
): Promise<string> {
  const { notebook, store: notebookStore } = await locate(store, id, { notebook: options.notebook, trash: true });
  await notebookStore.permanentlyDelete(id, { deleteOrphanedImages: options.deleteOrphanedImages });
  return notebook.id;
}

/** Move to another notebook: refused while locked (core's LockedError). */
export async function moveInLibrary(
  store: QuKiStore,
  id: string,
  toNotebook: string,
  options: { notebook?: string; deleteOrphanedImages?: boolean } = {},
): Promise<{ id: string; renamed: boolean; fromNotebook: string; toNotebook: string }> {
  const { notebook } = await locate(store, id, { notebook: options.notebook });
  const to = await resolveNotebook(store, toNotebook);
  const result = await store.moveToNotebook(id, notebook.id, to.id, { deleteOrphanedImages: options.deleteOrphanedImages });
  return { ...result, fromNotebook: notebook.id, toNotebook: to.id };
}

/** Copy to another notebook: allowed for a locked QuKi. The copy has a new name and no marks. */
export async function copyInLibrary(
  store: QuKiStore,
  id: string,
  toNotebook: string,
  options: { notebook?: string } = {},
): Promise<{ id: string; fromNotebook: string; toNotebook: string }> {
  const { notebook } = await locate(store, id, { notebook: options.notebook });
  const to = await resolveNotebook(store, toNotebook);
  const result = await store.copyToNotebook(id, notebook.id, to.id);
  return { ...result, fromNotebook: notebook.id, toNotebook: to.id };
}
