import type { FileStat, StorageBackend } from './storageBackend.js';

/**
 * A StorageBackend rooted at a subfolder of another one. A notebook is a flat
 * QuKi folder (STORAGE_CONTRACT.md rule 28), so a QuKiStore over this view
 * of its folder applies every rule to the notebook unchanged, with the notebook's
 * own .meta, .trash, media and .quki.
 */
export class PrefixedBackend implements StorageBackend {
  constructor(
    private readonly inner: StorageBackend,
    private readonly prefix: string,
  ) {}

  private p(relPath: string): string {
    return relPath === '' ? this.prefix : `${this.prefix}/${relPath}`;
  }

  readText(relPath: string): Promise<string> {
    return this.inner.readText(this.p(relPath));
  }
  writeTextAtomic(relPath: string, content: string): Promise<void> {
    return this.inner.writeTextAtomic(this.p(relPath), content);
  }
  readBinary(relPath: string): Promise<Uint8Array> {
    return this.inner.readBinary(this.p(relPath));
  }
  writeBinaryAtomic(relPath: string, content: Uint8Array): Promise<void> {
    return this.inner.writeBinaryAtomic(this.p(relPath), content);
  }
  remove(relPath: string): Promise<void> {
    return this.inner.remove(this.p(relPath));
  }
  rename(fromRelPath: string, toRelPath: string): Promise<void> {
    return this.inner.rename(this.p(fromRelPath), this.p(toRelPath));
  }
  exists(relPath: string): Promise<boolean> {
    return this.inner.exists(this.p(relPath));
  }
  stat(relPath: string): Promise<FileStat> {
    return this.inner.stat(this.p(relPath));
  }
  listDir(relDir: string): Promise<string[]> {
    return this.inner.listDir(this.p(relDir));
  }
  mkdirp(relDir: string): Promise<void> {
    return this.inner.mkdirp(this.p(relDir));
  }
  resolvePath(relPath: string): string {
    return this.inner.resolvePath(this.p(relPath));
  }
}
