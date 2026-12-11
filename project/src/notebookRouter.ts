import {
  MAIN_NOTEBOOK_ID,
  NotFoundError,
  orderItems,
  type NotebookInfo,
  type DeleteOptions,
  type ImageCleanupOptions,
  type ListOrder,
  type MarksPatch,
  type QuKiDetail,
  type QuKiMarks,
  type QuKiStore,
  type QuKiSummary,
  type RestoreResult,
  type SaveParams,
  type SaveResult,
  type SearchMatch,
  type TrashedQuKiSummary,
  type WriteImageResult,
} from "quki-core";

/**
 * A QuKi is named across notebooks by its ref: the bare id in the main folder,
 * `<notebook folder>/<id>` in any other notebook. A QuKi id never holds a slash
 * (core's id check) and neither does a notebook folder, so a ref splits one way
 * only and two notebooks can hold the same id without the app confusing them.
 */
export function makeRef(notebookId: string, id: string): string {
  return notebookId === MAIN_NOTEBOOK_ID ? id : `${notebookId}/${id}`;
}

export function splitRef(ref: string): { notebookId: string; id: string } {
  const slash = ref.indexOf("/");
  return slash < 0 ? { notebookId: MAIN_NOTEBOOK_ID, id: ref } : { notebookId: ref.slice(0, slash), id: ref.slice(slash + 1) };
}

export function notebookOfRef(ref: string): string {
  return splitRef(ref).notebookId;
}

/** The folder prefix a QuKi's own relative links (`media/x.png`) are under, from the root folder. */
export function linkPrefix(ref: string | null, fallbackNotebook: string): string {
  const notebookId = ref === null ? fallbackNotebook : notebookOfRef(ref);
  return notebookId === MAIN_NOTEBOOK_ID ? "" : `${notebookId}/`;
}

/**
 * The part of QuKiStore the screens use, with refs where QuKiStore has ids.
 * With Codex mode off every call spans every notebook; with it on, the list,
 * search, Trash and list order are the current notebook's, and a QuKi created
 * goes into it (BEHAVIOR_SPEC.md sections 5 to 7).
 */
export interface RoutedStore {
  list(): Promise<QuKiSummary[]>;
  listTrash(): Promise<TrashedQuKiSummary[]>;
  read(ref: string): Promise<QuKiDetail>;
  readTrash(ref: string): Promise<QuKiDetail>;
  save(params: SaveParams): Promise<SaveResult>;
  setMarks(ref: string, patch: MarksPatch): Promise<QuKiMarks>;
  setMarksMany(patches: ReadonlyMap<string, MarksPatch>): Promise<void>;
  getListOrder(): Promise<ListOrder>;
  setListOrder(order: ListOrder): Promise<void>;
  moveToTrash(ref: string): Promise<void>;
  restore(ref: string): Promise<RestoreResult>;
  permanentlyDelete(ref: string, options?: DeleteOptions): Promise<void>;
  emptyTrash(options?: DeleteOptions): Promise<{ deletedCount: number }>;
  sweepOrphanedImages(options?: ImageCleanupOptions): Promise<{ removedCount: number }>;
  searchWithSnippets(query: string, options?: { includeTrash?: boolean }): Promise<SearchMatch[]>;
}

const byNewest = (a: { modifiedAt: string }, b: { modifiedAt: string }): number => b.modifiedAt.localeCompare(a.modifiedAt);

export class NotebookRouter implements RoutedStore {
  private codex = false;
  private current: string = MAIN_NOTEBOOK_ID;
  private known: NotebookInfo[] = [];

  constructor(private readonly root: QuKiStore) {}

  // ---- Which notebooks the screens look at -----------------------------------

  get codexOn(): boolean {
    return this.codex;
  }

  setCodex(on: boolean): void {
    this.codex = on;
  }

  get currentNotebook(): string {
    return this.current;
  }

  setCurrentNotebook(notebookId: string): void {
    this.current = notebookId;
  }

  /** The notebooks as of the last refreshNotebooks(), in tab order, for code that cannot wait. */
  get notebooks(): readonly NotebookInfo[] {
    return this.known;
  }

  async refreshNotebooks(): Promise<NotebookInfo[]> {
    this.known = await this.root.listNotebooks();
    if (!this.known.some((b) => b.id === this.current)) this.current = MAIN_NOTEBOOK_ID;
    return this.known;
  }

  /** Where a new QuKi is created: the current notebook with Codex mode on, the main folder with it off. */
  get createNotebookId(): string {
    return this.codex ? this.current : MAIN_NOTEBOOK_ID;
  }

