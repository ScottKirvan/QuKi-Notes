import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { QuKiStore } from "quki-core";
import { NodeFsBackend } from "quki-core/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BookRouter, bookOfRef, linkPrefix, makeRef, splitRef } from "./bookRouter";

const dirs: string[] = [];
let backend: NodeFsBackend;
let root: QuKiStore;
let router: BookRouter;

beforeEach(async () => {
  const dir = await fsp.mkdtemp(path.join(tmpdir(), "quki-router-test-"));
  dirs.push(dir);
  backend = new NodeFsBackend(dir);
  root = new QuKiStore(backend);
  router = new BookRouter(root);
});

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fsp.rm(d, { recursive: true, force: true })));
});

async function saveIn(bookId: string, body: string): Promise<string> {
  const result = await (await root.book(bookId)).save({ id: null, body });
  if (result.status !== "saved") throw new Error("unreachable");
  return makeRef(bookId, result.id);
}

describe("refs", () => {
  it("name a QuKi by its id in the main folder and by book and id elsewhere", () => {
    expect(makeRef("", "abc")).toBe("abc");
    expect(makeRef("Work", "abc")).toBe("Work/abc");
    expect(splitRef("abc")).toEqual({ bookId: "", id: "abc" });
    expect(splitRef("Work/abc")).toEqual({ bookId: "Work", id: "abc" });
    expect(bookOfRef("Work/abc")).toBe("Work");
  });

  it("give the folder prefix of the QuKi's book, or of the book a new QuKi goes to", () => {
    expect(linkPrefix("Work/abc", "")).toBe("Work/");
    expect(linkPrefix("abc", "Work")).toBe("");
    expect(linkPrefix(null, "Work")).toBe("Work/");
    expect(linkPrefix(null, "")).toBe("");
  });
});

describe("BookRouter with Codex mode off", () => {
  beforeEach(async () => {
    await root.createBook({ folder: "Work" });
  });

  it("lists every book's QuKis, newest first, and creates new ones in the main folder", async () => {
    const main = await saveIn("", "main one");
    await new Promise((r) => setTimeout(r, 15));
    const work = await saveIn("Work", "work one");
    expect((await router.list()).map((q) => q.id)).toEqual([work, main]);

    const created = await router.save({ id: null, body: "fresh" });
    expect(created.status === "saved" && bookOfRef(created.id)).toBe("");
    expect((await root.listBook("")).length).toBe(2);
  });

  it("reads, edits and deletes a QuKi of another book in place", async () => {
    const ref = await saveIn("Work", "first");
    const detail = await router.read(ref);
    expect(detail).toMatchObject({ id: ref, body: "first" });
    const saved = await router.save({ id: ref, body: "second", expectedModifiedAt: detail.modifiedAt });
    expect(saved).toMatchObject({ status: "saved", id: ref });
    expect((await (await root.book("Work")).read(splitRef(ref).id)).body).toBe("second");
    await router.moveToTrash(ref);
    expect(await router.list()).toEqual([]);
    expect((await router.listTrash()).map((t) => t.id)).toEqual([ref]);
  });

  it("keeps two QuKis with the same id in different books apart", async () => {
    const a = await saveIn("", "in main");
    const b = makeRef("Work", splitRef(a).id);
    await backend.writeTextAtomic(`Work/${splitRef(a).id}.md`, "in work");
    expect((await router.read(a)).body).toBe("in main");
    expect((await router.read(b)).body).toBe("in work");
  });

  it("searches every book", async () => {
    await saveIn("", "needle in main");
    await saveIn("Work", "needle in work");
    await saveIn("Work", "nothing");
    const matches = await router.searchWithSnippets("needle");
    expect(matches.map((m) => bookOfRef(m.item.id)).sort()).toEqual(["", "Work"]);
  });

  it("shows every book's trash together and empties all of it", async () => {
    await router.moveToTrash(await saveIn("", "a"));
    await router.moveToTrash(await saveIn("Work", "b"));
    expect((await router.listTrash()).length).toBe(2);
    expect(await router.emptyTrash()).toEqual({ deletedCount: 2 });
    expect(await router.listTrash()).toEqual([]);
  });

  it("uses the main list's order setting", async () => {
    await (await root.book("Work")).setListOrder("manual");
    expect(await router.getListOrder()).toBe("newest");
    await router.setListOrder("manual");
    expect(await root.getListOrder()).toBe("manual");
  });
});

