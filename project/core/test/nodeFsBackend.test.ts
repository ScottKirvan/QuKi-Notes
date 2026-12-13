import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeFsBackend } from '../src/node.js';
import { cleanupTempDir, makeTempQuKiDir } from './helpers.js';

describe('NodeFsBackend.resolvePath', () => {
  let dir: string;
  let backend: NodeFsBackend;

  beforeEach(async () => {
    dir = await makeTempQuKiDir();
    backend = new NodeFsBackend(dir);
  });

  afterEach(async () => {
    await cleanupTempDir(dir);
  });

  it('resolves an ordinary relative path to an absolute path inside the root', () => {
    const resolved = backend.resolvePath('media/foo.png');
    expect(resolved).toBe(path.join(dir, 'media', 'foo.png'));
    expect(resolved.startsWith(path.normalize(dir))).toBe(true);
  });

  it('rejects a path that escapes the QuKi folder via ../', () => {
    expect(() => backend.resolvePath('../outside.md')).toThrow(/escapes/);
    expect(() => backend.resolvePath('media/../../outside.md')).toThrow(/escapes/);
  });
});

describe('NodeFsBackend atomic writes leave no temp file when the rename fails', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await makeTempQuKiDir();
  });

  afterEach(async () => {
    await cleanupTempDir(dir);
  });

  it.each(['writeTextAtomic', 'writeBinaryAtomic'] as const)('%s', async (method) => {
    const backend = new NodeFsBackend(dir);
    // A non-empty directory where the file should go makes the final rename fail.
    await fsp.mkdir(path.join(dir, 'a.md', 'inner'), { recursive: true });
    await expect(method === 'writeTextAtomic' ? backend.writeTextAtomic('a.md', 'x') : backend.writeBinaryAtomic('a.md', new Uint8Array([1]))).rejects.toThrow();
    expect((await fsp.readdir(dir)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
