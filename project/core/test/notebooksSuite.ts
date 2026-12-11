import { beforeEach, describe, expect, it } from 'vitest';

import {
  NOTEBOOK_COLOURS,
  InvalidNotebookError,
  LockedError,
  NotFoundError,
  QuKiStore,
  type StorageBackend,
} from '../src/index.js';

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const OTHER = new Uint8Array([9, 9, 9]);

export function describeNotebooks(label: string, makeBackend: () => Promise<StorageBackend>): void {
  describe(`notebooks (${label})`, () => {
    let backend: StorageBackend;
    let store: QuKiStore;

    beforeEach(async () => {
      backend = await makeBackend();
      store = new QuKiStore(backend);
    });

    const put = (path: string, text: string): Promise<void> => backend.writeTextAtomic(path, text);
    const mark = (folder: string): Promise<void> => put(`${folder}/.quki/notebook.json`, '{}');
    const ids = async (notebookId: string): Promise<string[]> => (await store.listNotebook(notebookId)).map((q) => q.id).sort();

    async function newIn(notebookId: string, body: string): Promise<string> {
      const r = await (await store.notebook(notebookId)).save({ id: null, body });
      if (r.status !== 'saved') throw new Error('unreachable');
      return r.id;
    }

    describe('a notebook is just a folder (contract Test 3)', () => {
      it('a marked subfolder with .md files and no sidecar lists them as that notebook, nothing else', async () => {
        await put('Work/a.md', 'alpha');
        await put('Work/b.md', 'beta');
        await mark('Work');
        await put('top.md', 'main');

        expect(await ids('Work')).toEqual(['a', 'b']);
        expect((await store.listNotebook('Work'))[0]!.marks).toEqual({});
        expect(await ids('')).toEqual(['top']);
        expect((await store.read('top')).body).toBe('main');
        expect((await (await store.notebook('Work')).read('a')).body).toBe('alpha');
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['', 'Work']);
      });

      it('removing the marker takes its QuKis out of every list and leaves the files untouched', async () => {
        await put('Work/a.md', 'alpha');
        await mark('Work');
        expect((await store.listAll()).map((q) => q.id)).toEqual(['a']);

        await backend.remove('Work/.quki/notebook.json');

        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['']);
        expect(await store.listAll()).toEqual([]);
        await expect(store.notebook('Work')).rejects.toBeInstanceOf(NotFoundError);
        expect(await backend.readText('Work/a.md')).toBe('alpha');
      });

      it('a subfolder without the marker is not a notebook and its files are not listed', async () => {
        await put('Loose/a.md', 'x');
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['']);
        expect(await store.listAll()).toEqual([]);
      });

      it('no list of notebooks is kept: a fresh store over the same folder finds the same notebooks', async () => {
        await store.createNotebook({ folder: 'Work', name: 'Work stuff' });
        const other = new QuKiStore(backend);
        expect(await other.listNotebooks()).toEqual(await store.listNotebooks());
      });
    });

    describe('one level deep', () => {
      it('a marker inside a notebook does not make a nested notebook', async () => {
        await mark('Work');
        await put('Work/Inner/a.md', 'x');
        await mark('Work/Inner');
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['', 'Work']);
        expect(await ids('Work')).toEqual([]);
      });

      it("a notebook's store has no notebook operations", async () => {
        await mark('Work');
        const work = await store.notebook('Work');
        await expect(work.createNotebook({ folder: 'Inner' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(work.listNotebooks()).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(work.notebook('Inner')).rejects.toBeInstanceOf(InvalidNotebookError);
      });

      it.each(['', '.hidden', 'a/b', 'a\\b', 'media', 'Media', 'x.md', 'trailing.', 'a:b', '.quki'])(
        'rejects the folder name %j',
        async (folder) => {
          await expect(store.createNotebook({ folder })).rejects.toBeInstanceOf(InvalidNotebookError);
        },
      );

      it('subfolders other than notebooks, and the structural ones, are never read as QuKis', async () => {
        await put('Loose/a.md', 'x');
        await put('media/b.md', 'y');
        await backend.writeBinaryAtomic('media/pic.png', PNG);
        await put('top.md', 'z');
        expect(await ids('')).toEqual(['top']);
      });
    });

    describe('bad or missing configuration never hides QuKis (rules 6, 7, 21)', () => {
      it.each([
        ['empty', ''],
        ['not JSON', '{nope'],
        ['an array', '[1,2]'],
        ['wrong types', '{"label":5,"colour":[],"name":7,"listOrder":"sideways"}'],
        ['too long a label', '{"label":"ABC"}'],
      ])('a marker that is %s still makes a notebook with its QuKis and defaults', async (_n, text) => {
        await put('Work/a.md', 'alpha');
        await put('Work/.quki/notebook.json', text);
        const notebook = (await store.listNotebooks()).find((b) => b.id === 'Work')!;
        expect(notebook.label).toBe('W');
        expect(notebook.name).toBeNull();
        expect(notebook.listOrder).toBe('newest');
        expect(NOTEBOOK_COLOURS).toContain(notebook.colour);
        expect(await ids('Work')).toEqual(['a']);
      });

      it('a corrupt sidecar in a notebook loses its marks and nothing else', async () => {
        await put('Work/a.md', 'alpha');
        await mark('Work');
        await put('Work/.meta/a.json', '{broken');
        const [item] = await store.listNotebook('Work');
        expect(item!.id).toBe('a');
        expect(item!.marks).toEqual({});
      });
    });

    describe('configuration', () => {
      it('creating notebooks gives the next free letter and the next rainbow colour', async () => {
        const main = (await store.listNotebooks())[0]!;
        expect(main).toMatchObject({ id: '', label: 'A', name: null, colour: NOTEBOOK_COLOURS[0], listOrder: 'newest' });
        const b = await store.createNotebook({ folder: 'Work' });
        const c = await store.createNotebook({ folder: 'Home', name: 'At home' });
        expect(b).toMatchObject({ id: 'Work', label: 'B', name: null, colour: NOTEBOOK_COLOURS[1], listOrder: 'newest' });
        expect(c).toMatchObject({ id: 'Home', label: 'C', name: 'At home', colour: NOTEBOOK_COLOURS[2] });
        expect(JSON.parse(await backend.readText('Work/.quki/notebook.json'))).toMatchObject({ label: 'B', colour: NOTEBOOK_COLOURS[1] });
      });

      it('a label taken by a changed label is skipped, and a given label and colour are used', async () => {
        await store.updateNotebook('', { label: 'B' });
        const b = await store.createNotebook({ folder: 'Work' });
        expect(b.label).toBe('A');
        const c = await store.createNotebook({ folder: 'Two', label: 'ZZ', colour: '#123456' });
        expect(c).toMatchObject({ label: 'ZZ', colour: '#123456' });
      });

      it('rejects bad labels, colours and duplicate or file-taken names', async () => {
        await expect(store.createNotebook({ folder: 'X', label: '' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(store.createNotebook({ folder: 'X', label: 'ABC' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(store.createNotebook({ folder: 'X', colour: '' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await store.createNotebook({ folder: 'Work' });
        await expect(store.createNotebook({ folder: 'Work' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(store.createNotebook({ folder: 'work' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await put('thing', 'a file');
        await expect(store.createNotebook({ folder: 'thing' })).rejects.toBeInstanceOf(InvalidNotebookError);
      });

      it('creating over an existing folder without a marker adopts it and touches no file', async () => {
        await put('Old/a.md', 'alpha');
        await store.createNotebook({ folder: 'Old' });
        expect(await ids('Old')).toEqual(['a']);
        expect(await backend.readText('Old/a.md')).toBe('alpha');
      });

      it('updateNotebook changes the named fields, can clear the name, and keeps fields it does not know', async () => {
        await put('Work/.quki/notebook.json', JSON.stringify({ label: 'W', name: 'Old', future: { a: 1 } }));
        const updated = await store.updateNotebook('Work', { label: 'Q', name: null, colour: '#abcdef', listOrder: 'manual' });
        expect(updated).toMatchObject({ label: 'Q', name: null, colour: '#abcdef', listOrder: 'manual' });
        expect(JSON.parse(await backend.readText('Work/.quki/notebook.json'))).toEqual({
          label: 'Q',
          colour: '#abcdef',
          listOrder: 'manual',
          future: { a: 1 },
        });
        await expect(store.updateNotebook('Work', { label: 'toolong' })).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(store.updateNotebook('Nope', { label: 'N' })).rejects.toBeInstanceOf(NotFoundError);
      });

      it('updateNotebook with one field leaves every other field of the configuration alone', async () => {
        await put('Work/.quki/notebook.json', JSON.stringify({ label: 'W', name: 'Old', colour: '#abcdef', listOrder: 'manual', position: 3 }));
        await store.updateNotebook('Work', { name: 'New' });
        await store.updateNotebook('Work', { position: 1 });
        await store.updateNotebook('Work', { colour: '#123456' });
        expect(JSON.parse(await backend.readText('Work/.quki/notebook.json'))).toEqual({
          label: 'W',
          name: 'New',
          colour: '#123456',
          listOrder: 'manual',
          position: 1,
        });
      });

      it('notebooks are alphabetical, main first, until a position is stored; then the positions decide', async () => {
        await store.createNotebook({ folder: 'Zed' });
        await store.createNotebook({ folder: 'Alpha' });
        expect((await store.listNotebooks()).map((b) => [b.id, b.position])).toEqual([
          ['', null],
          ['Alpha', null],
          ['Zed', null],
        ]);
        await store.updateNotebook('Zed', { position: 0 });
        await store.updateNotebook('', { position: 1 });
        await store.updateNotebook('Alpha', { position: 2 });
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['Zed', '', 'Alpha']);
        await store.createNotebook({ folder: 'Mid' });
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['Zed', '', 'Alpha', 'Mid']);
        expect(JSON.parse(await backend.readText('Zed/.quki/notebook.json')).position).toBe(0);
        await expect(store.updateNotebook('Zed', { position: Number.NaN })).rejects.toBeInstanceOf(InvalidNotebookError);
      });

      it('each notebook has its own list order, and the main folder reuses the same file', async () => {
        await store.createNotebook({ folder: 'Work' });
        const work = await store.notebook('Work');
        await work.setListOrder('manual');
        expect(await work.getListOrder()).toBe('manual');
        expect(await store.getListOrder()).toBe('newest');
        await store.setListOrder('manual');
        await put('.quki/notebook.json', JSON.stringify({ listOrder: 'manual', extra: 1 }));
        await store.setListOrder('newest');
        expect(JSON.parse(await backend.readText('.quki/notebook.json'))).toEqual({ listOrder: 'newest', extra: 1 });
        expect((await store.listNotebooks()).map((b) => b.listOrder)).toEqual(['newest', 'manual']);
      });

      it('a stale handle cannot bring a removed marker back', async () => {
        await store.createNotebook({ folder: 'Work' });
        const work = await store.notebook('Work');
        await store.removeNotebook('Work');
        await expect(work.setListOrder('manual')).rejects.toBeInstanceOf(NotFoundError);
        expect(await backend.exists('Work/.quki/notebook.json')).toBe(false);
      });
    });

    describe('every operation works inside a notebook', () => {
      beforeEach(async () => {
        await store.createNotebook({ folder: 'Work' });
      });

      it('save, read, marks, search, trash, restore and permanent delete use the notebook folder', async () => {
        const work = await store.notebook('Work');
        const id = await newIn('Work', 'find the needle');
        expect(await backend.exists(`Work/${id}.md`)).toBe(true);
        expect(await backend.exists(`${id}.md`)).toBe(false);
        expect(await backend.exists(`Work/.meta/${id}.json`)).toBe(true);

        const read = await work.read(id);
        const saved = await work.save({ id, body: 'find the needle twice', expectedModifiedAt: read.modifiedAt });
        expect(saved.status).toBe('saved');

        await work.setMarks(id, { pinnedAt: '2026-01-01T00:00:00.000Z' });
        expect((await work.read(id)).marks.pinnedAt).toBe('2026-01-01T00:00:00.000Z');
        expect((await work.search('needle')).map((q) => q.id)).toEqual([id]);
        expect(await store.search('needle')).toEqual([]);
        expect((await store.searchAll('needle')).map((m) => [m.item.notebookId, m.item.id])).toEqual([['Work', id]]);

        await work.moveToTrash(id);
        expect(await backend.exists(`Work/.trash/${id}.md`)).toBe(true);
        expect(await backend.exists(`Work/.trash/.meta/${id}.json`)).toBe(true);
        expect((await work.listTrash()).map((q) => q.id)).toEqual([id]);
        expect(await store.listTrash()).toEqual([]);

        expect(await work.restore(id)).toEqual({ id, renamed: false });
        expect((await work.read(id)).marks.pinnedAt).toBe('2026-01-01T00:00:00.000Z');

        await work.moveToTrash(id);
        await work.permanentlyDelete(id);
        expect(await backend.exists(`Work/.trash/${id}.md`)).toBe(false);
      });

      it('images go to the notebook media/, are linked relatively, and orphan cleanup stays in that notebook', async () => {
        const work = await store.notebook('Work');
        const img = await work.writeImage(PNG, 'png');
        expect(img.relativePath).toMatch(/^media\/.+\.png$/);
        expect(await backend.exists(`Work/${img.relativePath}`)).toBe(true);
        expect(await backend.exists(img.relativePath)).toBe(false);

        const mainImg = await store.writeImage(PNG, 'png');
        const id = await newIn('Work', `![x](${img.relativePath})`);
        await work.moveToTrash(id);
        await work.permanentlyDelete(id);
        expect(await backend.exists(`Work/${img.relativePath}`)).toBe(false);
        expect(await backend.exists(mainImg.relativePath)).toBe(true);
      });

      it('an image still linked by a trashed QuKi of the same notebook is kept', async () => {
        const work = await store.notebook('Work');
        const img = await work.writeImage(PNG, 'png');
        const a = await newIn('Work', `![x](${img.relativePath})`);
        const b = await newIn('Work', `![x](${img.relativePath})`);
        await work.moveToTrash(a);
        await work.moveToTrash(b);
        await work.permanentlyDelete(a);
        expect(await backend.exists(`Work/${img.relativePath}`)).toBe(true);
      });

      it('the self-destruct sweep and trash purge run over every notebook', async () => {
        const work = await store.notebook('Work');
        const inWork = await newIn('Work', 'w');
        const inMain = await newIn('', 'm');
        const past = '2026-01-01T00:00:00.000Z';
        await work.setMarks(inWork, { expiresAt: past });
        await store.setMarks(inMain, { expiresAt: past });

        const swept = await store.trashExpiredAll({ now: new Date('2026-06-01T00:00:00.000Z') });
        expect(swept.trashed.map((t) => `${t.notebookId}:${t.id}`).sort()).toEqual([`:${inMain}`, `Work:${inWork}`].sort());
        expect(await store.listAll()).toEqual([]);

        const purged = await store.purgeExpiredTrashAll({ now: new Date('2099-01-01T00:00:00.000Z') });
        expect(purged.purged).toHaveLength(2);
        expect(await backend.exists(`Work/.trash/${inWork}.md`)).toBe(false);
      });

      it('the media sweep covers each notebook and keeps what its own QuKis link', async () => {
        const work = await store.notebook('Work');
        const kept = await work.writeImage(PNG, 'png');
        const dropped = await work.writeImage(OTHER, 'png');
        await newIn('Work', `![x](${kept.relativePath})`);
        const result = await store.sweepOrphanedImagesAll();
        expect(result.removedCount).toBe(1);
        expect(await backend.exists(`Work/${kept.relativePath}`)).toBe(true);
        expect(await backend.exists(`Work/${dropped.relativePath}`)).toBe(false);
      });
    });

    describe('listing every notebook at once', () => {
      it('listAll tags each QuKi with its notebook, newest first, and listNotebook stays inside one notebook', async () => {
        await store.createNotebook({ folder: 'Work' });
        await store.createNotebook({ folder: 'Home' });
        const m = await newIn('', 'main');
        const w = await newIn('Work', 'work');
        const h = await newIn('Home', 'home');
        const all = await store.listAll();
        expect(all.map((q) => [q.notebookId, q.id]).sort()).toEqual(
          [
            ['', m],
            ['Work', w],
            ['Home', h],
          ].sort(),
        );
        const times = all.map((q) => q.modifiedAt);
        expect(times).toEqual([...times].sort().reverse());
        expect(await ids('Work')).toEqual([w]);
        expect(await ids('')).toEqual([m]);
        expect((await store.list()).map((q) => q.id)).toEqual([m]);
      });
    });

    describe('moving to another notebook (rule 31)', () => {
      beforeEach(async () => {
        await store.createNotebook({ folder: 'Work' });
      });

      it('moves the file and sidecar, keeps marks except order and sortAt/sortAtFor, keeps text and mtime', async () => {
        const id = await newIn('', 'hello');
        await store.setMarks(id, {
          pinnedAt: '2026-01-01T00:00:00.000Z',
          dogEaredAt: '2026-01-02T00:00:00.000Z',
          caret: 3,
          expiresAt: '2099-01-01T00:00:00.000Z',
          order: 4,
          sortAt: '2026-01-03T00:00:00.000Z',
          sortAtFor: '2026-01-03T00:00:00.000Z',
        });
        await updateRaw(`.meta/${id}.json`, { future: 'kept' });
        const before = await store.read(id);

        expect(await store.moveToNotebook(id, '', 'Work')).toEqual({ id, renamed: false });

        expect(await backend.exists(`${id}.md`)).toBe(false);
        expect(await backend.exists(`.meta/${id}.json`)).toBe(false);
        const work = await store.notebook('Work');
        const after = await work.read(id);
        expect(after.body).toBe('hello');
        expect(after.createdAt).toBe(before.createdAt);
        expect(after.modifiedAt).toBe(before.modifiedAt);
        expect(after.marks).toEqual({
          pinnedAt: '2026-01-01T00:00:00.000Z',
          dogEaredAt: '2026-01-02T00:00:00.000Z',
          caret: 3,
          expiresAt: '2099-01-01T00:00:00.000Z',
        });
        expect(JSON.parse(await backend.readText(`Work/.meta/${id}.json`)).future).toBe('kept');
      });

      async function updateRaw(path: string, extra: Record<string, unknown>): Promise<void> {
        const raw = JSON.parse(await backend.readText(path)) as Record<string, unknown>;
        await put(path, JSON.stringify({ ...raw, ...extra }));
      }

      it('a name taken in the target gets a new name', async () => {
        await put('same.md', 'from main');
        await put('Work/same.md', 'already there');
        const result = await store.moveToNotebook('same', '', 'Work');
        expect(result).toEqual({ id: 'same (2)', renamed: true });
        expect(await backend.readText('Work/same.md')).toBe('already there');
        expect(await backend.readText('Work/same (2).md')).toBe('from main');
      });

      it('a file with no sidecar moves too, and a notebook can move to the main folder', async () => {
        await put('Work/plain.md', 'plain');
        const result = await store.moveToNotebook('plain', 'Work', '');
        expect(result.id).toBe('plain');
        expect((await store.read('plain')).body).toBe('plain');
        expect(await backend.exists('Work/plain.md')).toBe(false);
      });

      it('copies linked images to the target media/ and removes those the old notebook no longer uses', async () => {
        const img = await store.writeImage(PNG, 'png');
        const shared = await store.writeImage(OTHER, 'png');
        const a = await newIn('', `![a](${img.relativePath}) ![s](${shared.relativePath})`);
        await newIn('', `![s](${shared.relativePath})`);

        await store.moveToNotebook(a, '', 'Work');

        expect([...(await backend.readBinary(`Work/${img.relativePath}`))]).toEqual([...PNG]);
        expect([...(await backend.readBinary(`Work/${shared.relativePath}`))]).toEqual([...OTHER]);
        expect(await backend.exists(img.relativePath)).toBe(false);
        expect(await backend.exists(shared.relativePath)).toBe(true);
      });

      it('the old images stay when the setting says not to delete them', async () => {
        const img = await store.writeImage(PNG, 'png');
        const a = await newIn('', `![a](${img.relativePath})`);
        await store.moveToNotebook(a, '', 'Work', { deleteOrphanedImages: false });
        expect(await backend.exists(img.relativePath)).toBe(true);
        expect(await backend.exists(`Work/${img.relativePath}`)).toBe(true);
      });

      it('an image name already in the target with other bytes stops the move before anything changes', async () => {
        const img = await store.writeImage(PNG, 'png');
        await backend.writeBinaryAtomic(`Work/${img.relativePath}`, OTHER);
        const a = await newIn('', `![a](${img.relativePath})`);
        await expect(store.moveToNotebook(a, '', 'Work')).rejects.toThrow();
        expect(await backend.exists(`${a}.md`)).toBe(true);
        expect([...(await backend.readBinary(`Work/${img.relativePath}`))]).toEqual([...OTHER]);
      });

      it('the .md text is never rewritten', async () => {
        const img = await store.writeImage(PNG, 'png');
        const body = `![a](${img.relativePath})\n\nunchanged`;
        const a = await newIn('', body);
        await store.moveToNotebook(a, '', 'Work');
        expect(await backend.readText(`Work/${a}.md`)).toBe(body);
      });

      it('a locked QuKi cannot be moved, and nothing changes', async () => {
        const id = await newIn('', 'locked');
        await store.setMarks(id, { lockedAt: '2026-01-01T00:00:00.000Z' });
        await expect(store.moveToNotebook(id, '', 'Work')).rejects.toBeInstanceOf(LockedError);
        expect(await backend.exists(`${id}.md`)).toBe(true);
        expect(await ids('Work')).toEqual([]);
      });

      it('rejects a missing QuKi, a missing notebook and moving within one notebook', async () => {
        const id = await newIn('', 'x');
        await expect(store.moveToNotebook('nope', '', 'Work')).rejects.toBeInstanceOf(NotFoundError);
        await expect(store.moveToNotebook(id, '', 'Ghost')).rejects.toBeInstanceOf(NotFoundError);
        await expect(store.moveToNotebook(id, '', '')).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(store.moveToNotebook('../x', '', 'Work')).rejects.toThrow();
      });
    });

    describe('copying to another notebook (rule 31)', () => {
      beforeEach(async () => {
        await store.createNotebook({ folder: 'Work' });
      });

      it('makes a new QuKi with a new name, the same text and no marks, and leaves the original alone', async () => {
        const id = await newIn('', 'hello');
        await store.setMarks(id, { pinnedAt: '2026-01-01T00:00:00.000Z', order: 2, caret: 1 });
        const before = await store.read(id);

        const copy = await store.copyToNotebook(id, '', 'Work');

        expect(copy.id).not.toBe(id);
        const made = await (await store.notebook('Work')).read(copy.id);
        expect(made.body).toBe('hello');
        expect(made.marks).toEqual({});
        expect(await store.read(id)).toEqual(before);
      });

      it('can copy a locked QuKi', async () => {
        const id = await newIn('', 'locked');
        await store.setMarks(id, { lockedAt: '2026-01-01T00:00:00.000Z' });
        const copy = await store.copyToNotebook(id, '', 'Work');
        expect((await (await store.notebook('Work')).read(copy.id)).marks).toEqual({});
        expect((await store.read(id)).marks.lockedAt).toBeDefined();
      });

      it('copies the linked images and keeps the originals', async () => {
        const img = await store.writeImage(PNG, 'png');
        const id = await newIn('', `![a](${img.relativePath})`);
        const copy = await store.copyToNotebook(id, '', 'Work');
        expect([...(await backend.readBinary(`Work/${img.relativePath}`))]).toEqual([...PNG]);
        expect(await backend.exists(img.relativePath)).toBe(true);
        expect(await backend.readText(`Work/${copy.id}.md`)).toBe(`![a](${img.relativePath})`);
      });

      it('an image name already in the target with identical bytes is fine', async () => {
        const img = await store.writeImage(PNG, 'png');
        await backend.writeBinaryAtomic(`Work/${img.relativePath}`, PNG);
        const id = await newIn('', `![a](${img.relativePath})`);
        await expect(store.copyToNotebook(id, '', 'Work')).resolves.toBeDefined();
      });
    });

    describe('removing a notebook', () => {
      beforeEach(async () => {
        await store.createNotebook({ folder: 'Work' });
      });

      it('just removes the marker: the QuKis leave the list and every file stays', async () => {
        const id = await newIn('Work', 'keep me');
        expect(await store.removeNotebook('Work')).toEqual({ moved: [] });
        expect(await backend.exists('Work/.quki/notebook.json')).toBe(false);
        expect(await backend.readText(`Work/${id}.md`)).toBe('keep me');
        expect(await store.listAll()).toEqual([]);
      });

      it('can move the QuKis, marks and images into the main folder first, renaming clashes', async () => {
        const work = await store.notebook('Work');
        const img = await work.writeImage(PNG, 'png');
        const id = await newIn('Work', `![a](${img.relativePath})`);
        await work.setMarks(id, { pinnedAt: '2026-01-01T00:00:00.000Z' });
        await put('Work/clash.md', 'from work');
        await put('clash.md', 'in main');

        const { moved } = await store.removeNotebook('Work', { moveQuKisToMain: true });

        expect(moved.map((m) => m.from).sort()).toEqual([id, 'clash'].sort());
        expect(moved.find((m) => m.from === 'clash')!.to).toBe('clash (2)');
        expect((await store.read(id)).marks.pinnedAt).toBe('2026-01-01T00:00:00.000Z');
        expect(await backend.exists(img.relativePath)).toBe(true);
        expect(await backend.readText('clash.md')).toBe('in main');
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['']);
      });

      it('a locked QuKi stops the move before any QuKi moves and the marker stays', async () => {
        const free = await newIn('Work', 'free');
        const locked = await newIn('Work', 'locked');
        await (await store.notebook('Work')).setMarks(locked, { lockedAt: '2026-01-01T00:00:00.000Z' });
        await expect(store.removeNotebook('Work', { moveQuKisToMain: true })).rejects.toBeInstanceOf(LockedError);
        expect(await backend.exists(`Work/${free}.md`)).toBe(true);
        expect((await store.listNotebooks()).map((b) => b.id)).toEqual(['', 'Work']);
      });

      it('the main folder cannot be removed, and a missing notebook is NotFound', async () => {
        await expect(store.removeNotebook('')).rejects.toBeInstanceOf(InvalidNotebookError);
        await expect(store.removeNotebook('Ghost')).rejects.toBeInstanceOf(NotFoundError);
      });
    });
  });
}
