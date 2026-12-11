import { InvalidBookError, LockedError, type BookInfo } from './books.js';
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
 * The book-aware operations the CLI and the MCP server share. Everything goes
 * through QuKiStore, so marks and unknown sidecar fields are only ever
 * changed by its read-modify-write, and the rules the app enforces (a lock
 * makes a QuKi read-only, a passed self-destruct time sends it to Trash)
 * hold for every front end.
 */

export interface BookTag {
  bookId: string;
  bookLabel: string;
  bookName: string | null;
}

export type InBook<T> = T & BookTag & { locked: boolean };

function tagBook<T extends QuKiSummary | QuKiDetail>(item: T, book: BookInfo): InBook<T> {
  const tag: BookTag & { locked: boolean } = {
    bookId: book.id,
    bookLabel: book.label,
    bookName: book.name,
    locked: item.marks.lockedAt !== undefined,
  };
  return Object.assign({}, item, tag);
}

/**
 * A book named by the user: its folder name, or `main` (or an empty string)
 * for the QuKi folder itself. A folder really named `main` wins over the alias.
 */
export async function resolveBook(store: QuKiStore, book: string | undefined): Promise<BookInfo> {
  const books = await store.listBooks();
  if (book === undefined || book === '') return books[0]!;
  const found = books.find((b) => b.id === book);
  if (found) return found;
  if (book.toLowerCase() === 'main') return books[0]!;
  throw new NotFoundError(
    `Book not found: ${book}. Books: ${books.map((b) => JSON.stringify(b.id === '' ? 'main' : b.id)).join(', ')}`,
  );
}

async function booksFor(store: QuKiStore, book: string | undefined): Promise<BookInfo[]> {
  return book === undefined ? store.listBooks() : [await resolveBook(store, book)];
}

/** The self-destruct sweep (rule 27), to run before anything is presented or edited. */
export async function sweepExpired(store: QuKiStore, now?: Date): Promise<{ bookId: string; id: string }[]> {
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
 * One book's list as the app shows it: pinned first (most recently pinned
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
 * The QuKis of one book, or of every book, in the app's order. Across books
 * the pinned come first (most recently pinned first), then each book's other
 * QuKis in that book's own order, books in the order listBooks gives; a
 * Manual `order` only means something inside its own book.
 */
export async function listLibrary(store: QuKiStore, options: { book?: string } = {}): Promise<InBook<QuKiSummary>[]> {
  const perBook: InBook<QuKiSummary>[][] = [];
  for (const book of await booksFor(store, options.book)) {
    const items = await (await store.book(book.id)).list();
    perBook.push(orderItems(items, book.listOrder).map((item) => tagBook(item, book)));
  }
  if (perBook.length === 1) return perBook[0]!;
  const all = perBook.flat();
  return [...all.filter(isPinned).sort(byPinTime), ...all.filter((item) => !isPinned(item))];
}

/** Trashed QuKis of one book or every book, most recently trashed first (unknown times last). */
export async function listLibraryTrash(store: QuKiStore, options: { book?: string } = {}): Promise<InBook<TrashedQuKiSummary>[]> {
  const out: InBook<TrashedQuKiSummary>[] = [];
  for (const book of await booksFor(store, options.book)) {
    for (const item of await (await store.book(book.id)).listTrash()) out.push(tagBook(item, book));
  }
  return out.sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '') || newestFirst(a, b));
}

export async function searchLibrary(
  store: QuKiStore,
  query: string,
  options: { book?: string; includeTrash?: boolean } = {},
): Promise<SearchMatch<InBook<QuKiSummary>>[]> {
  const out: SearchMatch<InBook<QuKiSummary>>[] = [];
  for (const book of await booksFor(store, options.book)) {
    const matches = await (await store.book(book.id)).searchWithSnippets(query, { includeTrash: options.includeTrash });
    for (const m of matches) out.push({ item: tagBook(m.item, book), snippet: m.snippet });
  }
  return out.sort((a, b) => b.item.modifiedAt.localeCompare(a.item.modifiedAt));
}

// ---- Finding a QuKi by id ------------------------------------------------

export interface Located {
  book: BookInfo;
  store: QuKiStore;
}

/**
 * The book holding `id`. With `book` given that book is used (and the QuKi
 * must be in it); without it every book is searched, and a name found in
 * more than one is an error that asks for the book.
 */
