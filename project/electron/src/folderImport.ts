import * as fs from 'node:fs';
import * as path from 'node:path';

import type { PickedFolder, PickedFolderFile } from './storageIpc.js';

/**
 * The files of a flat QuKi folder worth importing as a notebook: its top-level
 * .md files and the files directly inside its media/ folder. Anything else
 * (sidecars, trash, other folders, hidden files) is left where it is.
 */
export async function readFolderForImport(dir: string): Promise<PickedFolder> {
  const files: PickedFolderFile[] = [];
  const top = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const entry of top) {
    if (entry.isFile() && !entry.name.startsWith('.') && entry.name.toLowerCase().endsWith('.md')) {
      files.push({ path: entry.name, bytes: new Uint8Array(await fs.promises.readFile(path.join(dir, entry.name))) });
    }
  }
  const mediaDir = top.find((entry) => entry.isDirectory() && entry.name === 'media');
  if (mediaDir) {
    for (const entry of await fs.promises.readdir(path.join(dir, 'media'), { withFileTypes: true })) {
      if (entry.isFile() && !entry.name.startsWith('.')) {
        files.push({ path: `media/${entry.name}`, bytes: new Uint8Array(await fs.promises.readFile(path.join(dir, 'media', entry.name))) });
      }
    }
  }
  return { name: path.basename(dir), files };
}
