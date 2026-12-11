import type { NotebookInfo, StorageBackend } from "quki-core";

import { uniqueFolderName } from "./notebookLogic";
import type { NotebookRouter } from "./notebookRouter";

export interface FolderFile {
  /** Relative to the picked folder, with `/`: `a.md` or `media/x.png`. */
  path: string;
  bytes: Uint8Array;
}

export interface FolderFiles {
  name: string;
  files: FolderFile[];
}

/** A name the folder can be called inside the main folder on every platform; never empty. */
export function folderNameFor(picked: string): string {
  const cleaned = picked
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^[\s.]+/, "")
    .replace(/[\s.]+$/, "")
    .slice(0, 100)
    .trim();
  if (cleaned === "" || cleaned.toLowerCase() === "media" || cleaned.toLowerCase().endsWith(".md")) return "Imported";
  return cleaned;
}

/** The files an import takes: top-level `.md` files and the files directly in `media/`; nothing else. */
export function importableFiles(files: readonly FolderFile[]): FolderFile[] {
  return files.filter((file) => {
    const parts = file.path.split("/");
    const name = parts[parts.length - 1]!;
    if (name === "" || name.startsWith(".")) return false;
    if (parts.length === 1) return name.toLowerCase().endsWith(".md");
    return parts.length === 2 && parts[0] === "media";
  });
}

/**
 * Copies a picked folder into the main folder as a new notebook (BEHAVIOR_SPEC.md
 * section 5 "Notebooks"): a folder named after it, its QuKis and their images
 * copied in, then marked as a notebook. The original folder is not touched, and
 * nothing is overwritten (a taken folder name gets a number). Null when the
 * folder holds no QuKi.
 */
export async function importFolderAsNotebook(deps: { backend: StorageBackend; router: NotebookRouter }, picked: FolderFiles): Promise<NotebookInfo | null> {
  const files = importableFiles(picked.files);
  if (!files.some((file) => !file.path.includes("/"))) return null;
  const folder = uniqueFolderName(folderNameFor(picked.name), await deps.backend.listDir(""));
  await deps.backend.mkdirp(folder);
  if (files.some((file) => file.path.startsWith("media/"))) await deps.backend.mkdirp(`${folder}/media`);
  for (const file of files) await deps.backend.writeBinaryAtomic(`${folder}/${file.path}`, file.bytes);
  const name = picked.name.trim();
  return deps.router.createNotebook({ folder, name: name === "" ? undefined : name });
}

/** Reads a flat QuKi folder through a backend rooted at it, for platforms that hand over a path rather than the files. */
export async function readFolderThrough(source: StorageBackend, name: string): Promise<FolderFiles> {
  const files: FolderFile[] = [];
  for (const entry of await source.listDir("")) {
    if (entry.startsWith(".") || !entry.toLowerCase().endsWith(".md")) continue;
    try {
      files.push({ path: entry, bytes: await source.readBinary(entry) });
    } catch {
      // A folder or an unreadable file with a .md name: not a QuKi.
    }
  }
  let media: string[] = [];
  try {
    media = await source.listDir("media");
  } catch {
    // No media/ folder.
  }
  for (const entry of media) {
    if (entry.startsWith(".")) continue;
    try {
      files.push({ path: `media/${entry}`, bytes: await source.readBinary(`media/${entry}`) });
    } catch {
      // A subfolder of media/: not an image.
    }
  }
  return { name, files };
}
