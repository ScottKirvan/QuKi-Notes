import { beforeEach, describe, expect, it } from 'vitest';

import { InvalidImageExtensionError, PrefixedBackend, QuKiStore, type StorageBackend } from '../src/index.js';

const BAD_EXTENSIONS = ['../x', '..', 'a/b', 'a\\b', '', '.', 'p ng', 'png\n', '/etc/x', '..\\..\\x', 'a'.repeat(11), 'pn\u0000g', '.p.ng'];

export function describeWriteImage(label: string, makeBackend: () => Promise<StorageBackend>): void {
  describe(`writeImage extension (${label})`, () => {
    let backend: StorageBackend;
    let store: QuKiStore;

    beforeEach(async () => {
      backend = await makeBackend();
      store = new QuKiStore(backend);
    });

    it.each(['png', '.png', 'JPEG', 'a1', 'abcdefghij'])('accepts %j and writes it under media/', async (ext) => {
      const result = await store.writeImage(new Uint8Array([1, 2, 3]), ext);
      expect(result.relativePath).toMatch(/^media\/[0-9a-f-]{36}\.[A-Za-z0-9]{1,10}$/);
      expect([...(await backend.readBinary(result.relativePath))]).toEqual([1, 2, 3]);
    });

    it.each(BAD_EXTENSIONS)('refuses %j and writes nothing', async (ext) => {
      await expect(store.writeImage(new Uint8Array([1]), ext)).rejects.toBeInstanceOf(InvalidImageExtensionError);
      expect(await backend.exists('media')).toBe(false);
    });

    it('a notebook refuses an extension that would leave its media folder', async () => {
      const nb = await store.createNotebook({ folder: 'Other' });
      await expect((await store.notebook(nb.id)).writeImage(new Uint8Array([1]), '../../escape')).rejects.toBeInstanceOf(
        InvalidImageExtensionError,
      );
    });
  });

  describe(`PrefixedBackend containment (${label})`, () => {
    let inner: StorageBackend;
    let view: PrefixedBackend;

    beforeEach(async () => {
      inner = await makeBackend();
      await inner.mkdirp('nb');
      view = new PrefixedBackend(inner, 'nb');
    });

    const escapes = ['../outside.md', 'a/../../outside.md', '..', '/abs.md', '\\abs.md', 'C:/abs.md', 'a\\..\\..\\x'];

    it('still reads and writes inside its own folder', async () => {
      await view.writeTextAtomic('a.md', 'hi');
      await view.mkdirp('media');
      await view.writeBinaryAtomic('media/i.png', new Uint8Array([1]));
      expect(await inner.readText('nb/a.md')).toBe('hi');
      expect(await view.listDir('')).toContain('a.md');
      expect(await view.exists('media/i.png')).toBe(true);
      await view.rename('a.md', 'b.md');
      await view.remove('b.md');
      expect(await view.exists('b.md')).toBe(false);
    });

    it.each(escapes)('refuses %j in every method that takes a path', async (rel) => {
      await inner.writeTextAtomic('outside.md', 'secret');
      await expect(view.readText(rel)).rejects.toThrow();
      await expect(view.writeTextAtomic(rel, 'x')).rejects.toThrow();
      await expect(view.readBinary(rel)).rejects.toThrow();
      await expect(view.writeBinaryAtomic(rel, new Uint8Array([1]))).rejects.toThrow();
      await expect(view.remove(rel)).rejects.toThrow();
      await expect(view.rename(rel, 'ok.md')).rejects.toThrow();
      await expect(view.rename('ok.md', rel)).rejects.toThrow();
      await expect(view.exists(rel)).rejects.toThrow();
      await expect(view.stat(rel)).rejects.toThrow();
      await expect(view.listDir(rel)).rejects.toThrow();
      await expect(view.mkdirp(rel)).rejects.toThrow();
      expect(() => view.resolvePath(rel)).toThrow();
      expect(await inner.readText('outside.md')).toBe('secret');
    });
  });
}
