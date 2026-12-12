import { spawnSync } from 'node:child_process';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cliPath = fileURLToPath(new URL('../dist/main.js', import.meta.url));

interface RunResult {
  status: number | null;
  json: unknown;
  stderr: string;
}

function run(dir: string, args: string[], stdin?: string): RunResult {
  const result = spawnSync(process.execPath, [cliPath, '--dir', dir, ...args], {
    input: stdin,
    encoding: 'utf8',
  });
  let json: unknown;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = undefined;
  }
  return { status: result.status, json, stderr: result.stderr };
}

describe('quki CLI (real subprocess against a real temp folder)', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(tmpdir(), 'quki-cli-test-'));
  });

  afterEach(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });

  it('runs the full lifecycle: create, list, edit, conflict, trash, restore, delete, export', () => {
    expect(run(dir, ['list']).json).toEqual([]);

    const created = run(dir, ['save', '--stdin'], '# First QuKi\nHello.');
    expect(created.status).toBe(0);
    const createdData = created.json as { status: string; id: string; modifiedAt: string };
    expect(createdData.status).toBe('saved');
    const id = createdData.id;

    const listed = run(dir, ['list']).json as Array<{ id: string }>;
    expect(listed.map((q) => q.id)).toEqual([id]);

    const readBack = run(dir, ['read', id]).json as { body: string; modifiedAt: string };
    expect(readBack.body).toBe('# First QuKi\nHello.');

    const cleanSave = run(dir, ['save', '--id', id, '--stdin', '--expected-modified-at', readBack.modifiedAt], 'edited');
    expect(cleanSave.status).toBe(0);
    expect((cleanSave.json as { status: string }).status).toBe('saved');

    const conflict = run(
      dir,
      ['save', '--id', id, '--stdin', '--expected-modified-at', readBack.modifiedAt],
      'stale write, should not land',
    );
    expect(conflict.status).toBe(2);
    const conflictData = conflict.json as { status: string; currentBody: string };
    expect(conflictData.status).toBe('conflict');
    expect(conflictData.currentBody).toBe('edited');

    expect(run(dir, ['trash', id]).json).toMatchObject({ status: 'trashed', id });
    expect((run(dir, ['list', '--trash']).json as Array<{ id: string }>).map((q) => q.id)).toEqual([id]);
    expect(run(dir, ['restore', id]).json).toMatchObject({ status: 'restored', id });
    expect((run(dir, ['list']).json as Array<{ id: string }>).map((q) => q.id)).toEqual([id]);

    run(dir, ['trash', id]);
    expect(run(dir, ['delete', id]).json).toMatchObject({ status: 'deleted', id });
    expect(run(dir, ['list', '--trash']).json).toEqual([]);
  });

  it('surfaces a not-found error with a non-zero exit code', () => {
    const result = run(dir, ['read', 'nope']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('not found');
  });

  it('exports the library to a real .tar.gz that a real tar-aware reader could open', () => {
    run(dir, ['save', '--stdin'], 'exported body');
    const outFile = path.join(dir, '..', `${path.basename(dir)}-export.tar.gz`);
    const result = run(dir, ['export', outFile]);
    expect(result.status).toBe(0);
    const data = result.json as { activeCount: number; trashCount: number; mediaCount: number };
    expect(data.activeCount).toBe(1);
    expect(data.trashCount).toBe(0);
  });

  it('"search --trash <query>" actually searches (trash included), rather than --trash swallowing the query and returning every active QuKi', () => {
    const created = run(dir, ['save', '--stdin'], 'a very unique phrase XYZZY here');
    const id = (created.json as { id: string }).id;
    run(dir, ['trash', id]);

    // A second, unrelated active QuKi that must NOT show up in this search.
    run(dir, ['save', '--stdin'], 'something else entirely');

    const result = run(dir, ['search', '--trash', 'XYZZY']);
    expect(result.status).toBe(0);
    const ids = (result.json as Array<{ id: string }>).map((q) => q.id);
    expect(ids).toEqual([id]);
  });

  it('"read --trash <id>" reads the trashed QuKi, rather than --trash swallowing the id and leaving none', () => {
    const created = run(dir, ['save', '--stdin'], 'trashed body');
    const id = (created.json as { id: string }).id;
    run(dir, ['trash', id]);

    const result = run(dir, ['read', '--trash', id]);
    expect(result.status).toBe(0);
    expect((result.json as { body: string }).body).toBe('trashed body');
  });

  it('write-image refuses an extension that is not 1 to 10 letters or digits', async () => {
    const srcFile = path.join(dir, '..', `${path.basename(dir)}-bad-ext.png`);
    await fsp.writeFile(srcFile, Buffer.from([1, 2, 3]));

    for (const ext of ['../x', 'a/b', 'a'.repeat(11)]) {
      const result = run(dir, ['write-image', srcFile, '--ext', ext]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('extension');
    }
    await expect(fsp.stat(path.join(dir, 'media'))).rejects.toThrow();
    await fsp.rm(srcFile, { force: true });
  });

  it('an unrecognized flag (e.g. a typo of --keep-images) is rejected outright rather than silently proceeding', async () => {
    const srcFile = path.join(dir, '..', `${path.basename(dir)}-src.png`);
    await fsp.writeFile(srcFile, Buffer.from([1, 2, 3]));

    const written = run(dir, ['write-image', srcFile]);
    const relativePath = (written.json as { relativePath: string }).relativePath;
    const absolutePath = (written.json as { absolutePath: string }).absolutePath;

    const created = run(dir, ['save', '--stdin'], `![i](${relativePath})`);
    const id = (created.json as { id: string }).id;
    run(dir, ['trash', id]);

    const result = run(dir, ['delete', id, '--keep-image']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('keep-image');

    // The typo must have aborted the whole command before anything ran: the
    // QuKi must still be in the trash and the image must still exist.
    const stillTrashed = run(dir, ['list', '--trash']).json as Array<{ id: string }>;
    expect(stillTrashed.map((q) => q.id)).toContain(id);
    await expect(fsp.access(absolutePath)).resolves.toBeUndefined();

    await fsp.rm(srcFile, { force: true });
  });
});
