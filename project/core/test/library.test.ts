import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  changeMarks,
  copyInLibrary,
  deleteTrashedInLibrary,
  listLibrary,
  listLibraryTrash,
  locate,
  LockedError,
  marksPatchFor,
  moveInLibrary,
  orderItems,
  QuKiStore,
  readInLibrary,
  restoreInLibrary,
  saveInLibrary,
  searchLibrary,
  selfDestructAt,
  sweepExpired,
  trashInLibrary,
} from '../src/index.js';
import { NodeFsBackend } from '../src/node.js';
import { cleanupTempDir, makeTempQuKiDir } from './helpers.js';

let dir: string;
let store: QuKiStore;

beforeEach(async () => {
  dir = await makeTempQuKiDir();
  store = new QuKiStore(new NodeFsBackend(dir));
  await store.createBook({ folder: 'Work', label: 'W' });
});
afterEach(() => cleanupTempDir(dir));

async function create(body: string, book?: string): Promise<string> {
  const r = await saveInLibrary(store, { body, book });
  if (r.status !== 'saved') throw new Error('not saved');
  return r.id;
}

describe('library: books', () => {
  it('lists, searches and reads QuKis of every book, tagged with their book', async () => {
    const a = await create('alpha note');
    const b = await create('alpha in work', 'Work');
    const all = await listLibrary(store);
    expect(all.map((q) => [q.id, q.bookId, q.bookLabel]).sort()).toEqual(
      [
        [a, '', 'A'],
        [b, 'Work', 'W'],
      ].sort(),
    );
    expect((await searchLibrary(store, 'alpha')).map((m) => m.item.id).sort()).toEqual([a, b].sort());
    expect((await searchLibrary(store, 'alpha', { book: 'Work' })).map((m) => m.item.id)).toEqual([b]);
    expect((await readInLibrary(store, b)).bookId).toBe('Work');
    expect((await listLibrary(store, { book: 'main' })).map((q) => q.id)).toEqual([a]);
  });

  it('edits, trashes, restores and deletes a QuKi in a book, using its own trash', async () => {
    const id = await create('v1', 'Work');
    const read = await readInLibrary(store, id);
    const saved = await saveInLibrary(store, { id, body: 'v2', expectedModifiedAt: read.modifiedAt });
    expect(saved.status).toBe('saved');
    expect(await fsp.readFile(path.join(dir, 'Work', `${id}.md`), 'utf8')).toBe('v2');
    expect(await trashInLibrary(store, id)).toBe('Work');
    expect((await listLibraryTrash(store)).map((q) => [q.id, q.bookId])).toEqual([[id, 'Work']]);
    expect(await fsp.readdir(path.join(dir, 'Work', '.trash'))).toContain(`${id}.md`);
    expect((await restoreInLibrary(store, id)).bookId).toBe('Work');
    await trashInLibrary(store, id);
    await deleteTrashedInLibrary(store, id);
    expect(await listLibraryTrash(store)).toEqual([]);
  });

  it('refuses an ambiguous id until the book is named', async () => {
    const backend = new NodeFsBackend(dir);
    await backend.writeTextAtomic('same.md', 'x');
    await backend.writeTextAtomic('Work/same.md', 'y');
    await expect(locate(store, 'same')).rejects.toThrow(/name the book/);
    expect((await locate(store, 'same', { book: 'Work' })).book.id).toBe('Work');
    expect((await locate(store, 'same', { book: 'main' })).book.id).toBe('');
  });

  it('moves and copies between books through the store', async () => {
    const id = await create('text');
    const moved = await moveInLibrary(store, id, 'Work');
    expect(moved.toBook).toBe('Work');
    const copy = await copyInLibrary(store, moved.id, 'main');
    expect((await listLibrary(store)).map((q) => q.bookId).sort()).toEqual(['', 'Work']);
    expect(copy.id).not.toBe(moved.id);
  });
});

describe('library: lock', () => {
  it('refuses edit, delete and move of a locked QuKi, allows copy, and unlock is explicit', async () => {
    const id = await create('keep me', 'Work');
    await changeMarks(store, id, { lock: true });
    const read = await readInLibrary(store, id);
    expect(read.locked).toBe(true);
    await expect(saveInLibrary(store, { id, body: 'x', expectedModifiedAt: read.modifiedAt })).rejects.toBeInstanceOf(LockedError);
    await expect(trashInLibrary(store, id)).rejects.toBeInstanceOf(LockedError);
    await expect(moveInLibrary(store, id, 'main')).rejects.toBeInstanceOf(LockedError);
    expect(await fsp.readFile(path.join(dir, 'Work', `${id}.md`), 'utf8')).toBe('keep me');
    await copyInLibrary(store, id, 'main');
    const unlocked = await changeMarks(store, id, { lock: false });
    expect(unlocked.locked).toBe(false);
    expect((await saveInLibrary(store, { id, body: 'x', expectedModifiedAt: unlocked.modifiedAt })).status).toBe('saved');
  });
});

