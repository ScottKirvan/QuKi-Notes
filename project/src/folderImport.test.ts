import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { QuKiStore } from "quki-core";
import { NodeFsBackend } from "quki-core/node";
import { afterEach, describe, expect, it } from "vitest";

import { NotebookRouter } from "./notebookRouter";
import { folderNameFor, importFolderAsNotebook, importableFiles, readFolderThrough } from "./folderImport";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fsp.rm(d, { recursive: true, force: true })));
});

async function makeDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(tmpdir(), "quki-folder-import-"));
  dirs.push(dir);
  return dir;
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("folderNameFor", () => {
  it("keeps a plain name, cleans an unsafe one and never returns an empty or reserved one", () => {
    expect(folderNameFor("Old notes")).toBe("Old notes");
    expect(folderNameFor("a/b:c")).toBe("a_b_c");
    expect(folderNameFor("..hidden. ")).toBe("hidden");
    expect(folderNameFor("")).toBe("Imported");
    expect(folderNameFor("media")).toBe("Imported");
    expect(folderNameFor("x.md")).toBe("Imported");
  });
});

describe("importableFiles", () => {
  it("takes top-level .md files and files directly in media/, and nothing else", () => {
    const names = importableFiles(
      ["a.md", "B.MD", ".h.md", "t.txt", "sub/c.md", "media/p.png", "media/.x", "media/deep/q.png", ".meta/a.json"].map((p) => ({
        path: p,
        bytes: bytes(""),
      })),
    ).map((f) => f.path);
    expect(names).toEqual(["a.md", "B.MD", "media/p.png"]);
  });
});

describe("importFolderAsNotebook", () => {
  it("copies the QuKis and images into a new marked notebook and lists them as that notebook", async () => {
    const root = await makeDir();
    const store = new QuKiStore(new NodeFsBackend(root));
    const router = new NotebookRouter(store);
    const notebook = await importFolderAsNotebook(
      { backend: new NodeFsBackend(root), router },
      {
        name: "Old notes",
        files: [
          { path: "a.md", bytes: bytes("alpha ![p](media/p.png)") },
          { path: "media/p.png", bytes: new Uint8Array([1, 2, 3]) },
          { path: "skip.txt", bytes: bytes("no") },
        ],
      },
    );
    expect(notebook).toMatchObject({ id: "Old notes", name: "Old notes" });
    expect((await store.listNotebook("Old notes")).map((q) => q.id)).toEqual(["a"]);
    expect((await (await store.notebook("Old notes")).read("a")).body).toContain("alpha");
    expect([...(await new NodeFsBackend(root).readBinary("Old notes/media/p.png"))]).toEqual([1, 2, 3]);
    await expect(fsp.access(path.join(root, "Old notes", "skip.txt"))).rejects.toThrow();
  });

  it("numbers the folder when its name is taken and never overwrites", async () => {
    const root = await makeDir();
    const store = new QuKiStore(new NodeFsBackend(root));
    const router = new NotebookRouter(store);
    const deps = { backend: new NodeFsBackend(root), router };
    await importFolderAsNotebook(deps, { name: "Notes", files: [{ path: "a.md", bytes: bytes("one") }] });
    const second = await importFolderAsNotebook(deps, { name: "Notes", files: [{ path: "a.md", bytes: bytes("two") }] });
    expect(second?.id).toBe("Notes 2");
    expect((await (await store.notebook("Notes")).read("a")).body).toBe("one");
    expect((await (await store.notebook("Notes 2")).read("a")).body).toBe("two");
  });

  it("does nothing for a folder with no QuKi", async () => {
    const root = await makeDir();
    const router = new NotebookRouter(new QuKiStore(new NodeFsBackend(root)));
    const result = await importFolderAsNotebook(
      { backend: new NodeFsBackend(root), router },
      { name: "Empty", files: [{ path: "media/p.png", bytes: bytes("x") }] },
    );
    expect(result).toBeNull();
    expect(await fsp.readdir(root)).toEqual([]);
  });
});

describe("readFolderThrough", () => {
  it("reads .md files and media/ files through a backend rooted at the folder", async () => {
    const dir = await makeDir();
    await fsp.mkdir(path.join(dir, "media", "deep"), { recursive: true });
    await fsp.writeFile(path.join(dir, "a.md"), "alpha");
    await fsp.writeFile(path.join(dir, "x.txt"), "x");
    await fsp.writeFile(path.join(dir, "media", "p.png"), new Uint8Array([7]));
    const picked = await readFolderThrough(new NodeFsBackend(dir), "Dir");
    expect(picked.files.map((f) => f.path).sort()).toEqual(["a.md", "media/p.png"]);
  });
});
