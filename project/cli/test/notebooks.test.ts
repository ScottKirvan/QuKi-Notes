import { spawnSync } from 'node:child_process';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { QuKiStore } from 'quki-core';
import { NodeFsBackend } from 'quki-core/node';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cliPath = fileURLToPath(new URL('../dist/main.js', import.meta.url));

interface RunResult {
  status: number | null;
  json: any;
  stderr: string;
}

function run(dir: string, args: string[], stdin?: string): RunResult {
  const result = spawnSync(process.execPath, [cliPath, '--dir', dir, ...args], { input: stdin, encoding: 'utf8' });
  let json: any;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = undefined;
  }
  return { status: result.status, json, stderr: result.stderr };
}

describe('quki CLI with notebooks, marks, locks and self-destruct', () => {
  let dir: string;
  let store: QuKiStore;

  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(tmpdir(), 'quki-cli-notebooks-'));
    store = new QuKiStore(new NodeFsBackend(dir));
  });
  afterEach(() => fsp.rm(dir, { recursive: true, force: true }));

  const create = (body: string, notebook?: string): string => {
    const r = run(dir, ['save', '--stdin', ...(notebook ? ['--notebook', notebook] : [])], body);
    expect(r.status).toBe(0);
    return r.json.id as string;
  };

  it('manages notebooks: create, list, update, remove', () => {
    const created = run(dir, ['notebook-create', 'Work', '--name', 'Work stuff', '--list-order', 'manual']);
    expect(created.status).toBe(0);
    expect(created.json).toMatchObject({ id: 'Work', name: 'Work stuff', listOrder: 'manual' });
    const notebooks = run(dir, ['notebooks']).json as Array<{ id: string; label: string; colour: string; name: string | null }>;
    expect(notebooks.map((b) => b.id)).toEqual(['', 'Work']);
    expect(notebooks[1]).toMatchObject({ label: expect.any(String), colour: expect.any(String) });
    const updated = run(dir, ['notebook-update', 'Work', '--label', 'Q', '--name', '']);
    expect(updated.json).toMatchObject({ label: 'Q', name: null });
    const id = create('hello', 'Work');
    const removed = run(dir, ['notebook-remove', 'Work', '--move-to-main']);
    expect(removed.status).toBe(0);
    expect(removed.json.moved).toHaveLength(1);
    expect((run(dir, ['list']).json as Array<{ id: string }>).map((q) => q.id)).toEqual([removed.json.moved[0].to]);
    expect(run(dir, ['notebooks']).json).toHaveLength(1);
    expect(id).toBeTruthy();
  });

  it('lists, reads, searches, edits, trashes and restores QuKis in any notebook, reporting the notebook', () => {
    run(dir, ['notebook-create', 'Work', '--label', 'W']);
    const main = create('alpha main');
    const work = create('alpha work', 'Work');

    const listed = run(dir, ['list']).json as Array<{ id: string; notebookId: string; notebookLabel: string }>;
    expect(listed.map((q) => [q.id, q.notebookId, q.notebookLabel]).sort()).toEqual(
      [
        [main, '', 'A'],
        [work, 'Work', 'W'],
      ].sort(),
    );
    expect((run(dir, ['list', '--notebook', 'Work']).json as unknown[]).length).toBe(1);
    expect((run(dir, ['search', 'alpha']).json as unknown[]).length).toBe(2);
    expect((run(dir, ['search', 'alpha', '--notebook', 'main']).json as Array<{ id: string }>).map((q) => q.id)).toEqual([main]);

    const read = run(dir, ['read', work]).json;
    expect(read).toMatchObject({ body: 'alpha work', notebookId: 'Work', locked: false });
    const edit = run(dir, ['save', '--id', work, '--stdin', '--expected-modified-at', read.modifiedAt], 'edited');
    expect(edit.json).toMatchObject({ status: 'saved', notebookId: 'Work' });
    expect(run(dir, ['trash', work]).json).toMatchObject({ status: 'trashed', notebookId: 'Work' });
    expect((run(dir, ['list', '--trash']).json as Array<{ id: string; notebookId: string }>).map((q) => [q.id, q.notebookId])).toEqual([
      [work, 'Work'],
    ]);
    expect(run(dir, ['read', work, '--trash']).json.body).toBe('edited');
    expect(run(dir, ['restore', work]).json).toMatchObject({ status: 'restored', notebookId: 'Work' });
    run(dir, ['trash', work]);
    expect(run(dir, ['delete', work]).json).toMatchObject({ status: 'deleted', notebookId: 'Work' });
    expect(run(dir, ['empty-trash']).status).toBe(1);
    expect(run(dir, ['empty-trash', '--all-notebooks']).json).toEqual({ deletedCount: 0 });
  });

  it('moves and copies between notebooks, and export covers notebooks', async () => {
    run(dir, ['notebook-create', 'Work']);
    const id = create('text');
    const moved = run(dir, ['move', id, '--to', 'Work']);
    expect(moved.json).toMatchObject({ fromNotebook: '', toNotebook: 'Work' });
    const copy = run(dir, ['copy', moved.json.id, '--to', 'main']);
    expect(copy.json).toMatchObject({ fromNotebook: 'Work', toNotebook: '' });
    expect(run(dir, ['move', id, '--to', 'Nowhere']).status).toBe(1);
    const out = path.join(dir, '..', `quki-cli-export-${Date.now()}.tar.gz`);
    const exported = run(dir, ['export', out]);
    await fsp.rm(out, { force: true });
    expect(exported.json.activeCount).toBe(2);
  });

  it('sets and clears marks, shows them on read, orders the list, and keeps unknown sidecar fields', async () => {
    const a = create('a');
    const b = create('b');
    const meta = path.join(dir, '.meta', `${a}.json`);
    await fsp.writeFile(meta, JSON.stringify({ ...JSON.parse(await fsp.readFile(meta, 'utf8')), future: 7 }));
    const set = run(dir, ['set-marks', a, '--dog-ear', 'on', '--pin', 'on', '--self-destruct', '3d', '--order', '4']);
    expect(set.status).toBe(0);
    expect(Object.keys(set.json.marks).sort()).toEqual(['dogEaredAt', 'expiresAt', 'order', 'pinnedAt']);
    expect((run(dir, ['list']).json as Array<{ id: string }>)[0]!.id).toBe(a);
    expect((run(dir, ['read', a]).json.marks as object)).toHaveProperty('pinnedAt');
    const cleared = run(dir, ['set-marks', a, '--dog-ear', 'off', '--pin', 'off', '--self-destruct', 'never', '--order', 'none']);
    expect(cleared.json.marks).toEqual({});
    expect(JSON.parse(await fsp.readFile(meta, 'utf8')).future).toBe(7);
    expect(run(dir, ['set-marks', a]).status).toBe(1);
    expect(run(dir, ['set-marks', a, '--self-destruct', 'soon']).status).toBe(1);
    expect(b).toBeTruthy();
  });

  it('lists a Manual notebook in its manual order', () => {
    run(dir, ['notebook-create', 'Work', '--list-order', 'manual']);
    const x = create('x', 'Work');
    const y = create('y', 'Work');
    run(dir, ['set-marks', x, '--order', '2']);
    run(dir, ['set-marks', y, '--order', '1']);
    expect((run(dir, ['list', '--notebook', 'Work']).json as Array<{ id: string }>).map((q) => q.id)).toEqual([y, x]);
  });

  it('refuses to edit, trash or move a locked QuKi, allows copy, and unlocks only on request', async () => {
    run(dir, ['notebook-create', 'Work']);
    const id = create('keep', 'Work');
    const locked = run(dir, ['set-marks', id, '--lock', 'on']);
    expect(locked.json.locked).toBe(true);
    const modifiedAt = run(dir, ['read', id]).json.modifiedAt as string;

    const edit = run(dir, ['save', '--id', id, '--stdin', '--expected-modified-at', modifiedAt], 'changed');
    expect(edit.status).toBe(1);
    expect(edit.stderr).toMatch(/locked/);
    expect(run(dir, ['trash', id]).status).toBe(1);
    expect(run(dir, ['move', id, '--to', 'main']).status).toBe(1);
    expect(await fsp.readFile(path.join(dir, 'Work', `${id}.md`), 'utf8')).toBe('keep');
    expect(run(dir, ['copy', id, '--to', 'main']).status).toBe(0);

    expect(run(dir, ['set-marks', id, '--lock', 'off']).json.locked).toBe(false);
    const modified = run(dir, ['read', id]).json.modifiedAt;
    expect(run(dir, ['save', '--id', id, '--stdin', '--expected-modified-at', modified], 'changed').status).toBe(0);
  });

  it('sends expired QuKis to Trash at the start of any command, a locked one too', async () => {
    run(dir, ['notebook-create', 'Work']);
    const a = create('a');
    const b = create('b', 'Work');
    const c = create('c');
    const past = new Date(Date.now() - 1000).toISOString();
    await store.setMarks(a, { expiresAt: past });
    await (await store.notebook('Work')).setMarks(b, { expiresAt: past, lockedAt: past });
    const listed = run(dir, ['list']);
    expect((listed.json as Array<{ id: string }>).map((q) => q.id)).toEqual([c]);
    expect(listed.stderr).toMatch(/Self-destructed 2/);
    expect((run(dir, ['list', '--trash']).json as Array<{ id: string }>).map((q) => q.id).sort()).toEqual([a, b].sort());
    expect(run(dir, ['read', a]).status).toBe(1);
  });

  it('round-trips with the store: a QuKi made by the CLI has no marks, and app marks survive a CLI edit', async () => {
    const id = create('from cli');
    expect((await store.read(id)).marks).toEqual({});
    await store.setMarks(id, { dogEaredAt: new Date().toISOString(), caret: 3 });
    const before = (await store.read(id)).marks;
    const read = await store.read(id);
    expect(run(dir, ['save', '--id', id, '--stdin', '--expected-modified-at', read.modifiedAt], 'edited').status).toBe(0);
    expect((await store.read(id)).marks).toEqual(before);
  });
});
