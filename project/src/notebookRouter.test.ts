import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { QuKiStore } from "quki-core";
import { NodeFsBackend } from "quki-core/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NotebookRouter, notebookOfRef, linkPrefix, makeRef, splitRef } from "./notebookRouter";

const dirs: string[] = [];
let backend: NodeFsBackend;
let root: QuKiStore;
let router: NotebookRouter;

beforeEach(async () => {
  const dir = await fsp.mkdtemp(path.join(tmpdir(), "quki-router-test-"));
  dirs.push(dir);
  backend = new NodeFsBackend(dir);
  root = new QuKiStore(backend);
  router = new NotebookRouter(root);
});

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fsp.rm(d, { recursive: true, force: true })));
});

async function saveIn(notebookId: string, body: string): Promise<string> {
  const result = await (await root.notebook(notebookId)).save({ id: null, body });
  if (result.status !== "saved") throw new Error("unreachable");
  return makeRef(notebookId, result.id);
}

describe("refs", () => {
  it("name a QuKi by its id in the main folder and by notebook and id elsewhere", () => {
    expect(makeRef("", "abc")).toBe("abc");
    expect(makeRef("Work", "abc")).toBe("Work/abc");
    expect(splitRef("abc")).toEqual({ notebookId: "", id: "abc" });
    expect(splitRef("Work/abc")).toEqual({ notebookId: "Work", id: "abc" });
    expect(notebookOfRef("Work/abc")).toBe("Work");
  });

  it("give the folder prefix of the QuKi's notebook, or of the notebook a new QuKi goes to", () => {
    expect(linkPrefix("Work/abc", "")).toBe("Work/");
    expect(linkPrefix("abc", "Work")).toBe("");
    expect(linkPrefix(null, "Work")).toBe("Work/");
    expect(linkPrefix(null, "")).toBe("");
  });
});

describe("NotebookRouter with Codex mode off", () => {
  beforeEach(async () => {
    await root.createNotebook({ folder: "Work" });
  });

  it("lists every notebook's QuKis, newest first, and creates new ones in the main folder", async () => {
    const main = await saveIn("", "main one");
    await new Promise((r) => setTimeout(r, 15));
    const work = await saveIn("Work", "work one");
    expect((await router.list()).map((q) => q.id)).toEqual([work, main]);

    const created = await router.save({ id: null, body: "fresh" });
    expect(created.status === "saved" && notebookOfRef(created.id)).toBe("");
    expect((await root.listNotebook("")).length).toBe(2);
  });

  it("reads, edits and deletes a QuKi of another notebook in place", async () => {
    const ref = await saveIn("Work", "first");
    const detail = await router.read(ref);
    expect(detail).toMatchObject({ id: ref, body: "first" });
    const saved = await router.save({ id: ref, body: "second", expectedModifiedAt: detail.modifiedAt });
    expect(saved).toMatchObject({ status: "saved", id: ref });
    expect((await (await root.notebook("Work")).read(splitRef(ref).id)).body).toBe("second");
    await router.moveToTrash(ref);
    expect(await router.list()).toEqual([]);
    expect((await router.listTrash()).map((t) => t.id)).toEqual([ref]);
  });

  it("keeps two QuKis with the same id in different notebooks apart", async () => {
    const a = await saveIn("", "in main");
    const b = makeRef("Work", splitRef(a).id);
    await backend.writeTextAtomic(`Work/${splitRef(a).id}.md`, "in work");
    expect((await router.read(a)).body).toBe("in main");
    expect((await router.read(b)).body).toBe("in work");
  });

  it("searches every notebook", async () => {
    await saveIn("", "needle in main");
    await saveIn("Work", "needle in work");
    await saveIn("Work", "nothing");
    const matches = await router.searchWithSnippets("needle");
    expect(matches.map((m) => notebookOfRef(m.item.id)).sort()).toEqual(["", "Work"]);
  });

  it("shows every notebook's trash together and empties all of it", async () => {
    await router.moveToTrash(await saveIn("", "a"));
    await router.moveToTrash(await saveIn("Work", "b"));
    expect((await router.listTrash()).length).toBe(2);
    expect(await router.emptyTrash()).toEqual({ deletedCount: 2 });
    expect(await router.listTrash()).toEqual([]);
  });

  it("uses the main list's order setting", async () => {
    await (await root.notebook("Work")).setListOrder("manual");
    expect(await router.getListOrder()).toBe("newest");
    await router.setListOrder("manual");
    expect(await root.getListOrder()).toBe("manual");
  });
});

