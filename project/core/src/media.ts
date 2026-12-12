import type { StorageBackend } from './storageBackend.js';
import { InvalidImageExtensionError, type WriteImageResult } from './types.js';

const IMAGE_REF_PATTERN = /!\[[^\]]*\]\((media\/[^)\s]+)\)/g;

export function findImageReferences(body: string): string[] {
  const refs = new Set<string>();
  for (const match of body.matchAll(IMAGE_REF_PATTERN)) {
    refs.add(match[1]);
  }
  return [...refs];
}

const MEDIA_PREFIX = 'media/';

/**
 * A markdown image reference is only a genuine orphan candidate if it names
 * a direct child of media/ that actually exists there. This is checked
 * against a real directory listing rather than by normalizing or validating
 * the reference string, so a reference like `media/../notes.md` - which
 * resolves outside media/ to an unrelated QuKi file - can never be confused
 * for an image: no real media/ listing will ever contain an entry literally
 * named `../notes.md`.
 */
export function isOrphanCandidate(ref: string, mediaDirEntries: Iterable<string>): boolean {
  if (!ref.startsWith(MEDIA_PREFIX)) return false;
  const name = ref.slice(MEDIA_PREFIX.length);
  if (name === '' || name.includes('/') || name.includes('\\')) return false;
  const entries = mediaDirEntries instanceof Set ? mediaDirEntries : new Set(mediaDirEntries);
  return entries.has(name);
}

/**
 * StorageBackend has no is-directory flag, and listDir/stat can't tell a
 * folder from a file on every backend (Android's listDir returns [] for a
 * file; Node's stat succeeds on a folder). Reading as a file fails for a
 * folder on all of them - the same test export.ts's collectFilesRecursive
 * uses. Anything that can't be read is treated as not-a-file, so a caller
 * deciding whether to delete only ever deletes what it positively read.
 */
export async function isReadableFile(backend: StorageBackend, relPath: string): Promise<boolean> {
  try {
    await backend.readBinary(relPath);
    return true;
  } catch {
    return false;
  }
}

export async function writeImage(
  backend: StorageBackend,
  bytes: Uint8Array,
  extension: string,
): Promise<WriteImageResult> {
  if (!/^\.?[A-Za-z0-9]{1,10}$/.test(extension)) {
    throw new InvalidImageExtensionError('An image extension is 1 to 10 letters or digits, for example "png"');
  }
  const ext = extension.startsWith('.') ? extension : `.${extension}`;
  const relativePath = `media/${crypto.randomUUID()}${ext}`;
  await backend.writeBinaryAtomic(relativePath, bytes);
  return { relativePath, absolutePath: backend.resolvePath(relativePath) };
}

/**
 * Copies the images `refs` (`media/<name>` links in a QuKi's text) from one
 * notebook's folder into another's media/, keeping each name so the text's links
 * stay valid without being rewritten (rule 8). A link whose file is missing
 * is skipped. A name already in use in the target with different bytes cannot
 * be resolved without rewriting the text, so it throws before anything is
 * copied.
 */
export async function copyImages(from: StorageBackend, to: StorageBackend, refs: readonly string[]): Promise<void> {
  const pending: { ref: string; bytes: Uint8Array }[] = [];
  for (const ref of refs) {
    const name = ref.slice(MEDIA_PREFIX.length);
    if (!ref.startsWith(MEDIA_PREFIX) || name === '' || name.includes('/') || name.includes('\\')) continue;
    let bytes: Uint8Array;
    try {
      bytes = await from.readBinary(ref);
    } catch {
      continue;
    }
    if (await to.exists(ref)) {
      let existing: Uint8Array | null = null;
      try {
        existing = await to.readBinary(ref);
      } catch {
        existing = null;
      }
      if (existing !== null && existing.length === bytes.length && existing.every((b, i) => b === bytes[i])) continue;
      throw new Error(`An image named ${ref} that differs already exists in the target notebook`);
    }
    pending.push({ ref, bytes });
  }
  for (const { ref, bytes } of pending) await to.writeBinaryAtomic(ref, bytes);
}
