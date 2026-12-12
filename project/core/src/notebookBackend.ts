import { InvalidPathError } from './types.js';
import type { FileStat, StorageBackend } from './storageBackend.js';

/**
 * A StorageBackend rooted at a subfolder of another one. A notebook is a flat
 * QuKi folder (STORAGE_CONTRACT.md rule 28), so a QuKiStore over this view
 * of its folder applies every rule to the notebook unchanged, with the notebook's
 * own .meta, .trash, media and .quki.
 *
 * A path that is absolute or has a `..` segment would leave the notebook's
 * folder, so every method refuses it.
 */
export class PrefixedBackend implements StorageBackend {
  constructor(
    private readonly inner: StorageBackend,
    private readonly prefix: string,
  ) {}

  private p(relPath: string): string {
    if (relPath.startsWith('/') || relPath.startsWith('\\') || /^[A-Za-z]:/.test(relPath) || relPath.includes('\0')) {
      throw new InvalidPathError('A notebook path must be relative to the notebook folder');
    }
    if (relPath.split(/[\\/]/).includes('..')) {
      throw new InvalidPathError('A notebook path cannot leave the notebook folder');
    }
    return relPath === '' ? this.prefix : `${this.prefix}/${relPath}`;
  }

  async readText(relPath: string): Promise<string> {
    return this.inner.readText(this.p(relPath));
  }
  async writeTextAtomic(relPath: string, content: string): Promise<void> {
    return this.inner.writeTextAtomic(this.p(relPath), content);
  }
  async readBinary(relPath: string): Promise<Uint8Array> {
    return this.inner.readBinary(this.p(relPath));
  }
  async writeBinaryAtomic(relPath: string, content: Uint8Array): Promise<void> {
    return this.inner.writeBinaryAtomic(this.p(relPath), content);
  }
  async remove(relPath: string): Promise<void> {
    return this.inner.remove(this.p(relPath));
  }
  async rename(fromRelPath: string, toRelPath: string): Promise<void> {
    return this.inner.rename(this.p(fromRelPath), this.p(toRelPath));
  }
  async exists(relPath: string): Promise<boolean> {
    return this.inner.exists(this.p(relPath));
  }
  async stat(relPath: string): Promise<FileStat> {
    return this.inner.stat(this.p(relPath));
  }
  async listDir(relDir: string): Promise<string[]> {
    return this.inner.listDir(this.p(relDir));
  }
  async mkdirp(relDir: string): Promise<void> {
    return this.inner.mkdirp(this.p(relDir));
  }
  resolvePath(relPath: string): string {
    return this.inner.resolvePath(this.p(relPath));
  }
}
