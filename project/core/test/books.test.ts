import { gunzipSync } from 'node:zlib';

import { afterEach, describe, expect, it } from 'vitest';

import { QuKiStore } from '../src/index.js';
import { NodeFsBackend } from '../src/node.js';
import { describeBooks } from './booksSuite.js';
import { cleanupTempDir, makeTempQuKiDir } from './helpers.js';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map(cleanupTempDir));
});

async function makeBackend(): Promise<NodeFsBackend> {
  const dir = await makeTempQuKiDir();
  dirs.push(dir);
  return new NodeFsBackend(dir);
}

describeBooks('Node fs', makeBackend);

describe('export everything covers every book', () => {
  it('holds each book with its QuKis, sidecars, trash, media and configuration', async () => {
    const backend = await makeBackend();
    const store = new QuKiStore(backend);
    await store.createBook({ folder: 'Work' });
    const work = await store.book('Work');
    const img = await work.writeImage(new Uint8Array([1, 2, 3]), 'png');
    const saved = await work.save({ id: null, body: `![x](${img.relativePath})` });
    if (saved.status !== 'saved') throw new Error('unreachable');
    const trashed = await work.save({ id: null, body: 'gone' });
    if (trashed.status !== 'saved') throw new Error('unreachable');
    await work.moveToTrash(trashed.id);
    await store.save({ id: null, body: 'main' });

    const result = await store.exportLibrary();
    const tar = gunzipSync(result.bytes).toString('latin1');

    for (const path of [
      `Work/${saved.id}.md`,
      `Work/.meta/${saved.id}.json`,
      `Work/.trash/${trashed.id}.md`,
      `Work/.trash/.meta/${trashed.id}.json`,
      `Work/${img.relativePath}`,
      'Work/.quki/book.json',
    ]) {
      expect(tar, path).toContain(path);
    }
    expect(result.activeCount).toBe(2);
    expect(result.trashCount).toBe(1);
    expect(result.mediaCount).toBe(1);
  });
});