describe("NotebookRouter with Codex mode on", () => {
  beforeEach(async () => {
    await root.createNotebook({ folder: "Work" });
    router.setCodex(true);
    await router.refreshNotebooks();
  });

  it("shows only the current notebook and creates new QuKis in it", async () => {
    const main = await saveIn("", "main one");
    const work = await saveIn("Work", "work one");
    expect((await router.list()).map((q) => q.id)).toEqual([main]);
    router.setCurrentNotebook("Work");
    expect((await router.list()).map((q) => q.id)).toEqual([work]);

    const created = await router.save({ id: null, body: "new" });
    expect(created.status === "saved" && notebookOfRef(created.id)).toBe("Work");
    expect(await root.listNotebook("")).toHaveLength(1);
    expect(await root.listNotebook("Work")).toHaveLength(2);
  });

  it("searches, lists the trash and sweeps within the current notebook", async () => {
    await saveIn("", "needle main");
    const work = await saveIn("Work", "needle work");
    await router.moveToTrash(await saveIn("", "bin main"));
    await router.moveToTrash(work);
    router.setCurrentNotebook("Work");
    expect((await router.searchWithSnippets("needle")).map((m) => m.item.id)).toEqual([]);
    expect((await router.listTrash()).map((t) => t.id)).toEqual([work]);
    router.setCurrentNotebook("");
    expect((await router.listTrash()).map((t) => notebookOfRef(t.id))).toEqual([""]);
  });

  it("keeps a list order for each notebook", async () => {
    await router.setListOrder("manual");
    router.setCurrentNotebook("Work");
    expect(await router.getListOrder()).toBe("newest");
    await router.setListOrder("manual");
    expect((await router.refreshNotebooks()).map((b) => b.listOrder)).toEqual(["manual", "manual"]);
    router.setCurrentNotebook("");
    await router.setListOrder("newest");
    expect((await router.refreshNotebooks()).map((b) => b.listOrder)).toEqual(["newest", "manual"]);
  });

  it("sets marks on QuKis of several notebooks at once", async () => {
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

  it("flips within the notebook the open QuKi is in", async () => {
    const work = await saveIn("Work", "work one");
    expect((await router.listOfNotebookOf(work)).map((q) => q.id)).toEqual([work]);
    expect((await router.listOfNotebookOf(null)).map((q) => notebookOfRef(q.id))).toEqual([]);
  });

  describe("the list flipping follows is the QuKi list in its own order (issue #629)", () => {
    const apart = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
    async function three(notebookId: string): Promise<[string, string, string]> {
      const oldest = await saveIn(notebookId, "oldest");
      await apart();
      const middle = await saveIn(notebookId, "middle");
      await apart();
      const newest = await saveIn(notebookId, "newest");
      return [oldest, middle, newest];
    }
    const ids = async (ref: string | null): Promise<string[]> => (await router.listOfNotebookOf(ref)).map((q) => q.id);

    it("puts a pinned QuKi first even when it is the oldest", async () => {
      const [oldest, middle, newest] = await three("");
      expect(await ids(newest)).toEqual([newest, middle, oldest]);
      await root.setMarks(oldest, { pinnedAt: new Date().toISOString() });
      expect(await ids(newest)).toEqual([oldest, newest, middle]);
    });

    it("follows the Manual order, not the modification time", async () => {
      const [oldest, middle, newest] = await three("");
      await router.setListOrder("manual");
      await root.setMarks(newest, { order: 1 });
      await root.setMarks(oldest, { order: 2 });
      await root.setMarks(middle, { order: 3 });
      expect(await ids(middle)).toEqual([newest, oldest, middle]);
    });

    it("honours a dragged position while the QuKi has not changed since", async () => {
      const [oldest, middle, newest] = await three("");
      const stamp = (await root.read(oldest)).modifiedAt;
      await root.setMarks(oldest, { sortAt: new Date(Date.parse((await root.read(newest)).modifiedAt) + 1000).toISOString(), sortAtFor: stamp });
      expect(await ids(middle)).toEqual([oldest, newest, middle]);
    });

    it("follows the same order with Codex mode off, across every notebook", async () => {
      router.setCodex(false);
      const [oldest, middle, newest] = await three("");
      await root.setMarks(oldest, { pinnedAt: new Date().toISOString() });
      expect(await ids(null)).toEqual([oldest, newest, middle]);
      expect(await ids(middle)).toEqual([oldest, newest, middle]);
    });

    it("uses the open QuKi's own notebook and its list order with Codex mode on", async () => {
      await root.updateNotebook("Work", { listOrder: "manual" });
      const [oldest, middle, newest] = await three("Work");
      const work = await root.notebook("Work");
      await work.setMarks(splitRef(newest).id, { order: 1 });
      await work.setMarks(splitRef(oldest).id, { order: 2 });
      await work.setMarks(splitRef(middle).id, { order: 3 });
      router.setCodex(true);
      router.setCurrentNotebook("Work");
      expect(await ids(middle)).toEqual([newest, oldest, middle]);
    });
  });

  it("falls back to the main folder when the current notebook is gone", async () => {
    router.setCurrentNotebook("Work");
    await root.removeNotebook("Work");
    expect(await router.list()).toEqual([]);
    expect(router.currentNotebook).toBe("");
    expect(router.createNotebookId).toBe("");
  });

  it("moves and copies by ref, returning the new ref", async () => {
    const ref = await saveIn("", "travelling");
    const moved = await router.moveToNotebook(ref, "Work");
    expect(notebookOfRef(moved.id)).toBe("Work");
    expect((await router.read(moved.id)).body).toBe("travelling");
    const copied = await router.copyToNotebook(moved.id, "");
    expect(notebookOfRef(copied.id)).toBe("");
    expect((await router.read(copied.id)).body).toBe("travelling");
    expect((await router.read(moved.id)).body).toBe("travelling");
  });

  it("writes a pasted image into the notebook of the QuKi it is pasted into, or the current notebook for a new one", async () => {
    const work = await saveIn("Work", "w");
    const png = new Uint8Array([1, 2, 3]);
    const forWork = await router.writeImage(png, "png", work);
    expect(await backend.exists(`Work/${forWork.relativePath}`)).toBe(true);
    router.setCurrentNotebook("Work");
    const forNew = await router.writeImage(png, "png", null);
    expect(await backend.exists(`Work/${forNew.relativePath}`)).toBe(true);
    expect(await backend.exists(forNew.relativePath)).toBe(false);
  });
});

describe("NotebookRouter with any mode", () => {
  it("sweeps self-destruct and trash over every notebook whichever notebook is shown", async () => {
    await root.createNotebook({ folder: "Work" });
    router.setCodex(true);
    const work = await saveIn("Work", "due");
    await router.setMarks(work, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    const result = await router.trashExpired();
    expect(result.trashedIds).toEqual([work]);
    router.setCurrentNotebook("Work");
    expect((await router.listTrash()).map((t) => t.id)).toEqual([work]);
  });

  it("keeps an open QuKi out of the sweep by ref", async () => {
    await root.createNotebook({ folder: "Work" });
    const work = await saveIn("Work", "due");
    await router.setMarks(work, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect((await router.trashExpired({ skipIds: new Set([work]) })).trashedIds).toEqual([]);
  });

  it("hasAny is true when any notebook holds a QuKi", async () => {
    await root.createNotebook({ folder: "Work" });
    expect(await router.hasAny()).toBe(false);
    await saveIn("Work", "x");
    expect(await router.hasAny()).toBe(true);
  });
});
