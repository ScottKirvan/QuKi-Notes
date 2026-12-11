import { exportLibrary as buildExport } from './export.js';
import { findImageReferences, isOrphanCandidate, isReadableFile, writeImage as writeImageFile } from './media.js';
import { bodyMatches, buildSearchSnippet } from './searchSnippet.js';
import { readListOrder, writeListOrder, type ListOrder } from './folderConfig.js';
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

  constructor(private readonly backend: StorageBackend) {}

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
    await this.runExclusive('.quki', () => writeListOrder(this.backend, order));
  }

  /** Clears the named marks back to their defaults. */
  async clearMarks(id: string, names: readonly MarkName[]): Promise<QuKiMarks> {
    const patch: MarksPatch = {};
    for (const name of names) patch[name] = null;
    return this.setMarks(id, patch);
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

      await this.backend.rename(mdPath, `.trash/${trashId}.md`);
      if (await this.backend.exists(metaPath)) await this.backend.remove(metaPath);
      await writeRawSidecar(this.backend, `.trash/.meta/${trashId}.json`, {
        ...raw,
        createdAt,
        deletedAt: new Date().toISOString(),
        originalId: id,
      });
    });
  }

  /**
   * The self-destruct sweep (STORAGE_CONTRACT.md rule 27): every active QuKi
   * whose `expiresAt` is at or before `now` goes to Trash like any delete.
   * A locked QuKi is left alone (rule 26: a lock stops a delete) and goes on
   * the next sweep after it is unlocked; `skipIds` lets a caller that has the
   * QuKi open deal with that one itself. `nextExpiresAt` is the earliest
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
      const due = at <= nowMs && item.marks.lockedAt === undefined && !options.skipIds?.has(item.id);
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

      await this.backend.rename(trashMdPath, `${restoredId}.md`);
      if (await this.backend.exists(trashMetaPath)) await this.backend.remove(trashMetaPath);
      const restored = { ...raw };
      for (const field of TRASH_ONLY_FIELDS) delete restored[field];
      if (Object.keys(restored).length > 0) await writeRawSidecar(this.backend, `.meta/${restoredId}.json`, restored);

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

  async writeImage(bytes: Uint8Array, extension: string): Promise<WriteImageResult> {
    return writeImageFile(this.backend, bytes, extension);
  }

  async exportLibrary(): Promise<ExportResult> {
    return buildExport(this.backend);
  }
}
