import { chromium, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const head = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { qukiView: { state: { selection: { main: { head: number } } } } }).qukiView.state.selection.main.head);

const setHead = (page: Page, offset: number): Promise<void> =>
  page.evaluate((o) => (window as unknown as { qukiView: { dispatch(spec: unknown): void } }).qukiView.dispatch({ selection: { anchor: o } }), offset);

/** The .md files in OPFS: name -> modification time. */
const mdFiles = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    const out: Record<string, number> = {};
    for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (handle.kind === "file" && name.endsWith(".md")) out[name] = (await (handle as FileSystemFileHandle).getFile()).lastModified;
    }
    return out;
  });

const sidecarCaret = (page: Page, mdName: string): Promise<number | null> =>
  page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    try {
      const meta = await dir.getDirectoryHandle(".meta");
      const file = await (await meta.getFileHandle(name.replace(/\.md$/, ".json"))).getFile();
      const data = JSON.parse(await file.text()) as { caret?: number };
      return data.caret ?? null;
    } catch {
      return null;
    }
  }, mdName);

async function openFromList(page: Page, text: string | RegExp): Promise<void> {
  await page.click("#btn-quki-list");
  await page.locator("#view-list .list-row-preview", { hasText: text }).click();
  await page.waitForSelector("#view-list", { state: "hidden" });
}

const { server, url } = await serveDist();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(url);
  await page.waitForSelector(".cm-content");

  // A fresh QuKi opens with the caret at the start, in edit mode.
  assert((await head(page)) === 0, "a fresh QuKi should have the caret at the start");
  assert(await page.evaluate(() => document.activeElement?.closest(".cm-content") !== null), "a fresh QuKi should take focus");
  console.log("[e2e-caretMemory] PASS: a fresh QuKi opens with the caret at the start");

  const bodyA = "Caret alpha, a line long enough to move around in";
  await clickFirstLine(page);
  await page.keyboard.type(bodyA);
  await page.click("#btn-quki-list");
  await page.locator("#view-list .list-row-preview", { hasText: "Caret alpha" }).waitFor();
  await page.locator("#view-list .new-btn").click();
  await page.waitForSelector("#view-list", { state: "hidden" });
  await clickFirstLine(page);
  await page.keyboard.type("Caret bravo, the second QuKi");
  await page.click("#btn-quki-list");
  await page.locator("#view-list .list-row-preview", { hasText: "Caret bravo" }).waitFor();

  // Open A, move the caret, leave: reopening puts it back.
  const before = await mdFiles(page);
  await page.locator("#view-list .list-row-preview", { hasText: "Caret alpha" }).click();
  await page.waitForSelector("#view-list", { state: "hidden" });
  assert((await head(page)) === bodyA.length, "QuKi A should open where typing left the caret, at its end");
  await setHead(page, 12);
  await openFromList(page, "Caret bravo");
  assert((await head(page)) === "Caret bravo, the second QuKi".length, "the other QuKi has its own caret");
  await openFromList(page, "Caret alpha");
  assert((await head(page)) === 12, `QuKi A should reopen at 12, got ${await head(page)}`);
  console.log("[e2e-caretMemory] PASS: a QuKi reopens at the caret it was left with");

  // The .md file's modification time is not touched by saving the caret.
  const after = await mdFiles(page);
  for (const [name, mtime] of Object.entries(before)) {
    assert(after[name] === mtime, `${name}: modification time changed from ${mtime} to ${after[name]}`);
  }
  const savedCarets = await Promise.all(Object.keys(after).map((n) => sidecarCaret(page, n)));
  assert(savedCarets.includes(12), `the caret should be in a sidecar, got ${JSON.stringify(savedCarets)}`);
  console.log("[e2e-caretMemory] PASS: saving the caret leaves the .md files' modification times alone");

  // It survives a reload (leaving by backgrounding flushes it).
  await setHead(page, 20);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector(".cm-content");
  await openFromList(page, "Caret alpha");
  assert((await head(page)) === 20, `after a reload QuKi A should open at 20, got ${await head(page)}`);
  console.log("[e2e-caretMemory] PASS: the caret survives backgrounding and a reload");

  // Text shortened outside the app: the caret is clamped.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (handle.kind !== "file" || !name.endsWith(".md")) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      if (!(await file.text()).includes("Caret alpha")) continue;
      const w = await (handle as FileSystemFileHandle).createWritable();
      await w.write("Caret");
      await w.close();
    }
  });
  await page.reload();
  await page.waitForSelector(".cm-content");
  await openFromList(page, /^Caret$/);
  const body = await page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
  assert(body === "Caret", `expected the shortened text, got ${JSON.stringify(body)}`);
  assert((await head(page)) === 5, `a stored 20 in a 5-character text should clamp to 5, got ${await head(page)}`);
  console.log("[e2e-caretMemory] PASS: a caret past the end of a shortened text is clamped");
} finally {
  await browser.close();
  server.close();
}