  /** The notebook the Settings list order row and the list's own order belong to. */
  private get orderNotebookId(): string {
    return this.codex ? this.current : MAIN_NOTEBOOK_ID;
  }

  private async scope(): Promise<string[]> {
    if (!this.codex) return (await this.root.listNotebooks()).map((b) => b.id);
    try {
      await this.root.notebook(this.current);
      return [this.current];
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      this.current = MAIN_NOTEBOOK_ID;
      return [MAIN_NOTEBOOK_ID];
    }
  }

  private async notebookStore(notebookId: string): Promise<QuKiStore> {
    return this.root.notebook(notebookId);
  }

  async hasAny(): Promise<boolean> {
    for (const { id } of await this.root.listNotebooks()) {
      if ((await (await this.notebookStore(id)).list()).length > 0) return true;
    }
    return false;
  }

  // ---- RoutedStore --------------------------------------------------------

  async list(): Promise<QuKiSummary[]> {
    return this.listNotebooksIn(await this.scope());
  }

  /** The QuKis flipping steps through when none is dog-eared: the QuKi list in the order it shows them (pins first, then the list order). */
  async listOfNotebookOf(ref: string | null): Promise<QuKiSummary[]> {
    if (!this.codex || ref === null) return orderItems(await this.list(), await this.getListOrder());
    const notebookId = notebookOfRef(ref);
    return orderItems(await this.listNotebooksIn([notebookId]), await (await this.notebookStore(notebookId)).getListOrder());
  }

  private async listNotebooksIn(notebookIds: string[]): Promise<QuKiSummary[]> {
    const out: QuKiSummary[] = [];
    for (const notebookId of notebookIds) {
      for (const item of await (await this.notebookStore(notebookId)).list()) out.push({ ...item, id: makeRef(notebookId, item.id) });
    }
    return notebookIds.length > 1 ? out.sort(byNewest) : out;
  }

  async listTrash(): Promise<TrashedQuKiSummary[]> {
    const notebookIds = await this.scope();
    const out: TrashedQuKiSummary[] = [];
    for (const notebookId of notebookIds) {
      for (const item of await (await this.notebookStore(notebookId)).listTrash()) out.push({ ...item, id: makeRef(notebookId, item.id) });
    }
    return notebookIds.length > 1 ? out.sort(byNewest) : out;
  }

  async read(ref: string): Promise<QuKiDetail> {
    const { notebookId, id } = splitRef(ref);
    return { ...(await (await this.notebookStore(notebookId)).read(id)), id: ref };
  }

  async readTrash(ref: string): Promise<QuKiDetail> {
    const { notebookId, id } = splitRef(ref);
    return { ...(await (await this.notebookStore(notebookId)).readTrash(id)), id: ref };
  }

  async save(params: SaveParams): Promise<SaveResult> {
    const notebookId = params.id === null ? this.createNotebookId : notebookOfRef(params.id);
    const store = await this.notebookStore(notebookId);
    const result = await store.save({ ...params, id: params.id === null ? null : splitRef(params.id).id });
    if (result.status === "skipped-empty") return { ...result, id: result.id === null ? null : makeRef(notebookId, result.id) };
    return { ...result, id: makeRef(notebookId, result.id) };
  }

  async setMarks(ref: string, patch: MarksPatch): Promise<QuKiMarks> {
    const { notebookId, id } = splitRef(ref);
    return (await this.notebookStore(notebookId)).setMarks(id, patch);
  }

  async setMarksMany(patches: ReadonlyMap<string, MarksPatch>): Promise<void> {
    const perNotebook = new Map<string, Map<string, MarksPatch>>();
    for (const [ref, patch] of patches) {
      const { notebookId, id } = splitRef(ref);
      const group = perNotebook.get(notebookId) ?? new Map<string, MarksPatch>();
      group.set(id, patch);
      perNotebook.set(notebookId, group);
    }
    for (const [notebookId, group] of perNotebook) await (await this.notebookStore(notebookId)).setMarksMany(group);
  }

  async getListOrder(): Promise<ListOrder> {
    await this.scope();
    return (await this.notebookStore(this.orderNotebookId)).getListOrder();
  }

  async setListOrder(order: ListOrder): Promise<void> {
    await this.scope();
    await (await this.notebookStore(this.orderNotebookId)).setListOrder(order);
  }

  async moveToTrash(ref: string): Promise<void> {
    const { notebookId, id } = splitRef(ref);
    await (await this.notebookStore(notebookId)).moveToTrash(id);
  }

