import { beforeEach, describe, expect, it } from 'vitest';

import { listSortTime, NotFoundError, QuKiStore, type StorageBackend } from '../src/index.js';

const T1 = '2026-01-01T10:00:00.000Z';
const T2 = '2026-02-02T10:00:00.000Z';

export function describeMarks(label: string, makeBackend: () => Promise<StorageBackend>): void {
  describe(`marks in the sidecar (${label})`, () => {
    let backend: StorageBackend;
    let store: QuKiStore;

    beforeEach(async () => {
      backend = await makeBackend();
      store = new QuKiStore(backend);
    });

    async function create(body = 'hello'): Promise<string> {
      const r = await store.save({ id: null, body });
      if (r.status !== 'saved') throw new Error('unreachable');
      return r.id;
    }

    const metaOf = async (id: string): Promise<Record<string, unknown>> =>
      JSON.parse(await backend.readText(`.meta/${id}.json`)) as Record<string, unknown>;

    const writeMeta = (id: string, value: unknown, dir = '.meta'): Promise<void> =>
      backend.writeTextAtomic(`${dir}/${id}.json`, typeof value === 'string' ? value : JSON.stringify(value));

    it('a QuKi with no marks reads with an empty marks object', async () => {
      const id = await create();
      expect((await store.read(id)).marks).toEqual({});
      expect((await store.list()).find((q) => q.id === id)!.marks).toEqual({});
    });

    it.each([
      ['dogEaredAt', T1],
      ['pinnedAt', T1],
      ['order', 3.5],
      ['sortAt', T1],
      ['sortAtFor', T2],
      ['lockedAt', T1],
      ['lockAllowsChecks', true],
      ['lockAllowsChecks', false],
      ['expiresAt', T2],
      ['caret', 0],
      ['caret', 42],
    ] as const)('%s=%j is written, read back by read() and list(), and cleared', async (name, value) => {
      const id = await create();
      expect(await store.setMarks(id, { [name]: value })).toEqual({ [name]: value });
      expect((await metaOf(id))[name]).toBe(value);
      expect((await store.read(id)).marks).toEqual({ [name]: value });
      expect((await store.list()).find((q) => q.id === id)!.marks).toEqual({ [name]: value });

      expect(await store.clearMarks(id, [name])).toEqual({});
      expect(name in (await metaOf(id))).toBe(false);
    });

    it('a patch changes only the named fields', async () => {
      const id = await create();
      await store.setMarks(id, { pinnedAt: T1, order: 2, caret: 5 });
      await store.setMarks(id, { order: 9, caret: null });
      expect((await store.read(id)).marks).toEqual({ pinnedAt: T1, order: 9 });
    });

    describe('trashExpired (the self-destruct sweep)', () => {
      const NOW = new Date('2026-06-01T12:00:00.000Z');
      const PAST = '2026-06-01T11:59:59.000Z';
      const FUTURE = '2026-06-01T12:00:01.000Z';

      it('moves an expired QuKi to Trash, keeping its other marks and its text, and leaves the rest', async () => {
        const gone = await create('goes');
        const later = await create('stays');
        const plain = await create('plain');
        await store.setMarks(gone, { expiresAt: PAST, pinnedAt: T1 });
        await store.setMarks(later, { expiresAt: FUTURE });

        const result = await store.trashExpired({ now: NOW });

        expect(result.trashedIds).toEqual([gone]);
        expect(result.nextExpiresAt).toBe(FUTURE);
        expect((await store.list()).map((q) => q.id).sort()).toEqual([later, plain].sort());
        const trashed = await store.listTrash();
        expect(trashed).toHaveLength(1);
        expect(trashed[0]!.originalId).toBe(gone);
        expect(trashed[0]!.marks).toEqual({ expiresAt: PAST, pinnedAt: T1 });
        expect((await store.readTrash(trashed[0]!.id)).body).toBe('goes');
      });

      it('treats a time exactly equal to now as passed', async () => {
        const id = await create();
        await store.setMarks(id, { expiresAt: NOW.toISOString() });
        expect((await store.trashExpired({ now: NOW })).trashedIds).toEqual([id]);
      });

      it('leaves a locked QuKi alone and trashes it on the first sweep after it is unlocked', async () => {
        const id = await create();
        await store.setMarks(id, { expiresAt: PAST, lockedAt: T1 });
        const first = await store.trashExpired({ now: NOW });
        expect(first.trashedIds).toEqual([]);
        expect(first.nextExpiresAt).toBe(PAST);
        expect((await store.list()).map((q) => q.id)).toEqual([id]);

        await store.setMarks(id, { lockedAt: null });
        expect((await store.trashExpired({ now: NOW })).trashedIds).toEqual([id]);
      });

      it('skips the ids it is told to skip', async () => {
        const id = await create();
        await store.setMarks(id, { expiresAt: PAST });
        const result = await store.trashExpired({ now: NOW, skipIds: new Set([id]) });
        expect(result.trashedIds).toEqual([]);
        expect((await store.list()).map((q) => q.id)).toEqual([id]);
      });

      it('ignores a QuKi already in Trash and a QuKi with no or a bad expiresAt', async () => {
        const inTrash = await create('t');
        await store.setMarks(inTrash, { expiresAt: PAST });
        await store.moveToTrash(inTrash);
        const none = await create('n');
        const bad = await create('b');
        await writeMeta(bad, { createdAt: T1, expiresAt: 'soon' });

        const result = await store.trashExpired({ now: NOW });

        expect(result).toEqual({ trashedIds: [], nextExpiresAt: null });
        expect((await store.list()).map((q) => q.id).sort()).toEqual([none, bad].sort());
        expect(await store.listTrash()).toHaveLength(1);
      });

      it('never touches the .md file of a QuKi it leaves', async () => {
        const id = await create('keep exactly');
        await store.setMarks(id, { expiresAt: FUTURE });
        await store.trashExpired({ now: NOW });
        expect(await backend.readText(`${id}.md`)).toBe('keep exactly');
      });

      it('restoring a self-destructed QuKi clears expiresAt and keeps the other marks', async () => {
        const id = await create();
        await store.setMarks(id, { expiresAt: PAST, pinnedAt: T1 });
        await store.trashExpired({ now: NOW });
        const [trashed] = await store.listTrash();
        const restored = await store.restore(trashed!.id);
        expect((await store.read(restored.id)).marks).toEqual({ pinnedAt: T1 });
      });
    });

    it('rejects values a mark cannot hold, and unknown marks, without writing', async () => {
      const id = await create();
      await expect(store.setMarks(id, { caret: -1 })).rejects.toThrow(TypeError);
      await expect(store.setMarks(id, { caret: 1.5 })).rejects.toThrow(TypeError);
      await expect(store.setMarks(id, { pinnedAt: 'not a time' })).rejects.toThrow(TypeError);
      await expect(store.setMarks(id, { order: Number.NaN })).rejects.toThrow(TypeError);
      await expect(store.setMarks(id, { lockAllowsChecks: 'yes' as unknown as boolean })).rejects.toThrow(TypeError);
      await expect(store.setMarks(id, { bogus: 1 } as never)).rejects.toThrow(TypeError);
      expect((await metaOf(id)).caret).toBeUndefined();
    });

    it('setMarks on a QuKi that does not exist throws NotFoundError and writes nothing', async () => {
      await expect(store.setMarks('nope', { pinnedAt: T1 })).rejects.toThrow(NotFoundError);
      expect(await backend.exists('.meta/nope.json')).toBe(false);
    });

    it('wrongly typed or bad sidecar values fall back to the default and never hide the QuKi', async () => {
      const id = await create();
      await writeMeta(id, {
        createdAt: T1,
        dogEaredAt: 5,
        pinnedAt: 'garbage',
        order: '3',
        sortAt: {},
        sortAtFor: null,
        lockedAt: true,
        lockAllowsChecks: 'true',
        expiresAt: [],
        caret: -4,
      });
      expect((await store.read(id)).marks).toEqual({});
      expect((await store.list()).map((q) => q.id)).toContain(id);

      await writeMeta(id, { caret: 2.5, order: 7 });
      expect((await store.read(id)).marks).toEqual({ order: 7 });
    });

    it.each([
      ['corrupt JSON', '{not json'],
      ['an array', '[1,2]'],
      ['null', 'null'],
      ['empty', ''],
    ])('a sidecar that is %s loses the marks and nothing else', async (_n, content) => {
      const id = await create('body text');
      await writeMeta(id, content);
      expect((await store.list()).map((q) => q.id)).toContain(id);
      const detail = await store.read(id);
      expect(detail.body).toBe('body text');
      expect(detail.marks).toEqual({});
      expect(await store.setMarks(id, { pinnedAt: T1 })).toEqual({ pinnedAt: T1 });
    });

    it('a missing sidecar gives defaults', async () => {
      const id = await create();
      await backend.remove(`.meta/${id}.json`);
      expect((await store.read(id)).marks).toEqual({});
    });

    it('keeps fields it does not recognise through every write path', async () => {
      const id = await create();
      await writeMeta(id, { createdAt: T1, futureField: { a: [1, 2] }, caret: 'bad' });

      await store.setMarks(id, { pinnedAt: T1 });
      expect(await metaOf(id)).toMatchObject({ futureField: { a: [1, 2] }, caret: 'bad', pinnedAt: T1 });

      await store.clearMarks(id, ['pinnedAt']);
      expect(await metaOf(id)).toMatchObject({ futureField: { a: [1, 2] } });

      const saved = await store.save({ id, body: 'edited', expectedModifiedAt: (await store.read(id)).modifiedAt });
      expect(saved.status).toBe('saved');
      expect(await metaOf(id)).toMatchObject({ futureField: { a: [1, 2] } });

      await store.moveToTrash(id);
      const trashMeta = JSON.parse(await backend.readText(`.trash/.meta/${id}.json`)) as Record<string, unknown>;
      expect(trashMeta).toMatchObject({ futureField: { a: [1, 2] }, originalId: id });
      expect(trashMeta.deletedAt).toBeTruthy();

      const { id: restoredId } = await store.restore(id);
      const restoredMeta = await metaOf(restoredId);
      expect(restoredMeta).toMatchObject({ futureField: { a: [1, 2] }, createdAt: T1 });
      expect('deletedAt' in restoredMeta).toBe(false);
      expect('originalId' in restoredMeta).toBe(false);
    });

    it('stamping a missing deletedAt during the purge sweep keeps unknown fields', async () => {
      const id = await create();
      await store.moveToTrash(id);
      await writeMeta(id, { createdAt: T1, originalId: id, futureField: 7 }, '.trash/.meta');
      await store.purgeExpiredTrash();
      const meta = JSON.parse(await backend.readText(`.trash/.meta/${id}.json`)) as Record<string, unknown>;
      expect(meta.futureField).toBe(7);
      expect(typeof meta.deletedAt).toBe('string');
    });

    it('a trashed QuKi keeps its marks, and restoring brings them back and clears expiresAt', async () => {
      const id = await create();
      const marks = {
        dogEaredAt: T1,
        pinnedAt: T1,
        order: 4,
        sortAt: T1,
        sortAtFor: T2,
        lockedAt: T1,
        lockAllowsChecks: true,
        caret: 3,
      };
      await store.setMarks(id, { ...marks, expiresAt: T2 });

      await store.moveToTrash(id);
      expect(await backend.exists(`.meta/${id}.json`)).toBe(false);
      const trashed = (await store.listTrash()).find((q) => q.id === id)!;
      expect(trashed.marks).toEqual({ ...marks, expiresAt: T2 });
      expect((await store.readTrash(id)).marks).toEqual({ ...marks, expiresAt: T2 });
      expect(trashed.deletedAt).toBeTruthy();

      const restored = await store.restore(id);
      const detail = await store.read(restored.id);
      expect(detail.marks).toEqual(marks);
      expect(detail.createdAt).toBeTruthy();
    });

    it('restoring under a new name (collision) still brings the marks back', async () => {
      const id = await create();
      await store.setMarks(id, { pinnedAt: T1, expiresAt: T2 });
      await store.moveToTrash(id);
      await backend.writeTextAtomic(`${id}.md`, 'someone else took the name');
      const restored = await store.restore(id);
      expect(restored.renamed).toBe(true);
      expect((await store.read(restored.id)).marks).toEqual({ pinnedAt: T1 });
    });

    it('saving text leaves marks intact and does not put marks in the .md file', async () => {
      const id = await create('first');
      await store.setMarks(id, { pinnedAt: T1, order: 1, lockedAt: T2, caret: 2 });
      const before = await store.read(id);
      const saved = await store.save({ id, body: 'second', expectedModifiedAt: before.modifiedAt });
      expect(saved.status).toBe('saved');
      const after = await store.read(id);
      expect(after.marks).toEqual({ pinnedAt: T1, order: 1, lockedAt: T2, caret: 2 });
      expect(after.body).toBe('second');
      expect(await backend.readText(`${id}.md`)).toBe('second');

      const forced = await store.save({ id, body: 'third', expectedModifiedAt: 'stale', force: true });
      expect(forced.status).toBe('saved');
      expect((await store.read(id)).marks).toEqual({ pinnedAt: T1, order: 1, lockedAt: T2, caret: 2 });
    });

    it('changing marks changes neither the file text nor its modification time', async () => {
      const id = await create('same');
      const before = await backend.stat(`${id}.md`);
      await store.setMarks(id, { pinnedAt: T1, caret: 1 });
      await store.clearMarks(id, ['pinnedAt']);
      const after = await backend.stat(`${id}.md`);
      expect(after.mtimeMs).toBe(before.mtimeMs);
      expect(await backend.readText(`${id}.md`)).toBe('same');
    });

    it('createdAt keeps working alongside marks', async () => {
      const id = await create();
      const created = (await store.read(id)).createdAt;
      await store.setMarks(id, { pinnedAt: T1 });
      expect((await store.read(id)).createdAt).toBe(created);
    });

    describe('setMarksMany', () => {
      it('applies each QuKi its own patch and keeps the other fields', async () => {
        const a = await create('a');
        const b = await create('b');
        await store.setMarks(a, { pinnedAt: T1 });
        await store.setMarksMany(new Map([[a, { order: 0 }], [b, { order: 1024 }]]));
        expect((await store.read(a)).marks).toEqual({ pinnedAt: T1, order: 0 });
        expect((await store.read(b)).marks).toEqual({ order: 1024 });
      });

      it('writes nothing when one patch is invalid', async () => {
        const a = await create('a');
        const b = await create('b');
        await expect(store.setMarksMany(new Map([[a, { order: 1 }], [b, { order: Number.NaN }]]))).rejects.toThrow(TypeError);
        expect((await store.read(a)).marks).toEqual({});
      });

      it('still writes the others when one QuKi is gone, then reports it', async () => {
        const a = await create('a');
        await expect(store.setMarksMany(new Map([['gone', { order: 1 }], [a, { order: 2 }]]))).rejects.toThrow(NotFoundError);
        expect((await store.read(a)).marks).toEqual({ order: 2 });
      });

      it('does not touch the files modification time', async () => {
        const a = await create('a');
        const before = (await store.read(a)).modifiedAt;
        await store.setMarksMany(new Map([[a, { order: 3, sortAt: T1, sortAtFor: before }]]));
        expect((await store.read(a)).modifiedAt).toBe(before);
      });
    });

    describe('list order (.quki/ configuration)', () => {
      it('is Newest first when nothing is configured', async () => {
        expect(await store.getListOrder()).toBe('newest');
      });

      it('keeps Manual and reads it back through a fresh store', async () => {
        await store.setListOrder('manual');
        expect(await new QuKiStore(backend).getListOrder()).toBe('manual');
        await store.setListOrder('newest');
        expect(await store.getListOrder()).toBe('newest');
      });

      it('keeps the other fields of the file', async () => {
        await backend.mkdirp('.quki');
        await backend.writeTextAtomic('.quki/book.json', JSON.stringify({ label: 'A', colour: 'red' }));
        await store.setListOrder('manual');
        expect(JSON.parse(await backend.readText('.quki/book.json'))).toEqual({ label: 'A', colour: 'red', listOrder: 'manual' });
      });

      it.each(['not json', '[]', '{"listOrder":"sideways"}', '{"listOrder":3}'])('falls back to Newest first for %s', async (raw) => {
        await backend.mkdirp('.quki');
        await backend.writeTextAtomic('.quki/book.json', raw);
        expect(await store.getListOrder()).toBe('newest');
        const id = await create('still here');
        expect((await store.list()).map((q) => q.id)).toEqual([id]);
      });

      it('never counts .quki/ as a QuKi', async () => {
        await store.setListOrder('manual');
        expect(await store.list()).toEqual([]);
      });
    });
  });
}

describe('listSortTime', () => {
  const mod = '2026-03-03T10:00:00.000Z';

  it('is the modification time when there is no sortAt', () => {
    expect(listSortTime(mod, {})).toBe(mod);
  });

  it('is sortAt while sortAtFor equals the modification time', () => {
    expect(listSortTime(mod, { sortAt: T1, sortAtFor: mod })).toBe(T1);
  });

  it('compares the instants, not the spelling of the time', () => {
    expect(listSortTime(mod, { sortAt: T1, sortAtFor: '2026-03-03T10:00:00Z' })).toBe(T1);
  });

  it('ignores sortAt once the file has changed', () => {
    expect(listSortTime(mod, { sortAt: T1, sortAtFor: T2 })).toBe(mod);
  });

  it('ignores a sortAt with no sortAtFor, and the reverse', () => {
    expect(listSortTime(mod, { sortAt: T1 })).toBe(mod);
    expect(listSortTime(mod, { sortAtFor: mod })).toBe(mod);
  });

  it('ignores unparseable values', () => {
    expect(listSortTime(mod, { sortAt: 'x', sortAtFor: 'x' })).toBe(mod);
  });
});