export async function locate(
  store: QuKiStore,
  id: string,
  options: { book?: string; trash?: boolean } = {},
): Promise<Located> {
  const hits: Located[] = [];
  for (const book of await booksFor(store, options.book)) {
    const bookStore = await store.book(book.id);
    try {
      await (options.trash ? bookStore.readTrash(id) : bookStore.read(id));
      hits.push({ book, store: bookStore });
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  if (hits.length === 0) throw new NotFoundError(`${options.trash ? 'Trashed QuKi' : 'QuKi'} not found: ${id}`);
  if (hits.length > 1) {
    const names = hits.map((h) => JSON.stringify(h.book.id === '' ? 'main' : h.book.id)).join(', ');
    throw new InvalidBookError(`More than one book has "${id}" (${names}); name the book`);
  }
  return hits[0]!;
}

export async function readInLibrary(
  store: QuKiStore,
  id: string,
  options: { book?: string; trash?: boolean } = {},
): Promise<InBook<QuKiDetail>> {
  const { book, store: bookStore } = await locate(store, id, options);
  return tagBook(options.trash ? await bookStore.readTrash(id) : await bookStore.read(id), book);
}

// ---- The lock ------------------------------------------------------------

/**
 * A lock is the app's rule, not the filesystem's (rule 26): through the app a
 * locked QuKi can be neither edited, deleted nor moved, so the CLI and MCP
 * refuse the same. Copying is allowed. Checkbox taps (`lockAllowsChecks`)
 * are an editor gesture; a text write is always a full edit and is refused.
 */
export async function assertUnlocked(bookStore: QuKiStore, id: string): Promise<void> {
  const { marks } = await bookStore.read(id);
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
  options: { book?: string; now?: Date } = {},
): Promise<InBook<QuKiDetail>> {
  const { book, store: bookStore } = await locate(store, id, { book: options.book });
  const current = (await bookStore.read(id)).marks;
  const patch = marksPatchFor(changes, current, options.now ?? new Date());
  if (Object.keys(patch).length > 0) await bookStore.setMarks(id, patch);
  return tagBook(await bookStore.read(id), book);
}

// ---- Writing -------------------------------------------------------------

type SaveOutcome = Awaited<ReturnType<QuKiStore['save']>> & { bookId: string };

/** Editing an existing QuKi is refused while it is locked. Creating (no id) goes to `book`, the main folder by default. */
export async function saveInLibrary(
  store: QuKiStore,
  params: { id?: string | null; body: string; expectedModifiedAt?: string; book?: string },
): Promise<SaveOutcome> {
  if (params.id === undefined || params.id === null) {
    const book = await resolveBook(store, params.book);
    const result = await (await store.book(book.id)).save({ id: null, body: params.body });
    return { ...result, bookId: book.id };
  }
  const { book, store: bookStore } = await locate(store, params.id, { book: params.book });
  await assertUnlocked(bookStore, params.id);
  const result = await bookStore.save({ id: params.id, body: params.body, expectedModifiedAt: params.expectedModifiedAt });
  return { ...result, bookId: book.id };
}

/** Delete (to Trash): refused while the QuKi is locked. Returns the book it was in. */
export async function trashInLibrary(store: QuKiStore, id: string, options: { book?: string } = {}): Promise<string> {
  const { book, store: bookStore } = await locate(store, id, options);
  await assertUnlocked(bookStore, id);
  await bookStore.moveToTrash(id);
  return book.id;
}

export async function restoreInLibrary(
  store: QuKiStore,
  id: string,
  options: { book?: string } = {},
): Promise<{ id: string; renamed: boolean; bookId: string }> {
  const { book, store: bookStore } = await locate(store, id, { ...options, trash: true });
  return { ...(await bookStore.restore(id)), bookId: book.id };
}

/** Permanently deletes a QuKi already in a Trash; returns the book it was in. */
export async function deleteTrashedInLibrary(
  store: QuKiStore,
  id: string,
  options: { book?: string; deleteOrphanedImages?: boolean } = {},
): Promise<string> {
  const { book, store: bookStore } = await locate(store, id, { book: options.book, trash: true });
  await bookStore.permanentlyDelete(id, { deleteOrphanedImages: options.deleteOrphanedImages });
  return book.id;
}

/** Move to another book: refused while locked (core's LockedError). */
export async function moveInLibrary(
  store: QuKiStore,
  id: string,
  toBook: string,
  options: { book?: string; deleteOrphanedImages?: boolean } = {},
): Promise<{ id: string; renamed: boolean; fromBook: string; toBook: string }> {
  const { book } = await locate(store, id, { book: options.book });
  const to = await resolveBook(store, toBook);
  const result = await store.moveToBook(id, book.id, to.id, { deleteOrphanedImages: options.deleteOrphanedImages });
  return { ...result, fromBook: book.id, toBook: to.id };
}

/** Copy to another book: allowed for a locked QuKi. The copy has a new name and no marks. */
export async function copyInLibrary(
  store: QuKiStore,
  id: string,
  toBook: string,
  options: { book?: string } = {},
): Promise<{ id: string; fromBook: string; toBook: string }> {
  const { book } = await locate(store, id, { book: options.book });
  const to = await resolveBook(store, toBook);
  const result = await store.copyToBook(id, book.id, to.id);
  return { ...result, fromBook: book.id, toBook: to.id };
}
