import {
  MAIN_BOOK_ID,
  NotFoundError,
  type BookInfo,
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
 * A QuKi is named across books by its ref: the bare id in the main folder,
 * `<book folder>/<id>` in any other book. A QuKi id never holds a slash
 * (core's id check) and neither does a book folder, so a ref splits one way
 * only and two books can hold the same id without the app confusing them.
 */
export function makeRef(bookId: string, id: string): string {
  return bookId === MAIN_BOOK_ID ? id : `${bookId}/${id}`;
}

export function splitRef(ref: string): { bookId: string; id: string } {
  const slash = ref.indexOf("/");
  return slash < 0 ? { bookId: MAIN_BOOK_ID, id: ref } : { bookId: ref.slice(0, slash), id: ref.slice(slash + 1) };
}

export function bookOfRef(ref: string): string {
  return splitRef(ref).bookId;
}

/** The folder prefix a QuKi's own relative links (`media/x.png`) are under, from the root folder. */
export function linkPrefix(ref: string | null, fallbackBook: string): string {
  const bookId = ref === null ? fallbackBook : bookOfRef(ref);
  return bookId === MAIN_BOOK_ID ? "" : `${bookId}/`;
}

/**
 * The part of QuKiStore the screens use, with refs where QuKiStore has ids.
 * With Codex mode off every call spans every book; with it on, the list,
 * search, Trash and list order are the current book's, and a QuKi created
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

export class BookRouter implements RoutedStore {
  private codex = false;
  private current: string = MAIN_BOOK_ID;
  private known: BookInfo[] = [];

  constructor(private readonly root: QuKiStore) {}

  // ---- Which books the screens look at -----------------------------------

  get codexOn(): boolean {
    return this.codex;
  }

  setCodex(on: boolean): void {
    this.codex = on;
  }

  get currentBook(): string {
    return this.current;
  }

  setCurrentBook(bookId: string): void {
    this.current = bookId;
  }

  /** The books as of the last refreshBooks(), in tab order, for code that cannot wait. */
  get books(): readonly BookInfo[] {
    return this.known;
  }

  async refreshBooks(): Promise<BookInfo[]> {
    this.known = await this.root.listBooks();
    if (!this.known.some((b) => b.id === this.current)) this.current = MAIN_BOOK_ID;
    return this.known;
  }

  /** Where a new QuKi is created: the current book with Codex mode on, the main folder with it off. */
  get createBookId(): string {
    return this.codex ? this.current : MAIN_BOOK_ID;
  }

  /** The book the Settings list order row and the list's own order belong to. */
  private get orderBookId(): string {
    return this.codex ? this.current : MAIN_BOOK_ID;
  }

  private async scope(): Promise<string[]> {
    if (!this.codex) return (await this.root.listBooks()).map((b) => b.id);
    try {
      await this.root.book(this.current);
      return [this.current];
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      this.current = MAIN_BOOK_ID;
      return [MAIN_BOOK_ID];
    }
  }

  private async bookStore(bookId: string): Promise<QuKiStore> {
    return this.root.book(bookId);
  }

  async hasAny(): Promise<boolean> {
    for (const { id } of await this.root.listBooks()) {
      if ((await (await this.bookStore(id)).list()).length > 0) return true;
    }
    return false;
  }

  // ---- RoutedStore --------------------------------------------------------

  async list(): Promise<QuKiSummary[]> {
    return this.listBooksIn(await this.scope());
  }

  /** The QuKis of the book `ref` is in, for flipping between them. */
  async listOfBookOf(ref: string | null): Promise<QuKiSummary[]> {
    if (!this.codex || ref === null) return this.list();
    return this.listBooksIn([bookOfRef(ref)]);
  }

  private async listBooksIn(bookIds: string[]): Promise<QuKiSummary[]> {
    const out: QuKiSummary[] = [];
    for (const bookId of bookIds) {
      for (const item of await (await this.bookStore(bookId)).list()) out.push({ ...item, id: makeRef(bookId, item.id) });
    }
    return bookIds.length > 1 ? out.sort(byNewest) : out;
  }

  async listTrash(): Promise<TrashedQuKiSummary[]> {
    const bookIds = await this.scope();
    const out: TrashedQuKiSummary[] = [];
    for (const bookId of bookIds) {
      for (const item of await (await this.bookStore(bookId)).listTrash()) out.push({ ...item, id: makeRef(bookId, item.id) });
    }
    return bookIds.length > 1 ? out.sort(byNewest) : out;
  }

  async read(ref: string): Promise<QuKiDetail> {
    const { bookId, id } = splitRef(ref);
    return { ...(await (await this.bookStore(bookId)).read(id)), id: ref };
  }

  async readTrash(ref: string): Promise<QuKiDetail> {
    const { bookId, id } = splitRef(ref);
    return { ...(await (await this.bookStore(bookId)).readTrash(id)), id: ref };
  }

  async save(params: SaveParams): Promise<SaveResult> {
    const bookId = params.id === null ? this.createBookId : bookOfRef(params.id);
    const store = await this.bookStore(bookId);
    const result = await store.save({ ...params, id: params.id === null ? null : splitRef(params.id).id });
    if (result.status === "skipped-empty") return { ...result, id: result.id === null ? null : makeRef(bookId, result.id) };
    return { ...result, id: makeRef(bookId, result.id) };
  }

  async setMarks(ref: string, patch: MarksPatch): Promise<QuKiMarks> {
    const { bookId, id } = splitRef(ref);
    return (await this.bookStore(bookId)).setMarks(id, patch);
  }

  async setMarksMany(patches: ReadonlyMap<string, MarksPatch>): Promise<void> {
    const perBook = new Map<string, Map<string, MarksPatch>>();
    for (const [ref, patch] of patches) {
      const { bookId, id } = splitRef(ref);
      const group = perBook.get(bookId) ?? new Map<string, MarksPatch>();
      group.set(id, patch);
      perBook.set(bookId, group);
    }
    for (const [bookId, group] of perBook) await (await this.bookStore(bookId)).setMarksMany(group);
  }

  async getListOrder(): Promise<ListOrder> {
    await this.scope();
    return (await this.bookStore(this.orderBookId)).getListOrder();
  }

  async setListOrder(order: ListOrder): Promise<void> {
    await this.scope();
    await (await this.bookStore(this.orderBookId)).setListOrder(order);
  }

  async moveToTrash(ref: string): Promise<void> {
    const { bookId, id } = splitRef(ref);
    await (await this.bookStore(bookId)).moveToTrash(id);
  }

  async restore(ref: string): Promise<RestoreResult> {
    const { bookId, id } = splitRef(ref);
    const result = await (await this.bookStore(bookId)).restore(id);
    return { ...result, id: makeRef(bookId, result.id) };
  }

  async permanentlyDelete(ref: string, options: DeleteOptions = {}): Promise<void> {
    const { bookId, id } = splitRef(ref);
    await (await this.bookStore(bookId)).permanentlyDelete(id, options);
  }

  async emptyTrash(options: DeleteOptions = {}): Promise<{ deletedCount: number }> {
    let deletedCount = 0;
    for (const bookId of await this.scope()) deletedCount += (await (await this.bookStore(bookId)).emptyTrash(options)).deletedCount;
    return { deletedCount };
  }

  async sweepOrphanedImages(options: ImageCleanupOptions = {}): Promise<{ removedCount: number }> {
    let removedCount = 0;
    for (const bookId of await this.scope()) {
      removedCount += (await (await this.bookStore(bookId)).sweepOrphanedImages(options)).removedCount;
    }
    return { removedCount };
  }

  async searchWithSnippets(query: string, options: { includeTrash?: boolean } = {}): Promise<SearchMatch[]> {
    const bookIds = await this.scope();
    const out: SearchMatch[] = [];
    for (const bookId of bookIds) {
      for (const match of await (await this.bookStore(bookId)).searchWithSnippets(query, options)) {
        out.push({ ...match, item: { ...match.item, id: makeRef(bookId, match.item.id) } });
      }
    }
    return bookIds.length > 1 ? out.sort((a, b) => byNewest(a.item, b.item)) : out;
  }

  // ---- Not tied to a scope ------------------------------------------------

  /** The self-destruct sweep runs over every book whatever Codex mode shows; `skipIds` are refs. */
  async trashExpired(
    options: { now?: Date; skipIds?: ReadonlySet<string> } = {},
  ): Promise<{ trashedIds: string[]; nextExpiresAt: string | null }> {
    const skip = options.skipIds;
    const result = await this.root.trashExpiredAll({
      now: options.now,
      skip: skip === undefined ? undefined : (bookId, id) => skip.has(makeRef(bookId, id)),
    });
    return { trashedIds: result.trashed.map((t) => makeRef(t.bookId, t.id)), nextExpiresAt: result.nextExpiresAt };
  }

  async purgeExpiredTrash(options: DeleteOptions & { now?: Date } = {}): Promise<{ purgedIds: string[] }> {
    const result = await this.root.purgeExpiredTrashAll(options);
    return { purgedIds: result.purged.map((p) => makeRef(p.bookId, p.id)) };
  }

  sweepOrphanedImagesEverywhere(options: ImageCleanupOptions = {}): Promise<{ removedCount: number }> {
    return this.root.sweepOrphanedImagesAll(options);
  }

  exportLibrary(): ReturnType<QuKiStore["exportLibrary"]> {
    return this.root.exportLibrary();
  }

  /** An image goes into the media/ of the book the QuKi it is pasted into is in (a new QuKi: where it will be created). */
  async writeImage(bytes: Uint8Array, extension: string, forRef: string | null): Promise<WriteImageResult> {
    const bookId = forRef === null ? this.createBookId : bookOfRef(forRef);
    return (await this.bookStore(bookId)).writeImage(bytes, extension);
  }

  // ---- Books and moving between them -------------------------------------

  async moveToBook(ref: string, toBook: string): Promise<{ id: string }> {
    const { bookId, id } = splitRef(ref);
    const result = await this.root.moveToBook(id, bookId, toBook);
    return { id: makeRef(toBook, result.id) };
  }

  async copyToBook(ref: string, toBook: string): Promise<{ id: string }> {
    const { bookId, id } = splitRef(ref);
    const result = await this.root.copyToBook(id, bookId, toBook);
    return { id: makeRef(toBook, result.id) };
  }

  createBook(...args: Parameters<QuKiStore["createBook"]>): ReturnType<QuKiStore["createBook"]> {
    return this.root.createBook(...args);
  }

  updateBook(...args: Parameters<QuKiStore["updateBook"]>): ReturnType<QuKiStore["updateBook"]> {
    return this.root.updateBook(...args);
  }

  removeBook(...args: Parameters<QuKiStore["removeBook"]>): ReturnType<QuKiStore["removeBook"]> {
    return this.root.removeBook(...args);
  }
}
