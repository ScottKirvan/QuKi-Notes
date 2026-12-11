import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { readFolderForImport } from '../src/folderImport.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fs.promises.rm(d, { recursive: true, force: true })));
});

describe('readFolderForImport', () => {
  it('returns the top-level .md files and the files of media/, named by the folder, and nothing else', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quki-import-'));
    dirs.push(root);
    const dir = path.join(root, 'Old notes');
    await fs.promises.mkdir(path.join(dir, 'media'), { recursive: true });
    await fs.promises.mkdir(path.join(dir, '.meta'), { recursive: true });
    await fs.promises.mkdir(path.join(dir, 'sub'), { recursive: true });
    await fs.promises.writeFile(path.join(dir, 'a.md'), 'alpha');
    await fs.promises.writeFile(path.join(dir, 'B.MD'), 'beta');
    await fs.promises.writeFile(path.join(dir, '.hidden.md'), 'x');
    await fs.promises.writeFile(path.join(dir, 'readme.txt'), 'x');
    await fs.promises.writeFile(path.join(dir, 'sub', 'c.md'), 'x');
    await fs.promises.writeFile(path.join(dir, '.meta', 'a.json'), '{}');
    await fs.promises.writeFile(path.join(dir, 'media', 'p.png'), new Uint8Array([1, 2, 3]));

    const picked = await readFolderForImport(dir);

    expect(picked.name).toBe('Old notes');
    expect(picked.files.map((f) => f.path).sort()).toEqual(['B.MD', 'a.md', 'media/p.png']);
    expect(new TextDecoder().decode(picked.files.find((f) => f.path === 'a.md')!.bytes)).toBe('alpha');
    expect([...picked.files.find((f) => f.path === 'media/p.png')!.bytes]).toEqual([1, 2, 3]);
  });

  it('handles a folder with no media/ and no QuKis', async () => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'quki-import-'));
    dirs.push(dir);
    expect((await readFolderForImport(dir)).files).toEqual([]);
  });
});
