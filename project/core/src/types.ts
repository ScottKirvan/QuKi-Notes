import type { QuKiMarks } from './marks.js';
import type { SearchSnippet } from './searchSnippet.js';

export interface QuKiSummary {
  id: string;
  filename: string;
  createdAt: string;
  modifiedAt: string;
  /** The QuKi's marks from its sidecar; only the fields that are set. */
  marks: QuKiMarks;
}

/** A QuKi from the all-notebooks list: which notebook it is in, as NotebookInfo.id. */
export interface NotebookQuKiSummary extends QuKiSummary {
  notebookId: string;
}

export interface TrashedQuKiSummary extends QuKiSummary {
  deletedAt: string | null;
  /**
   * The id/filename this QuKi had in the active folder before it was
   * trashed - what the Trash screen should display. Usually equal to `id`,
   * but differs when `id` (the on-disk name under .trash/) was disambiguated
   * because another trashed QuKi already occupied the original name.
   */
  originalId: string;
}

export interface SearchMatch<T extends QuKiSummary = QuKiSummary> {
  item: T;
  /** Null only when the query was empty, which matches every QuKi. */
  snippet: SearchSnippet | null;
}

export interface RestoreResult {
  /** The id the QuKi was actually restored under. */
  id: string;
  /**
   * True when the QuKi's original name was already taken by an active QuKi,
   * so it was restored under a new, different id instead of overwriting it.
   */
  renamed: boolean;
}

export interface QuKiDetail {
  id: string;
  filename: string;
  body: string;
  createdAt: string;
  modifiedAt: string;
  marks: QuKiMarks;
}

export type SaveResult =
  | { status: 'saved'; id: string; filename: string; createdAt: string; modifiedAt: string }
  | { status: 'skipped-empty'; id: string | null }
  | {
      status: 'conflict';
      id: string;
      reason: 'modified' | 'deleted';
      currentModifiedAt: string | null;
      currentBody: string | null;
    };

export interface SaveParams {
  id: string | null;
  body: string;
  expectedModifiedAt?: string;
  /**
   * The body the caller last believes it saved (AutoSaveController's own
   * lastSavedBody). Optional, and only meaningful alongside
   * expectedModifiedAt: when the on-disk mtime doesn't match
   * expectedModifiedAt, updateExisting() already reads the file's current
   * body to report the conflict - if that body is byte-identical to
   * expectedBody, nothing a conflict needs to protect against actually
   * happened (no other writer could coincidentally reproduce identical
   * content), so a timestamp-only mismatch here is treated as no conflict
   * rather than blocking the save. A genuine external edit changes the
   * content, not just the clock. Left undefined, the check is unchanged
   * (an exact expectedModifiedAt match is still required) - the CLI and MCP
   * server, which have no persistent in-memory "last known body" of their
   * own across invocations, never pass this.
   */
  expectedBody?: string;
  /**
   * Explicit, user-initiated escape hatch from a conflict (STORAGE_CONTRACT.md
   * rule 17): skips the expectedModifiedAt comparison and the deleted-file
   * conflict branch, writing unconditionally. Only ever set by a user
   * clicking "Overwrite" on an already-shown conflict banner - never by the
   * automatic debounce/interval save path, which must stay exactly as
   * strict as before.
   */
  force?: boolean;
}

export interface ImageCleanupOptions {
  /**
   * Markdown texts not on disk (e.g. an editor's unsaved text) whose image
   * links count as references, so cleanup never deletes those images.
   */
  keepImagesReferencedBy?: readonly string[];
}

export interface DeleteOptions extends ImageCleanupOptions {
  deleteOrphanedImages?: boolean;
}

export interface WriteImageResult {
  relativePath: string;
  absolutePath: string;
}

export interface ExportResult {
  /** A gzipped tar archive mirroring the QuKi folder layout (*.md, .meta/, .trash/, media/). */
  bytes: Uint8Array;
  activeCount: number;
  trashCount: number;
  mediaCount: number;
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/**
 * Thrown by any QuKiStore method that takes a plain root-level QuKi id when
 * that id contains a path separator or a leading dot. Every such id
 * ultimately becomes part of a relative path handed to a StorageBackend
 * (e.g. `${id}.md`, `.meta/${id}.json`) - an unvalidated id containing `/`,
 * `\` or a leading `.` could otherwise reach `.trash/`, `.meta/`, `media/`
 * or an arbitrary subfolder, breaking STORAGE_CONTRACT.md rule 9 (the folder
 * is flat).
 */
/** Thrown by writeImage when the extension is not 1-10 letters or digits (an optional leading dot is allowed). */
export class InvalidImageExtensionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidImageExtensionError';
  }
}

/** Thrown by PrefixedBackend for a path that would leave the notebook's folder. */
export class InvalidPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPathError';
  }
}

export class InvalidIdError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidIdError';
  }
}
