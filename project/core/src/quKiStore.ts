import { exportLibrary as buildExport } from './export.js';
import { copyImages, findImageReferences, isOrphanCandidate, isReadableFile, writeImage as writeImageFile } from './media.js';
import { bodyMatches, buildSearchSnippet } from './searchSnippet.js';
import { PrefixedBackend } from './notebookBackend.js';
import {
  assertValidNotebookFolder,
  assertValidPosition,
  orderNotebooks,
  assertValidColour,
  assertValidLabel,
  assertValidName,
  discoverNotebookFolders,
  InvalidNotebookError,
  LockedError,
  MAIN_NOTEBOOK_ID,
  nextColour,
  nextFreeLabel,
  parseNotebookConfig,
  type NotebookInfo,
} from './notebooks.js';
import {
  DEFAULT_LIST_ORDER,
  FOLDER_CONFIG_PATH,
  readFolderConfig,
  readListOrder,
  updateFolderConfig,
  writeListOrder,
  type ListOrder,
} from './folderConfig.js';
import { assertValidPatch, MARK_NAMES, type MarkName, type MarksPatch, type QuKiMarks } from './marks.js';
import {
  parseSidecar,
  readRawSidecar,
  readSidecar,
  TRASH_ONLY_FIELDS,
  updateSidecar,
  writeRawSidecar,
  type SidecarData,
} from './sidecar.js';
import type { FileStat, StorageBackend } from './storageBackend.js';
import {
  InvalidIdError,
  NotFoundError,
  type NotebookQuKiSummary,
  type DeleteOptions,
  type ExportResult,
  type ImageCleanupOptions,
  type QuKiDetail,
  type QuKiSummary,
  type RestoreResult,
  type SaveParams,
  type SaveResult,
  type SearchMatch,
  type TrashedQuKiSummary,
  type WriteImageResult,
} from './types.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function toIso(ms: number): string {
  return new Date(ms).toISOString();
}