  async restore(ref: string): Promise<RestoreResult> {
    const { notebookId, id } = splitRef(ref);
    const result = await (await this.notebookStore(notebookId)).restore(id);
    return { ...result, id: makeRef(notebookId, result.id) };
  }

  async permanentlyDelete(ref: string, options: DeleteOptions = {}): Promise<void> {
    const { notebookId, id } = splitRef(ref);
    await (await this.notebookStore(notebookId)).permanentlyDelete(id, options);
  }

  async emptyTrash(options: DeleteOptions = {}): Promise<{ deletedCount: number }> {
    let deletedCount = 0;
    for (const notebookId of await this.scope()) deletedCount += (await (await this.notebookStore(notebookId)).emptyTrash(options)).deletedCount;
    return { deletedCount };
  }

  async sweepOrphanedImages(options: ImageCleanupOptions = {}): Promise<{ removedCount: number }> {
    let removedCount = 0;
    for (const notebookId of await this.scope()) {
      removedCount += (await (await this.notebookStore(notebookId)).sweepOrphanedImages(options)).removedCount;
    }
    return { removedCount };
  }

  async searchWithSnippets(query: string, options: { includeTrash?: boolean } = {}): Promise<SearchMatch[]> {
    const notebookIds = await this.scope();
    const out: SearchMatch[] = [];
    for (const notebookId of notebookIds) {
      for (const match of await (await this.notebookStore(notebookId)).searchWithSnippets(query, options)) {
        out.push({ ...match, item: { ...match.item, id: makeRef(notebookId, match.item.id) } });
      }
    }
    return notebookIds.length > 1 ? out.sort((a, b) => byNewest(a.item, b.item)) : out;
  }

  // ---- Not tied to a scope ------------------------------------------------

  /** The self-destruct sweep runs over every notebook whatever Codex mode shows; `skipIds` are refs. */
  async trashExpired(
    options: { now?: Date; skipIds?: ReadonlySet<string> } = {},
  ): Promise<{ trashedIds: string[]; nextExpiresAt: string | null }> {
    const skip = options.skipIds;
    const result = await this.root.trashExpiredAll({
      now: options.now,
      skip: skip === undefined ? undefined : (notebookId, id) => skip.has(makeRef(notebookId, id)),
    });
    return { trashedIds: result.trashed.map((t) => makeRef(t.notebookId, t.id)), nextExpiresAt: result.nextExpiresAt };
  }

  async purgeExpiredTrash(options: DeleteOptions & { now?: Date } = {}): Promise<{ purgedIds: string[] }> {
    const result = await this.root.purgeExpiredTrashAll(options);
    return { purgedIds: result.purged.map((p) => makeRef(p.notebookId, p.id)) };
  }

  sweepOrphanedImagesEverywhere(options: ImageCleanupOptions = {}): Promise<{ removedCount: number }> {
    return this.root.sweepOrphanedImagesAll(options);
  }

  exportLibrary(): ReturnType<QuKiStore["exportLibrary"]> {
    return this.root.exportLibrary();
  }

  /** An image goes into the media/ of the notebook the QuKi it is pasted into is in (a new QuKi: where it will be created). */
  async writeImage(bytes: Uint8Array, extension: string, forRef: string | null): Promise<WriteImageResult> {
    const notebookId = forRef === null ? this.createNotebookId : notebookOfRef(forRef);
    return (await this.notebookStore(notebookId)).writeImage(bytes, extension);
  }

  // ---- Notebooks and moving between them -------------------------------------

  async moveToNotebook(ref: string, toNotebook: string): Promise<{ id: string }> {
    const { notebookId, id } = splitRef(ref);
    const result = await this.root.moveToNotebook(id, notebookId, toNotebook);
    return { id: makeRef(toNotebook, result.id) };
  }

  async copyToNotebook(ref: string, toNotebook: string): Promise<{ id: string }> {
    const { notebookId, id } = splitRef(ref);
    const result = await this.root.copyToNotebook(id, notebookId, toNotebook);
    return { id: makeRef(toNotebook, result.id) };
  }

  createNotebook(...args: Parameters<QuKiStore["createNotebook"]>): ReturnType<QuKiStore["createNotebook"]> {
    return this.root.createNotebook(...args);
  }

  updateNotebook(...args: Parameters<QuKiStore["updateNotebook"]>): ReturnType<QuKiStore["updateNotebook"]> {
    return this.root.updateNotebook(...args);
  }

  removeNotebook(...args: Parameters<QuKiStore["removeNotebook"]>): ReturnType<QuKiStore["removeNotebook"]> {
    return this.root.removeNotebook(...args);
  }
}
