import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { QuKiStore } from 'quki-core';
import { NodeFsBackend } from 'quki-core/node';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const serverPath = fileURLToPath(new URL('../dist/server.js', import.meta.url));

describe('quki-mcp with notebooks, marks, locks and self-destruct', () => {
  let dir: string;
  let client: Client;
  let store: QuKiStore;

  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(tmpdir(), 'quki-mcp-notebooks-'));
    store = new QuKiStore(new NodeFsBackend(dir));
    client = new Client({ name: 'quki-mcp-test-client', version: '0.0.0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverPath, dir] }));
  });

  afterEach(async () => {
    await client.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });

  async function call(name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; data: any; text: string }> {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as Array<{ text: string }>)[0]?.text ?? '';
    return { isError: Boolean(r.isError), data: r.structuredContent, text };
  }

  const create = async (body: string, notebook?: string): Promise<string> => {
    const r = await call('quki_save', { body, ...(notebook ? { notebook } : {}) });
    expect(r.isError).toBe(false);
    return r.data.id as string;
  };

  it('lists the notebook, mark, move and copy tools', async () => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'quki_set_marks',
        'quki_list_notebooks',
        'quki_create_notebook',
        'quki_update_notebook',
        'quki_remove_notebook',
        'quki_move',
        'quki_copy',
      ]),
    );
  });

  it('manages notebooks: create, list, update, remove', async () => {
    const created = await call('quki_create_notebook', { folder: 'Work', name: 'Work stuff', listOrder: 'manual' });
    expect(created.data).toMatchObject({ id: 'Work', name: 'Work stuff', listOrder: 'manual' });
    expect((await call('quki_list_notebooks')).data.notebooks.map((b: { id: string }) => b.id)).toEqual(['', 'Work']);
    expect((await call('quki_update_notebook', { notebook: 'Work', label: 'Q', name: null })).data).toMatchObject({ label: 'Q', name: null });
    const id = await create('x', 'Work');
    const removed = await call('quki_remove_notebook', { notebook: 'Work', moveQuKisToMain: true });
    expect(removed.data.moved).toHaveLength(1);
    expect((await call('quki_list_active')).data.qukis.map((q: { id: string }) => q.id)).toEqual([removed.data.moved[0].to]);
    expect(id).toBeTruthy();
  });

  it('lists, reads, searches, edits, trashes and restores QuKis in any notebook, reporting the notebook', async () => {
    await call('quki_create_notebook', { folder: 'Work', label: 'W' });
    const main = await create('alpha main');
    const work = await create('alpha work', 'Work');

    const listed = (await call('quki_list_active')).data.qukis as Array<{ id: string; notebookId: string; notebookLabel: string }>;
    expect(listed.map((q) => [q.id, q.notebookId, q.notebookLabel]).sort()).toEqual(
      [
        [main, '', 'A'],
        [work, 'Work', 'W'],
      ].sort(),
    );
    expect((await call('quki_list_active', { notebook: 'Work' })).data.qukis).toHaveLength(1);
    expect((await call('quki_search', { query: 'alpha' })).data.results).toHaveLength(2);
    expect((await call('quki_search', { query: 'alpha', notebook: 'main' })).data.results.map((q: { id: string }) => q.id)).toEqual([main]);

    const read = (await call('quki_read', { id: work })).data;
    expect(read).toMatchObject({ body: 'alpha work', notebookId: 'Work', locked: false });
    const saved = await call('quki_save', { id: work, body: 'edited', expectedModifiedAt: read.modifiedAt });
    expect(saved.data).toMatchObject({ status: 'saved', notebookId: 'Work' });
    expect((await call('quki_trash', { id: work })).data).toMatchObject({ status: 'trashed', notebookId: 'Work' });
    expect((await call('quki_list_trash')).data.qukis.map((q: { id: string; notebookId: string }) => [q.id, q.notebookId])).toEqual([[work, 'Work']]);
    expect((await call('quki_read_trash', { id: work })).data.body).toBe('edited');
    expect((await call('quki_restore', { id: work })).data).toMatchObject({ status: 'restored', notebookId: 'Work' });
    await call('quki_trash', { id: work });
    expect((await call('quki_delete', { id: work })).data).toMatchObject({ status: 'deleted', notebookId: 'Work' });
    expect((await call('quki_empty_trash')).isError).toBe(true);
    expect((await call('quki_empty_trash', { allNotebooks: true })).data).toEqual({ deletedCount: 0 });
  });

  it('moves and copies between notebooks and exports every notebook', async () => {
    await call('quki_create_notebook', { folder: 'Work' });
    const id = await create('text');
    const moved = await call('quki_move', { id, toNotebook: 'Work' });
    expect(moved.data).toMatchObject({ fromNotebook: '', toNotebook: 'Work' });
    const copy = await call('quki_copy', { id: moved.data.id, toNotebook: 'main' });
    expect(copy.data).toMatchObject({ fromNotebook: 'Work', toNotebook: '' });
    const out = path.join(dir, '..', `quki-mcp-export-${Date.now()}.tar.gz`);
    const exported = await call('quki_export', { outputPath: out });
    await fsp.rm(out, { force: true });
    expect(exported.data.activeCount).toBe(2);
  });

  it('sets and clears marks, shows them on read, orders the list, and keeps unknown sidecar fields', async () => {
    const a = await create('a');
    await create('b');
    const meta = path.join(dir, '.meta', `${a}.json`);
    await fsp.writeFile(meta, JSON.stringify({ ...JSON.parse(await fsp.readFile(meta, 'utf8')), future: 7 }));
    const set = await call('quki_set_marks', { id: a, dogEar: true, pin: true, selfDestruct: '3d', order: 4 });
    expect(Object.keys(set.data.marks).sort()).toEqual(['dogEaredAt', 'expiresAt', 'order', 'pinnedAt']);
    expect((await call('quki_list_active')).data.qukis[0].id).toBe(a);
    expect((await call('quki_read', { id: a })).data.marks).toHaveProperty('pinnedAt');
    const cleared = await call('quki_set_marks', { id: a, dogEar: false, pin: false, selfDestruct: 'never', order: null });
    expect(cleared.data.marks).toEqual({});
    expect(JSON.parse(await fsp.readFile(meta, 'utf8')).future).toBe(7);
    expect((await call('quki_set_marks', { id: a, selfDestruct: 'soon' })).isError).toBe(true);
  });

  it('lists a Manual notebook in its manual order', async () => {
    await call('quki_create_notebook', { folder: 'Work', listOrder: 'manual' });
    const x = await create('x', 'Work');
    const y = await create('y', 'Work');
    await call('quki_set_marks', { id: x, order: 2 });
    await call('quki_set_marks', { id: y, order: 1 });
    expect((await call('quki_list_active', { notebook: 'Work' })).data.qukis.map((q: { id: string }) => q.id)).toEqual([y, x]);
  });

  it('refuses to edit, trash or move a locked QuKi, allows copy, and unlocks only on request', async () => {
    await call('quki_create_notebook', { folder: 'Work' });
    const id = await create('keep', 'Work');
    expect((await call('quki_set_marks', { id, lock: true })).data.locked).toBe(true);
    const modifiedAt = (await call('quki_read', { id })).data.modifiedAt;

    const edit = await call('quki_save', { id, body: 'changed', expectedModifiedAt: modifiedAt });
    expect(edit.isError).toBe(true);
    expect(edit.text).toMatch(/locked/);
    expect(edit.text).toMatch(/quki_set_marks/);
    expect((await call('quki_trash', { id })).isError).toBe(true);
    expect((await call('quki_move', { id, toNotebook: 'main' })).isError).toBe(true);
    expect(await fsp.readFile(path.join(dir, 'Work', `${id}.md`), 'utf8')).toBe('keep');
    expect((await call('quki_copy', { id, toNotebook: 'main' })).isError).toBe(false);

    expect((await call('quki_set_marks', { id, lock: false })).data.locked).toBe(false);
    const modified = (await call('quki_read', { id })).data.modifiedAt;
    expect((await call('quki_save', { id, body: 'changed', expectedModifiedAt: modified })).isError).toBe(false);
  });

  it('sends expired QuKis to Trash at the start of any tool call, a locked one too', async () => {
    await call('quki_create_notebook', { folder: 'Work' });
    const a = await create('a');
    const b = await create('b', 'Work');
    const c = await create('c');
    const past = new Date(Date.now() - 1000).toISOString();
    await store.setMarks(a, { expiresAt: past });
    await (await store.notebook('Work')).setMarks(b, { expiresAt: past, lockedAt: past });
    expect((await call('quki_read', { id: a })).isError).toBe(true);
    expect((await call('quki_list_active')).data.qukis.map((q: { id: string }) => q.id)).toEqual([c]);
    expect((await call('quki_list_trash')).data.qukis.map((q: { id: string }) => q.id).sort()).toEqual([a, b].sort());
  });

  it('round-trips with the store: a QuKi made by the MCP server has no marks, and app marks survive an MCP edit', async () => {
    const id = await create('from mcp');
    expect((await store.read(id)).marks).toEqual({});
    await store.setMarks(id, { dogEaredAt: new Date().toISOString(), caret: 3 });
    const before = (await store.read(id)).marks;
    const read = await store.read(id);
    expect((await call('quki_save', { id, body: 'edited', expectedModifiedAt: read.modifiedAt })).isError).toBe(false);
    expect((await store.read(id)).marks).toEqual(before);
  });
});