function marksOf(sidecar: SidecarData): QuKiMarks {
  const marks: Record<string, unknown> = {};
  for (const name of MARK_NAMES) if (sidecar[name] !== undefined) marks[name] = sidecar[name];
  return marks as QuKiMarks;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Every public QuKiStore method that takes a plain id turns it directly into
 * a relative path (`${id}.md`, `.meta/${id}.json`, ...). Rejecting `/`, `\`
 * and a leading `.` here is what keeps STORAGE_CONTRACT.md rule 9 (the
 * folder is flat) true against a caller-supplied id - the CLI and MCP both
 * pass user/model-supplied ids straight through with no validation of their
 * own.
 */
function assertValidId(id: string): void {
  if (id === '' || id.includes('/') || id.includes('\\') || id.startsWith('.')) {
    throw new InvalidIdError(`Invalid QuKi id: ${JSON.stringify(id)}`);
  }
}

export class QuKiStore {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly notebookStores = new Map<string, QuKiStore>();
  private readonly notebookFolder: string | null;

  /** `options.notebookFolder` is for the store `notebook()` makes over a notebook folder; callers pass only a backend. */
  constructor(
    private readonly backend: StorageBackend,
    options: { notebookFolder?: string } = {},
  ) {
    this.notebookFolder = options.notebookFolder ?? null;
  }

  private runExclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prior = this.queues.get(id) ?? Promise.resolve();
    const run = prior.then(fn, fn);
    this.queues.set(
      id,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  private resolveCreatedAt(stat: FileStat, sidecar: SidecarData): string {
    if (sidecar.createdAt) return sidecar.createdAt;
    const birthMs = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs;
    return toIso(birthMs);
  }

  /**
   * Finds a filename-safe id for `baseId` inside `dir` ('' for the active
   * root, '.trash' for the trash folder) that no existing .md file already
   * occupies. Returns `baseId` itself when it's free. No collision-safe
   * uniquing helper existed anywhere in the codebase before this, so this is
   * a new, small addition rather than a reuse of an existing one.
   */
  private async uniqueId(dir: string, baseId: string): Promise<string> {
    const pathFor = (candidate: string): string => (dir === '' ? `${candidate}.md` : `${dir}/${candidate}.md`);
    if (!(await this.backend.exists(pathFor(baseId)))) return baseId;
    for (let n = 2; ; n++) {
      const candidate = `${baseId} (${n})`;
      if (!(await this.backend.exists(pathFor(candidate)))) return candidate;
    }
  }

  private async listActiveIds(): Promise<string[]> {
    const names = await this.backend.listDir('');
    return names.filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3));
  }

  private async listTrashIds(): Promise<string[]> {
    const names = await this.backend.listDir('.trash');
    return names.filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3));
  }

  async list(): Promise<QuKiSummary[]> {
    const ids = await this.listActiveIds();
    const settled = await Promise.allSettled(ids.map((id) => this.buildActiveSummary(id)));
    const summaries = this.collectSettled(ids, settled, 'list');
    summaries.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return summaries;
  }

  /**
   * A single bad entry (a directory literally named `x.md`, a broken
   * symlink, a permissions error) must never take down the whole list -
   * STORAGE_CONTRACT.md's "folder is the index" model means one unreadable
   * neighbour is not grounds to hide every other QuKi. Skips are reported to
   * stderr rather than swallowed silently.
   */
  private collectSettled<T>(ids: string[], settled: PromiseSettledResult<T>[], context: string): T[] {
    const out: T[] = [];
    settled.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        out.push(result.value);
      } else {
        console.error(`QuKiStore.${context}: skipping "${ids[i]}" - ${describeError(result.reason)}`);
      }
    });
    return out;
  }

  private async buildActiveSummary(id: string): Promise<QuKiSummary> {
    const mdPath = `${id}.md`;
    const stat = await this.backend.stat(mdPath);
    const sidecar = await readSidecar(this.backend, `.meta/${id}.json`);
    return {
      id,
      filename: `${id}.md`,
      createdAt: this.resolveCreatedAt(stat, sidecar),
      modifiedAt: toIso(stat.mtimeMs),
      marks: marksOf(sidecar),
    };
  }

  async listTrash(): Promise<TrashedQuKiSummary[]> {
    const ids = await this.listTrashIds();
    const settled = await Promise.allSettled(ids.map((id) => this.buildTrashSummary(id)));
    const summaries = this.collectSettled(ids, settled, 'listTrash');
    summaries.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return summaries;
  }

  private async buildTrashSummary(id: string): Promise<TrashedQuKiSummary> {
    const mdPath = `.trash/${id}.md`;
    const stat = await this.backend.stat(mdPath);
    const sidecar = await readSidecar(this.backend, `.trash/.meta/${id}.json`);
    return {
      id,
      filename: `${id}.md`,
      originalId: sidecar.originalId ?? id,
      createdAt: this.resolveCreatedAt(stat, sidecar),
      modifiedAt: toIso(stat.mtimeMs),
      marks: marksOf(sidecar),
      deletedAt: sidecar.deletedAt ?? null,
    };
  }

  async read(id: string): Promise<QuKiDetail> {
    assertValidId(id);
    const mdPath = `${id}.md`;
    if (!(await this.backend.exists(mdPath))) throw new NotFoundError(`QuKi not found: ${id}`);
    const [body, stat, sidecar] = await Promise.all([
      this.backend.readText(mdPath),
      this.backend.stat(mdPath),
      readSidecar(this.backend, `.meta/${id}.json`),
    ]);
    return {
      id,
      filename: `${id}.md`,
      body,
      createdAt: this.resolveCreatedAt(stat, sidecar),
      modifiedAt: toIso(stat.mtimeMs),
      marks: marksOf(sidecar),
    };
  }

  async readTrash(id: string): Promise<QuKiDetail> {
    assertValidId(id);
    const mdPath = `.trash/${id}.md`;
    if (!(await this.backend.exists(mdPath))) throw new NotFoundError(`Trashed QuKi not found: ${id}`);
    const [body, stat, sidecar] = await Promise.all([
      this.backend.readText(mdPath),
      this.backend.stat(mdPath),
      readSidecar(this.backend, `.trash/.meta/${id}.json`),
    ]);
    return {
      id,
      filename: `${id}.md`,
      body,
      createdAt: this.resolveCreatedAt(stat, sidecar),
      modifiedAt: toIso(stat.mtimeMs),
      marks: marksOf(sidecar),
    };
  }

  async save(params: SaveParams): Promise<SaveResult> {
    if (params.id === null) {
      return this.createNew(params.body);
    }
    const id = params.id;
    assertValidId(id);
    return this.runExclusive(id, () =>
      this.updateExisting(id, params.body, params.expectedModifiedAt, params.force ?? false, params.expectedBody),
    );
  }

  private async createNew(body: string): Promise<SaveResult> {
    if (body === '') {
      return { status: 'skipped-empty', id: null };
    }
    const id = crypto.randomUUID();
    const mdPath = `${id}.md`;
    const createdAt = new Date().toISOString();
    await this.backend.writeTextAtomic(mdPath, body);
    try {
      await updateSidecar(this.backend, `.meta/${id}.json`, { createdAt });
    } catch (err) {
      // The .md file above already landed - a failed sidecar write must not
      // leave it behind as an orphan with a fresh random id, since id is a
      // new crypto.randomUUID() every call and a naive caller retry would
      // otherwise create a second, duplicate QuKi rather than completing
      // this one.
      await this.backend.remove(mdPath);
      throw err;
    }
    const stat = await this.backend.stat(mdPath);
    return {
      status: 'saved',
      id,
      filename: `${id}.md`,
      createdAt,
      modifiedAt: toIso(stat.mtimeMs),
    };
  }

  private async updateExisting(
    id: string,
    body: string,
    expectedModifiedAt: string | undefined,
    force: boolean,
    expectedBody?: string,
  ): Promise<SaveResult> {
    if (expectedModifiedAt === undefined) {
      throw new TypeError(
        'QuKiStore.save: expectedModifiedAt is required when updating an existing QuKi. Read the QuKi first and pass back its modifiedAt.',
      );
    }
    const mdPath = `${id}.md`;
    const exists = await this.backend.exists(mdPath);

    // force (STORAGE_CONTRACT.md rule 17's explicit, user-initiated
    // escape hatch): skip both conflict branches below and write
    // unconditionally - creating the file if it was deleted, overwriting it
    // if it was modified.
    let priorStat: FileStat | undefined;
    if (!force) {
      if (!exists) {
        return { status: 'conflict', id, reason: 'deleted', currentModifiedAt: null, currentBody: null };
      }
      priorStat = await this.backend.stat(mdPath);
      const currentModifiedAt = toIso(priorStat.mtimeMs);
      if (currentModifiedAt !== expectedModifiedAt) {
        const currentBody = await this.backend.readText(mdPath);
        // A mismatched mtime with byte-identical content isn't a real
        // conflict - no other writer could coincidentally reproduce the
        // exact same bytes, so only the clock moved, not the file. Observed
        // on Android's scoped-storage (FUSE) backend after the app sits
        // backgrounded for a while: the reported mtime can drift with
        // nothing having actually written the file. A genuine external edit
        // changes the content, which this still catches below.
        if (expectedBody === undefined || currentBody !== expectedBody) {
          return { status: 'conflict', id, reason: 'modified', currentModifiedAt, currentBody };
        }
      }
    } else if (exists) {
      // Preserve the original createdAt (via birthtimeMs fallback in
      // resolveCreatedAt) across a forced overwrite of a file that still
      // exists - forcing a write is about the content, not about resetting
      // the QuKi's creation time.
      priorStat = await this.backend.stat(mdPath);
    }

    const sidecar = await readSidecar(this.backend, `.meta/${id}.json`);
    await this.backend.writeTextAtomic(mdPath, body);
    const newStat = await this.backend.stat(mdPath);
    return {
      status: 'saved',
      id,
      filename: `${id}.md`,
      createdAt: this.resolveCreatedAt(priorStat ?? newStat, sidecar),
      modifiedAt: toIso(newStat.mtimeMs),
    };
  }

  /**
   * Changes only the marks named in `patch`; `null` clears one. Every other
   * sidecar field, known or not, is kept, and the .md file is not touched.
   * Returns the QuKi's marks afterwards. Throws NotFoundError when the QuKi
   * does not exist and TypeError for a value a mark cannot hold.
   */
  async setMarks(id: string, patch: MarksPatch): Promise<QuKiMarks> {
    assertValidId(id);
    assertValidPatch(patch);
    return this.runExclusive(id, async () => {
      if (!(await this.backend.exists(`${id}.md`))) throw new NotFoundError(`QuKi not found: ${id}`);
      const raw = await updateSidecar(this.backend, `.meta/${id}.json`, patch);
      return marksOf(parseSidecar(raw));
    });
  }

  /**
   * Applies several QuKis' patches (renumbering a list's order). Every patch is
   * checked before any is written; a QuKi that is gone or fails is skipped and
   * the first such error is thrown after the rest are done.
   */
  async setMarksMany(patches: ReadonlyMap<string, MarksPatch>): Promise<void> {
    for (const [id, patch] of patches) {
      assertValidId(id);
      assertValidPatch(patch);
    }
    let firstError: unknown;
    await Promise.all(
      [...patches].map(([id, patch]) =>
        this.setMarks(id, patch).catch((err: unknown) => {
          firstError ??= err;
        }),
      ),
    );
    if (firstError !== undefined) throw firstError;
  }

  /** The list order of the QuKi folder (rule 30): Newest first unless its `.quki/` configuration says Manual. */
  getListOrder(): Promise<ListOrder> {
    return readListOrder(this.backend);
  }

  async setListOrder(order: ListOrder): Promise<void> {
    await this.runExclusive('.quki', async () => {
      // A notebook whose marker was removed must not get it back from a stale handle.
      if (this.notebookFolder !== null && !(await this.backend.exists(FOLDER_CONFIG_PATH))) {
        throw new NotFoundError(`Notebook not found: ${this.notebookFolder}`);
      }
      await writeListOrder(this.backend, order);
    });
  }

  /** Clears the named marks back to their defaults. */
  async clearMarks(id: string, names: readonly MarkName[]): Promise<QuKiMarks> {
    const patch: MarksPatch = {};
    for (const name of names) patch[name] = null;
    return this.setMarks(id, patch);
  }

  /**
   * Moves a QuKi file and its sidecar so a failure leaves either the old state or the new one:
   * the destination sidecar is written first, the file renamed, the source sidecar removed last,
   * and a failing step undoes the ones before it (best effort; nothing is deleted that was not
   * already copied). A null `sidecar` writes none at the destination.
   */
  private async moveWithSidecar(
    from: { backend: StorageBackend; md: string; meta: string },
    to: { backend: StorageBackend; md: string; meta: string },
    sidecar: Record<string, unknown> | null,
  ): Promise<void> {
    const dropDestinationSidecar = async (): Promise<void> => {
      if (sidecar !== null) await to.backend.remove(to.meta).catch(() => undefined);
    };
    if (sidecar !== null) await writeRawSidecar(to.backend, to.meta, sidecar);
    try {
      await from.backend.rename(from.md, to.md);
    } catch (err) {
      await dropDestinationSidecar();
      throw err;
    }
    try {
      if (await from.backend.exists(from.meta)) await from.backend.remove(from.meta);
    } catch (err) {
      await from.backend.rename(to.md, from.md).catch(() => undefined);
      await dropDestinationSidecar();
      throw err;
    }
  }

  async moveToTrash(id: string): Promise<void> {
    assertValidId(id);
    await this.runExclusive(id, async () => {
      const mdPath = `${id}.md`;
      const metaPath = `.meta/${id}.json`;
      if (!(await this.backend.exists(mdPath))) throw new NotFoundError(`QuKi not found: ${id}`);

      const stat = await this.backend.stat(mdPath);
      const raw = await readRawSidecar(this.backend, metaPath);
      const createdAt = this.resolveCreatedAt(stat, parseSidecar(raw));

      // The active id may already be taken in .trash/ by an earlier trashed
      // QuKi of the same name - never overwrite it (rename() silently would).
      // The original id is preserved in the trash sidecar regardless, so
      // restore() and the Trash screen still know the real name.
      const trashId = await this.uniqueId('.trash', id);

      await this.moveWithSidecar(
        { backend: this.backend, md: mdPath, meta: metaPath },
        { backend: this.backend, md: `.trash/${trashId}.md`, meta: `.trash/.meta/${trashId}.json` },
        { ...raw, createdAt, deletedAt: new Date().toISOString(), originalId: id },
      );
    });
  }

  /**
   * The self-destruct sweep (STORAGE_CONTRACT.md rule 27): every active QuKi
   * whose `expiresAt` is at or before `now` goes to Trash like any delete.
   * A lock does not stop it: a self-destruct time beats the lock (the lock
   * stops the user's delete, not the timer). `skipIds` lets a caller that has
   * the QuKi open deal with that one itself. `nextExpiresAt` is the earliest
   * time still pending, so a caller can schedule its next sweep.
   */
  async trashExpired(
    options: { now?: Date; skipIds?: ReadonlySet<string> } = {},
  ): Promise<{ trashedIds: string[]; nextExpiresAt: string | null }> {
    const nowMs = (options.now ?? new Date()).getTime();
    const trashedIds: string[] = [];
    let next: number | null = null;
    for (const item of await this.list()) {
      if (item.marks.expiresAt === undefined) continue;
      const at = Date.parse(item.marks.expiresAt);
      const due = at <= nowMs && !options.skipIds?.has(item.id);
      if (due) {
        try {
          await this.moveToTrash(item.id);
          trashedIds.push(item.id);
          continue;
        } catch (err) {
          console.error(`QuKiStore.trashExpired: could not trash "${item.id}" - ${describeError(err)}`);
        }
      }
      if (next === null || at < next) next = at;
    }
    return { trashedIds, nextExpiresAt: next === null ? null : new Date(next).toISOString() };
  }

  async restore(id: string): Promise<RestoreResult> {
    assertValidId(id);
    return this.runExclusive(id, async () => {
      const trashMdPath = `.trash/${id}.md`;
      const trashMetaPath = `.trash/.meta/${id}.json`;
      if (!(await this.backend.exists(trashMdPath))) throw new NotFoundError(`Trashed QuKi not found: ${id}`);

      const raw = await readRawSidecar(this.backend, trashMetaPath);
      const originalId = parseSidecar(raw).originalId ?? id;

      // The QuKi's original name may since have been taken by a different
      // active file - restore under a new, unique name rather than
      // overwriting it (rename() silently would) or refusing.
      const restoredId = await this.uniqueId('', originalId);

      const restored = { ...raw };
      for (const field of TRASH_ONLY_FIELDS) delete restored[field];
      await this.moveWithSidecar(
        { backend: this.backend, md: trashMdPath, meta: trashMetaPath },
        { backend: this.backend, md: `${restoredId}.md`, meta: `.meta/${restoredId}.json` },
        Object.keys(restored).length > 0 ? restored : null,
      );

      return { id: restoredId, renamed: restoredId !== originalId };
    });
  }

  async permanentlyDelete(id: string, options: DeleteOptions = {}): Promise<void> {
    assertValidId(id);
    const deleteOrphanedImages = options.deleteOrphanedImages ?? true;
    await this.runExclusive(id, async () => {
      const trashMdPath = `.trash/${id}.md`;
      const trashMetaPath = `.trash/.meta/${id}.json`;

      if (!(await this.backend.exists(trashMdPath))) throw new NotFoundError(`Trashed QuKi not found: ${id}`);
      const body = await this.backend.readText(trashMdPath);

      await this.backend.remove(trashMdPath);
      await this.backend.remove(trashMetaPath);

      if (deleteOrphanedImages) {
        const refs = findImageReferences(body);
        if (refs.length > 0) await this.removeOrphanedImages(refs, options);
      }
    });
  }

  async emptyTrash(options: DeleteOptions = {}): Promise<{ deletedCount: number }> {
    const deleteOrphanedImages = options.deleteOrphanedImages ?? true;
    const ids = await this.listTrashIds();

    const candidateRefs = new Set<string>();
    if (deleteOrphanedImages) {
      for (const id of ids) {
        try {
          const body = await this.backend.readText(`.trash/${id}.md`);
          for (const ref of findImageReferences(body)) candidateRefs.add(ref);
        } catch (err) {
          console.error(`QuKiStore.emptyTrash: skipping ".trash/${id}" while collecting image refs - ${describeError(err)}`);
        }
      }
    }

    for (const id of ids) {
      await this.runExclusive(id, async () => {
        await this.backend.remove(`.trash/${id}.md`);
        await this.backend.remove(`.trash/.meta/${id}.json`);
      });
    }

    if (deleteOrphanedImages && candidateRefs.size > 0) {
      await this.removeOrphanedImages([...candidateRefs], options);
    }

    return { deletedCount: ids.length };
  }

  async purgeExpiredTrash(options: DeleteOptions & { now?: Date } = {}): Promise<{ purgedIds: string[] }> {
    const now = options.now ?? new Date();
    const ids = await this.listTrashIds();
    const purged: string[] = [];

    for (const id of ids) {
      const metaPath = `.trash/.meta/${id}.json`;
      const sidecar = await readSidecar(this.backend, metaPath);
      let deletedAt = sidecar.deletedAt;
      if (!deletedAt) {
        // STORAGE_CONTRACT.md's migration section: trash predating this
        // rewrite has no deletedAt sidecar field at all. Rather than skip it
        // forever, stamp it "now" the first time the purge sweep sees it, so
        // the 30-day clock starts here instead of never starting - matching
        // "stamped at first launch of the new version" without needing a
        // separate one-time migration flag (already-stamped items simply
        // never hit this branch again).
        deletedAt = now.toISOString();
        await updateSidecar(this.backend, metaPath, { deletedAt });
      }
      const deletedAtMs = Date.parse(deletedAt);
      if (Number.isNaN(deletedAtMs)) continue;
      if (now.getTime() - deletedAtMs >= THIRTY_DAYS_MS) {
        await this.permanentlyDelete(id, {
          deleteOrphanedImages: options.deleteOrphanedImages,
          keepImagesReferencedBy: options.keepImagesReferencedBy,
        });
        purged.push(id);
      }
    }

    return { purgedIds: purged };
  }

  private async removeOrphanedImages(candidates: string[], options: ImageCleanupOptions): Promise<void> {
    const stillReferenced = await this.collectAllImageReferences(options);
    const mediaDirEntries = await this.backend.listDir('media');
    for (const ref of candidates) {
      if (stillReferenced.has(ref)) continue;
      if (!isOrphanCandidate(ref, mediaDirEntries)) continue;
      await this.removeImageFile(ref, 'removeOrphanedImages');
    }
  }

  /** Never removes a subfolder of media/; a failed delete is logged, not thrown. */
  private async removeImageFile(relPath: string, context: string): Promise<boolean> {
    if (!(await isReadableFile(this.backend, relPath))) return false;
    try {
      await this.backend.remove(relPath);
      return true;
    } catch (err) {
      console.error(`QuKiStore.${context}: skipping "${relPath}" - ${describeError(err)}`);
      return false;
    }
  }

  /**
   * A full pass over media/, independent of any single QuKi's
   * deletion/trash lifecycle: removes every file directly in media/ that no
   * active or trashed QuKi's body currently references. Subfolders of media/
   * and their contents are never touched.
   *
   * This exists because the candidate-based cleanup above only ever
   * considers images that *were* referenced by a QuKi that is now being
   * deleted - an image pasted into a new QuKi that is cleared before its first
   * save (createNew never writes an empty body) never becomes a candidate there, since no
   * .md file ever referenced it in the first place. Callers are expected to
   * run this at points other than deletion - e.g. app startup - so those
   * images still get cleaned up eventually.
   */
  async sweepOrphanedImages(options: ImageCleanupOptions = {}): Promise<{ removedCount: number }> {
    const files = await this.backend.listDir('media');
    if (files.length === 0) return { removedCount: 0 };
    const referenced = await this.collectAllImageReferences(options);
    let removedCount = 0;
    for (const name of files) {
      const ref = `media/${name}`;
      if (!referenced.has(ref) && (await this.removeImageFile(ref, 'sweepOrphanedImages'))) {
        removedCount++;
      }
    }
    return { removedCount };
  }

  private async collectAllImageReferences(options: ImageCleanupOptions): Promise<Set<string>> {
    const refs = new Set<string>();
    for (const text of options.keepImagesReferencedBy ?? []) {
      for (const ref of findImageReferences(text)) refs.add(ref);
    }
    for (const id of await this.listActiveIds()) {
      try {
        const body = await this.backend.readText(`${id}.md`);
        for (const ref of findImageReferences(body)) refs.add(ref);
      } catch (err) {
        console.error(`QuKiStore.collectAllImageReferences: skipping "${id}.md" - ${describeError(err)}`);
      }
    }
    for (const id of await this.listTrashIds()) {
      try {
        const body = await this.backend.readText(`.trash/${id}.md`);
        for (const ref of findImageReferences(body)) refs.add(ref);
      } catch (err) {
        console.error(`QuKiStore.collectAllImageReferences: skipping ".trash/${id}.md" - ${describeError(err)}`);
      }
    }
    return refs;
  }

  async search(query: string, options: { includeTrash?: boolean } = {}): Promise<QuKiSummary[]> {
    return (await this.searchWithSnippets(query, options)).map((match) => match.item);
  }

  /** search(), with each result's snippet: the text around its first match. */
  async searchWithSnippets(query: string, options: { includeTrash?: boolean } = {}): Promise<SearchMatch[]> {
    const trimmed = query.trim();
    const active = await this.list();
    const unfiltered = (items: QuKiSummary[]): SearchMatch[] => items.map((item) => ({ item, snippet: null }));

    if (!options.includeTrash) {
      if (trimmed === '') return unfiltered(active);
      return this.matchBodies(active, trimmed, (s) => `${s.id}.md`);
    }

    const trash = await this.listTrash();
    if (trimmed === '') return unfiltered([...active, ...trash]);

    const activeMatches = await this.matchBodies(active, trimmed, (s) => `${s.id}.md`);
    const trashMatches = await this.matchBodies(trash, trimmed, (s) => `.trash/${s.id}.md`);
    return [...activeMatches, ...trashMatches];
  }

  private async matchBodies<T extends QuKiSummary>(
    items: T[],
    query: string,
    pathFor: (item: T) => string,
  ): Promise<SearchMatch<T>[]> {
    const matches: SearchMatch<T>[] = [];
    for (const item of items) {
      let body: string;
      try {
        body = await this.backend.readText(pathFor(item));
      } catch (err) {
        console.error(`QuKiStore.search: skipping "${pathFor(item)}" - ${describeError(err)}`);
        continue;
      }
      if (bodyMatches(body, query)) matches.push({ item, snippet: buildSearchSnippet(body, query) });
    }
    return matches;
  }

  // ---- Notebooks (STORAGE_CONTRACT.md rules 28 to 31) ----------------------
  // A notebook is a flat QuKi folder, so every operation on a QuKi in a notebook is
  // this class run over that folder (notebook(id)): its own .meta, .trash, media
  // and .quki. Only the QuKi folder's store has the notebook methods below.

  private assertMainFolder(): void {
    if (this.notebookFolder !== null) throw new InvalidNotebookError('Notebooks are one level deep: a notebook never contains notebooks');
  }

  private pathIn(notebookId: string, relPath: string): string {
    return notebookId === MAIN_NOTEBOOK_ID ? relPath : `${notebookId}/${relPath}`;
  }

  private async isMarked(folder: string): Promise<boolean> {
    return this.backend.exists(`${folder}/${FOLDER_CONFIG_PATH}`);
  }

  /**
   * The store for one notebook folder; `''` is the QuKi folder itself. Every
   * method of the returned store (read, save, trash, search, marks, images,
   * sweeps) works inside that notebook. Throws NotFoundError when the folder is
   * not a notebook, which includes one whose marker was removed.
   */
  async notebook(notebookId: string): Promise<QuKiStore> {
    this.assertMainFolder();
    if (notebookId === MAIN_NOTEBOOK_ID) return this;
    assertValidNotebookFolder(notebookId);
    if (!(await this.isMarked(notebookId))) throw new NotFoundError(`Notebook not found: ${notebookId}`);
    let store = this.notebookStores.get(notebookId);
    if (!store) {
      store = new QuKiStore(new PrefixedBackend(this.backend, notebookId), { notebookFolder: notebookId });
      this.notebookStores.set(notebookId, store);
    }
    return store;
  }

  /** The main folder first, then every marked subfolder by name. Only the markers decide (rule 28). */
  async listNotebooks(): Promise<NotebookInfo[]> {
    this.assertMainFolder();
    const folders = await discoverNotebookFolders(this.backend);
    const configs = await Promise.all([
      readFolderConfig(this.backend),
      ...folders.map((f) => readFolderConfig(new PrefixedBackend(this.backend, f))),
    ]);
    return orderNotebooks([MAIN_NOTEBOOK_ID, ...folders].map((id, i) => parseNotebookConfig(configs[i]!, id, i)));
  }

  async getNotebook(notebookId: string): Promise<NotebookInfo> {
    const found = (await this.listNotebooks()).find((b) => b.id === notebookId);
    if (!found) throw new NotFoundError(`Notebook not found: ${notebookId}`);
    return found;
  }

  /**
   * Makes `folder` a notebook by creating it, if needed, and writing its marker.
   * The label defaults to the next free letter and the colour to the next
   * rainbow colour. A folder that exists without a marker is adopted (that is
   * also how a lost marker is restored); nothing in it is touched. Throws
   * InvalidNotebookError for a bad name, label or colour, a name that is already
   * a notebook, or one taken by a file.
   */
  async createNotebook(params: {
    folder: string;
    label?: string;
    name?: string;
    colour?: string;
    listOrder?: ListOrder;
  }): Promise<NotebookInfo> {
    this.assertMainFolder();
    const { folder } = params;
    assertValidNotebookFolder(folder);
    if (params.label !== undefined) assertValidLabel(params.label);
    if (params.colour !== undefined) assertValidColour(params.colour);
    if (params.name !== undefined) assertValidName(params.name);

    return this.runExclusive('.quki', async () => {
      const clash = (await this.backend.listDir('')).find((n) => n.toLowerCase() === folder.toLowerCase());
      if (clash !== undefined) {
        let isFolder = clash === folder;
        if (isFolder) {
          try {
            await this.backend.listDir(folder);
          } catch {
            isFolder = false;
          }
        }
        if (!isFolder) throw new InvalidNotebookError(`Something named ${JSON.stringify(clash)} already exists`);
        if (await this.isMarked(folder)) throw new InvalidNotebookError(`Already a notebook: ${folder}`);
      }
      const existing = await this.listNotebooks();
      const config: Record<string, unknown> = {
        label: params.label ?? nextFreeLabel(existing.map((b) => b.label)),
        colour: params.colour ?? nextColour(existing.map((b) => b.colour)),
        listOrder: params.listOrder ?? DEFAULT_LIST_ORDER,
      };
      if (params.name !== undefined) config.name = params.name;
      await updateFolderConfig(new PrefixedBackend(this.backend, folder), config);
      return this.getNotebook(folder);
    });
  }

  /** Changes only the fields named; `name: null` clears the name. Every other field of the notebook's configuration is kept. */
  async updateNotebook(
    notebookId: string,
    patch: { label?: string; name?: string | null; colour?: string; listOrder?: ListOrder; position?: number },
  ): Promise<NotebookInfo> {
    this.assertMainFolder();
    if (patch.label !== undefined) assertValidLabel(patch.label);
    if (patch.colour !== undefined) assertValidColour(patch.colour);
    if (patch.name !== undefined && patch.name !== null) assertValidName(patch.name);
    if (patch.position !== undefined) assertValidPosition(patch.position);
    if (patch.listOrder !== undefined && patch.listOrder !== 'newest' && patch.listOrder !== 'manual') {
      throw new InvalidNotebookError(`Invalid list order: ${JSON.stringify(patch.listOrder)}`);
    }
    const target = await this.notebook(notebookId);
    // updateFolderConfig removes a field whose value is undefined, so only the fields named go in.
    const named = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    await target.runExclusive('.quki', () => updateFolderConfig(target.backend, named));
    return this.getNotebook(notebookId);
  }

  /**
   * Removes a notebook's marker, so the folder stops being a notebook; no file is
   * touched or deleted. With `moveQuKisToMain` the notebook's QuKis are first
   * moved into the main folder (a locked one stops this before anything
   * moves: LockedError). Trashed QuKis stay in the folder.
   */
  async removeNotebook(
    notebookId: string,
    options: DeleteOptions & { moveQuKisToMain?: boolean } = {},
  ): Promise<{ moved: { from: string; to: string }[] }> {
    this.assertMainFolder();
    if (notebookId === MAIN_NOTEBOOK_ID) throw new InvalidNotebookError('The main folder is a notebook and cannot be removed');
    const target = await this.notebook(notebookId);
    const moved: { from: string; to: string }[] = [];
    if (options.moveQuKisToMain) {
      const items = await target.list();
      if (items.some((q) => q.marks.lockedAt !== undefined)) {
        throw new LockedError('A locked QuKi cannot be moved; unlock it first');
      }
      for (const item of items) {
        const result = await this.moveToNotebook(item.id, notebookId, MAIN_NOTEBOOK_ID, options);
        moved.push({ from: item.id, to: result.id });
      }
    }
    await this.backend.remove(`${notebookId}/${FOLDER_CONFIG_PATH}`);
    this.notebookStores.delete(notebookId);
    return { moved };
  }

  /** The QuKis of one notebook (`''` for the main folder), newest first. */
  async listNotebook(notebookId: string): Promise<QuKiSummary[]> {
    return (await this.notebook(notebookId)).list();
  }

  /** Every notebook's QuKis in one list, each tagged with its notebook: the list shown with Codex mode off. */
  async listAll(): Promise<NotebookQuKiSummary[]> {
    const out: NotebookQuKiSummary[] = [];
    for (const { id } of await this.listNotebooks()) {
      const store = await this.notebook(id);
      for (const item of await store.list()) out.push({ ...item, notebookId: id });
    }
    return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  /** searchWithSnippets() across every notebook. */
  async searchAll(query: string): Promise<SearchMatch<NotebookQuKiSummary>[]> {
    const out: SearchMatch<NotebookQuKiSummary>[] = [];
    for (const { id } of await this.listNotebooks()) {
      const store = await this.notebook(id);
      for (const m of await store.searchWithSnippets(query)) {
        out.push({ item: { ...m.item, notebookId: id }, snippet: m.snippet });
      }
    }
    return out.sort((a, b) => b.item.modifiedAt.localeCompare(a.item.modifiedAt));
  }

  /** The self-destruct sweep over every notebook; `skip` lets a caller keep the QuKi it has open. */
  async trashExpiredAll(
    options: { now?: Date; skip?: (notebookId: string, id: string) => boolean } = {},
  ): Promise<{ trashed: { notebookId: string; id: string }[]; nextExpiresAt: string | null }> {
    const trashed: { notebookId: string; id: string }[] = [];
    let next: string | null = null;
    for (const { id: notebookId } of await this.listNotebooks()) {
      const store = await this.notebook(notebookId);
      const skipIds = new Set<string>();
      if (options.skip) for (const q of await store.list()) if (options.skip(notebookId, q.id)) skipIds.add(q.id);
      const result = await store.trashExpired({ now: options.now, skipIds });
      for (const id of result.trashedIds) trashed.push({ notebookId, id });
      if (result.nextExpiresAt !== null && (next === null || result.nextExpiresAt < next)) next = result.nextExpiresAt;
    }
    return { trashed, nextExpiresAt: next };
  }

  /** The 30-day trash purge over every notebook. */
  async purgeExpiredTrashAll(
    options: DeleteOptions & { now?: Date } = {},
  ): Promise<{ purged: { notebookId: string; id: string }[] }> {
    const purged: { notebookId: string; id: string }[] = [];
    for (const { id: notebookId } of await this.listNotebooks()) {
      const store = await this.notebook(notebookId);
      for (const id of (await store.purgeExpiredTrash(options)).purgedIds) purged.push({ notebookId, id });
    }
    return { purged };
  }

  /** sweepOrphanedImages() over every notebook's own media/. */
  async sweepOrphanedImagesAll(options: ImageCleanupOptions = {}): Promise<{ removedCount: number }> {
    let removedCount = 0;
    for (const { id } of await this.listNotebooks()) {
      removedCount += (await (await this.notebook(id)).sweepOrphanedImages(options)).removedCount;
    }
    return { removedCount };
  }

  /**
   * Moves a QuKi to another notebook (rule 31): its file and sidecar together,
   * keeping its marks except `order`, `sortAt` and `sortAtFor`. The images it
   * links are copied into the target's media/ and then, as after a delete
   * (rule 13), the old notebook's images nothing references any more are removed.
   * A name taken in the target gets a new one. The file is renamed, not
   * rewritten, so its text and modification time are kept. A locked QuKi
   * cannot be moved (LockedError).
   */
  async moveToNotebook(
    id: string,
    fromNotebook: string,
    toNotebook: string,
    options: DeleteOptions = {},
  ): Promise<{ id: string; renamed: boolean }> {
    assertValidId(id);
    this.assertMainFolder();
    if (fromNotebook.toLowerCase() === toNotebook.toLowerCase()) throw new InvalidNotebookError('The QuKi is already in that notebook');
    const source = await this.notebook(fromNotebook);
    const target = await this.notebook(toNotebook);
    return source.runExclusive(id, async () => {
      if (!(await source.backend.exists(`${id}.md`))) throw new NotFoundError(`QuKi not found: ${id}`);
      const raw = await readRawSidecar(source.backend, `.meta/${id}.json`);
      const sidecar = parseSidecar(raw);
      if (sidecar.lockedAt !== undefined) throw new LockedError('A locked QuKi cannot be moved');

      const body = await source.backend.readText(`${id}.md`);
      const refs = findImageReferences(body);
      await copyImages(source.backend, target.backend, refs);

      const stat = await source.backend.stat(`${id}.md`);
      const newId = await target.uniqueId('', id);
      const carried: Record<string, unknown> = { ...raw, createdAt: source.resolveCreatedAt(stat, sidecar) };
      for (const name of ['order', 'sortAt', 'sortAtFor']) delete carried[name];
      await this.moveWithSidecar(
        { backend: this.backend, md: this.pathIn(fromNotebook, `${id}.md`), meta: this.pathIn(fromNotebook, `.meta/${id}.json`) },
        { backend: this.backend, md: this.pathIn(toNotebook, `${newId}.md`), meta: this.pathIn(toNotebook, `.meta/${newId}.json`) },
        carried,
      );

      if ((options.deleteOrphanedImages ?? true) && refs.length > 0) await source.removeOrphanedImages(refs, options);
      return { id: newId, renamed: newId !== id };
    });
  }

  /**
   * Copies a QuKi to another notebook (rule 31): a new QuKi with a new generated
   * name, the same text and no marks. The images it links are copied too.
   * The original is untouched, and a locked QuKi can be copied.
   */
  async copyToNotebook(id: string, fromNotebook: string, toNotebook: string): Promise<{ id: string }> {
    assertValidId(id);
    this.assertMainFolder();
    if (fromNotebook.toLowerCase() === toNotebook.toLowerCase()) throw new InvalidNotebookError('The QuKi is already in that notebook');
    const source = await this.notebook(fromNotebook);
    const target = await this.notebook(toNotebook);
    return source.runExclusive(id, async () => {
      if (!(await source.backend.exists(`${id}.md`))) throw new NotFoundError(`QuKi not found: ${id}`);
      const body = await source.backend.readText(`${id}.md`);
      await copyImages(source.backend, target.backend, findImageReferences(body));
      const newId = await target.uniqueId('', crypto.randomUUID());
      await target.backend.writeTextAtomic(`${newId}.md`, body);
      try {
        await updateSidecar(target.backend, `.meta/${newId}.json`, { createdAt: new Date().toISOString() });
      } catch (err) {
        await target.backend.remove(`${newId}.md`);
        throw err;
      }
      return { id: newId };
    });
  }

  async writeImage(bytes: Uint8Array, extension: string): Promise<WriteImageResult> {
    return writeImageFile(this.backend, bytes, extension);
  }

  async exportLibrary(): Promise<ExportResult> {
    return buildExport(this.backend);
  }
}