describe('library: marks', () => {
  it('sets and clears marks, keeps unknown sidecar fields, and never touches the text', async () => {
    const id = await create('body');
    const meta = path.join(dir, '.meta', `${id}.json`);
    const raw = JSON.parse(await fsp.readFile(meta, 'utf8'));
    await fsp.writeFile(meta, JSON.stringify({ ...raw, future: { a: 1 } }));
    const before = await fsp.stat(path.join(dir, `${id}.md`));
    const set = await changeMarks(store, id, { dogEar: true, pin: true, selfDestruct: '2d', order: 5 });
    expect(Object.keys(set.marks).sort()).toEqual(['dogEaredAt', 'expiresAt', 'order', 'pinnedAt']);
    expect((await fsp.stat(path.join(dir, `${id}.md`))).mtimeMs).toBe(before.mtimeMs);
    const cleared = await changeMarks(store, id, { dogEar: false, pin: false, selfDestruct: 'never', order: null });
    expect(cleared.marks).toEqual({});
    const after = JSON.parse(await fsp.readFile(meta, 'utf8'));
    expect(after.future).toEqual({ a: 1 });
    expect(after.createdAt).toBe(raw.createdAt);
  });

  it('keeps the dog-ear time when asked again, and ties the checkbox setting to a lock', () => {
    const now = new Date('2026-01-02T00:00:00Z');
    expect(marksPatchFor({ dogEar: true }, { dogEaredAt: '2026-01-01T00:00:00.000Z' }, now)).toEqual({});
    expect(() => marksPatchFor({ lockAllowsChecks: true }, {}, now)).toThrow(/lock/);
    expect(marksPatchFor({ lock: false }, { lockedAt: 'x', lockAllowsChecks: true }, now)).toEqual({
      lockedAt: null,
      lockAllowsChecks: null,
    });
  });

  it('parses self-destruct durations like the app', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    expect(selfDestructAt('1h', now)).toBe('2026-01-01T01:00:00.000Z');
    expect(selfDestructAt('1w', now)).toBe('2026-01-08T00:00:00.000Z');
    expect(selfDestructAt('never', now)).toBeNull();
    for (const bad of ['0h', '1.5d', 'soon', '9999d', '-1d', '']) expect(() => selfDestructAt(bad, now)).toThrow(TypeError);
  });
});

describe('library: order', () => {
  const item = (id: string, modifiedAt: string, marks = {}) => ({ id, modifiedAt, marks });
  it('puts pinned first, then Newest first using sortAt only while it applies', () => {
    const items = [
      item('old', '2026-01-01T00:00:00.000Z'),
      item('new', '2026-01-03T00:00:00.000Z'),
      item('dragged', '2026-01-02T00:00:00.000Z', { sortAt: '2026-01-05T00:00:00.000Z', sortAtFor: '2026-01-02T00:00:00.000Z' }),
      item('stale', '2026-01-04T00:00:00.000Z', { sortAt: '2025-01-05T00:00:00.000Z', sortAtFor: '2026-01-01T00:00:00.000Z' }),
      item('pin', '2025-01-01T00:00:00.000Z', { pinnedAt: '2026-01-01T00:00:00.000Z' }),
    ];
    expect(orderItems(items, 'newest').map((i) => i.id)).toEqual(['pin', 'dragged', 'stale', 'new', 'old']);
  });

  it('Manual: unplaced on top newest first, then by order, pinned first', () => {
    const items = [
      item('b', '2026-01-01T00:00:00.000Z', { order: 2 }),
      item('a', '2026-01-02T00:00:00.000Z', { order: 1 }),
      item('u1', '2026-01-03T00:00:00.000Z'),
      item('u2', '2026-01-04T00:00:00.000Z'),
      item('p', '2026-01-01T00:00:00.000Z', { pinnedAt: '2026-01-01T00:00:00.000Z' }),
    ];
    expect(orderItems(items, 'manual').map((i) => i.id)).toEqual(['p', 'u2', 'u1', 'a', 'b']);
  });

  it('lists a Manual book in its order and pinned QuKis of every book first', async () => {
    await store.updateBook('Work', { listOrder: 'manual' });
    const w1 = await create('w1', 'Work');
    const w2 = await create('w2', 'Work');
    const m = await create('m');
    await changeMarks(store, w1, { order: 2 });
    await changeMarks(store, w2, { order: 1 });
    expect((await listLibrary(store, { book: 'Work' })).map((q) => q.id)).toEqual([w2, w1]);
    await changeMarks(store, w1, { pin: true });
    expect((await listLibrary(store)).map((q) => q.id)).toEqual([w1, m, w2]);
  });
});

describe('library: self-destruct sweep', () => {
  it('sends expired QuKis of every book to their Trash, even when locked, and keeps the rest', async () => {
    const a = await create('a');
    const b = await create('b', 'Work');
    const c = await create('c', 'Work');
    const backend = new NodeFsBackend(dir);
    const past = new Date(Date.now() - 1000).toISOString();
    await (await store.book('')).setMarks(a, { expiresAt: past });
    await (await store.book('Work')).setMarks(b, { expiresAt: past, lockedAt: past });
    await (await store.book('Work')).setMarks(c, { expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    const trashed = await sweepExpired(store);
    expect(trashed.map((t) => t.id).sort()).toEqual([a, b].sort());
    expect((await listLibrary(store)).map((q) => q.id)).toEqual([c]);
    expect((await listLibraryTrash(store)).map((q) => q.id).sort()).toEqual([a, b].sort());
    expect(await backend.exists(`Work/.trash/${b}.md`)).toBe(true);
  });
});