describe("BookRouter with Codex mode on", () => {
  beforeEach(async () => {
    await root.createBook({ folder: "Work" });
    router.setCodex(true);
    await router.refreshBooks();
  });

  it("shows only the current book and creates new QuKis in it", async () => {
    const main = await saveIn("", "main one");
    const work = await saveIn("Work", "work one");
    expect((await router.list()).map((q) => q.id)).toEqual([main]);
    router.setCurrentBook("Work");
    expect((await router.list()).map((q) => q.id)).toEqual([work]);

    const created = await router.save({ id: null, body: "new" });
    expect(created.status === "saved" && bookOfRef(created.id)).toBe("Work");
    expect(await root.listBook("")).toHaveLength(1);
    expect(await root.listBook("Work")).toHaveLength(2);
  });

  it("searches, lists the trash and sweeps within the current book", async () => {
    await saveIn("", "needle main");
    const work = await saveIn("Work", "needle work");
    await router.moveToTrash(await saveIn("", "bin main"));
    await router.moveToTrash(work);
    router.setCurrentBook("Work");
    expect((await router.searchWithSnippets("needle")).map((m) => m.item.id)).toEqual([]);
    expect((await router.listTrash()).map((t) => t.id)).toEqual([work]);
    router.setCurrentBook("");
    expect((await router.listTrash()).map((t) => bookOfRef(t.id))).toEqual([""]);
  });

  it("keeps a list order for each book", async () => {
    await router.setListOrder("manual");
    router.setCurrentBook("Work");
    expect(await router.getListOrder()).toBe("newest");
    await router.setListOrder("manual");
    expect((await router.refreshBooks()).map((b) => b.listOrder)).toEqual(["manual", "manual"]);
    router.setCurrentBook("");
    await router.setListOrder("newest");
    expect((await router.refreshBooks()).map((b) => b.listOrder)).toEqual(["newest", "manual"]);
  });

  it("sets marks on QuKis of several books at once", async () => {
    const a = await saveIn("", "a");
    const b = await saveIn("Work", "b");
    const at = new Date().toISOString();
    await router.setMarksMany(
      new Map([
        [a, { pinnedAt: at }],
        [b, { pinnedAt: at }],
      ]),
    );
    expect((await router.read(a)).marks.pinnedAt).toBe(at);
    expect((await router.read(b)).marks.pinnedAt).toBe(at);
  });

  it("flips within the book the open QuKi is in", async () => {
    const work = await saveIn("Work", "work one");
    expect((await router.listOfBookOf(work)).map((q) => q.id)).toEqual([work]);
    expect((await router.listOfBookOf(null)).map((q) => bookOfRef(q.id))).toEqual([]);
  });

  it("falls back to the main folder when the current book is gone", async () => {
    router.setCurrentBook("Work");
    await root.removeBook("Work");
    expect(await router.list()).toEqual([]);
    expect(router.currentBook).toBe("");
    expect(router.createBookId).toBe("");
  });

  it("moves and copies by ref, returning the new ref", async () => {
    const ref = await saveIn("", "travelling");
    const moved = await router.moveToBook(ref, "Work");
    expect(bookOfRef(moved.id)).toBe("Work");
    expect((await router.read(moved.id)).body).toBe("travelling");
    const copied = await router.copyToBook(moved.id, "");
    expect(bookOfRef(copied.id)).toBe("");
    expect((await router.read(copied.id)).body).toBe("travelling");
    expect((await router.read(moved.id)).body).toBe("travelling");
  });

  it("writes a pasted image into the book of the QuKi it is pasted into, or the current book for a new one", async () => {
    const work = await saveIn("Work", "w");
    const png = new Uint8Array([1, 2, 3]);
    const forWork = await router.writeImage(png, "png", work);
    expect(await backend.exists(`Work/${forWork.relativePath}`)).toBe(true);
    router.setCurrentBook("Work");
    const forNew = await router.writeImage(png, "png", null);
    expect(await backend.exists(`Work/${forNew.relativePath}`)).toBe(true);
    expect(await backend.exists(forNew.relativePath)).toBe(false);
  });
});

describe("BookRouter with any mode", () => {
  it("sweeps self-destruct and trash over every book whichever book is shown", async () => {
    await root.createBook({ folder: "Work" });
    router.setCodex(true);
    const work = await saveIn("Work", "due");
    await router.setMarks(work, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    const result = await router.trashExpired();
    expect(result.trashedIds).toEqual([work]);
    router.setCurrentBook("Work");
    expect((await router.listTrash()).map((t) => t.id)).toEqual([work]);
  });

  it("keeps an open QuKi out of the sweep by ref", async () => {
    await root.createBook({ folder: "Work" });
    const work = await saveIn("Work", "due");
    await router.setMarks(work, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect((await router.trashExpired({ skipIds: new Set([work]) })).trashedIds).toEqual([]);
  });

  it("hasAny is true when any book holds a QuKi", async () => {
    await root.createBook({ folder: "Work" });
    expect(await router.hasAny()).toBe(false);
    await saveIn("Work", "x");
    expect(await router.hasAny()).toBe(true);
  });
});
