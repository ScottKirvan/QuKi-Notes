import { chromium, type Page } from "playwright";
import { clickMenuEntry } from "./menu.ts";
import { assert, serveDist } from "./serveDist.ts";

const UNREADABLE = "Could not read this QuKi";

async function typeNew(page: Page, text: string): Promise<void> {
  await page.click(".cm-content");
  await page.keyboard.press("Control+A");
  if (text === "") await page.keyboard.press("Backspace");
  else await page.keyboard.type(text);
  await page.waitForTimeout(2500);
}

async function newFromList(page: Page): Promise<void> {
  await page.click("#view-list .new-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
}

async function previews(page: Page, view: string): Promise<string[]> {
  return page.locator(`${view} .list-row-preview`).allTextContents();
}

async function failureLog(page: Page): Promise<string> {
  return page.evaluate(() => localStorage.getItem("quki.failureLog") ?? "");
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    for (const scheme of ["dark", "light"] as const) {
      for (const codex of [false, true]) {
        const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 360, height: 700 } });
        const page = await context.newPage();
        const tag = `[e2e-unreadable ${scheme} codex=${codex}]`;
        await page.addInitScript(() => {
          const w = window as unknown as Record<string, unknown>;
          w.__rejections = [];
          window.addEventListener("unhandledrejection", (e) => (w.__rejections as string[]).push(String(e.reason)));
        });
        await page.goto(url);
        await page.waitForSelector(".cm-content");

        const marker = `UNREADABLEMARKER${Date.now()}`;
        await typeNew(page, `${marker}\nsecond line needle`);
        await page.click("#btn-quki-list");
        await newFromList(page);
        await typeNew(page, "empty then cleared");
        await typeNew(page, "");
        await page.click("#btn-quki-list");
        await newFromList(page);
        await typeNew(page, "healthy row");
        await page.click("#btn-quki-list");
        await page.locator("#view-list .list-row").nth(2).waitFor();

        if (codex) {
          await page.click("#view-list .settings-btn");
          await page.waitForSelector("#view-settings:not([hidden])");
          await page.locator("#view-settings .codex-mode-toggle").check();
          await page.click("#view-settings .back-btn");
          await page.waitForSelector("#view-list:not([hidden])");
        }

        const fileName = await page.evaluate(async (m) => {
          async function walk(dir: FileSystemDirectoryHandle): Promise<string | null> {
            for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
              if (handle.kind === "directory") {
                const found = await walk(handle as FileSystemDirectoryHandle);
                if (found) return found;
              } else if (name.endsWith(".md") && (await (await (handle as FileSystemFileHandle).getFile()).text()).includes(m)) return name;
            }
            return null;
          }
          return walk(await navigator.storage.getDirectory());
        }, marker);
        assert(fileName !== null, "could not find the seeded file in OPFS");
        await page.evaluate((name) => {
          const original = FileSystemFileHandle.prototype.getFile;
          FileSystemFileHandle.prototype.getFile = function (this: FileSystemFileHandle) {
            const stack = new Error().stack ?? "";
            // list() and stat() also open the file; only a preview read fails, so the search itself (matchBodies) still matches.
            if (this.name === name && stack.includes("readText") && !stack.includes("matchBodies")) {
              return Promise.reject(new DOMException("simulated read failure", "NotReadableError"));
            }
            return original.call(this);
          };
        }, fileName);

        // List
        await page.click("#view-list .back-btn");
        await page.waitForSelector("#view-editor:not([hidden])");
        await page.click("#btn-quki-list");
        await page.waitForFunction((u) => [...document.querySelectorAll("#view-list .list-row-preview")].some((el) => el.textContent === u), UNREADABLE);
        let texts = await previews(page, "#view-list");
        assert(texts.includes(UNREADABLE), `list should show the unreadable row, got ${JSON.stringify(texts)}`);
        assert(texts.includes("(empty)"), `a cleared QuKi must still show (empty), got ${JSON.stringify(texts)}`);
        assert(texts.includes("healthy row"), `healthy row missing, got ${JSON.stringify(texts)}`);
        assert(texts.filter((t) => t === "(empty)").length === 1, "the unreadable QuKi must not show (empty)");
        const bad = page.locator("#view-list .list-row-content[data-state=unreadable]");
        assert((await bad.count()) === 1, "exactly one row is marked unreadable");
        const badColour = await bad.locator(".list-row-preview").evaluate((el) => getComputedStyle(el).color);
        const normalColour = await page.locator("#view-list .list-row-preview:not(.list-row-preview-unreadable)").first().evaluate((el) => getComputedStyle(el).color);
        assert(badColour !== normalColour, "unreadable row must look different from a normal row");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert(overflow <= 0, `no horizontal overflow at 360px, got ${overflow}`);
        console.log(`${tag} PASS: list shows the unreadable state, (empty) stays for the cleared QuKi`);

        // Search: the match is on line 2, so the preview is read again and fails.
        await page.fill("#view-list .search-input", "needle");
        await page.waitForFunction((u) => document.querySelector("#view-list .list-row-preview")?.textContent === u, UNREADABLE);
        console.log(`${tag} PASS: search shows the unreadable state`);
        await page.fill("#view-list .search-input", "");
        await page.locator("#view-list .list-row").nth(2).waitFor();

        const raw = await failureLog(page);
        assert(raw.includes("list-preview-read"), `the failure must be recorded, got ${raw}`);
        assert(!raw.includes(marker) && !raw.includes(fileName.replace(/\.md$/, "")) && !raw.includes("second line"), `the failure log must hold no text or filename: ${raw}`);
        console.log(`${tag} PASS: failure recorded without text or filename`);

        // Still deletable from the tray, then shown in Trash.
        const row = page.locator("#view-list .list-row").filter({ has: page.locator(".list-row-preview-unreadable") });
        const box = (await row.boundingBox())!;
        const y = box.y + box.height / 2;
        const startX = box.x + box.width - 10;
        await page.mouse.move(startX, y);
        await page.mouse.down();
        for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (box.width * 0.8 * i) / 12, y, { steps: 1 });
        await page.mouse.up();
        await row.locator(".list-row-tray-btn[data-action=delete]").click();
        await page.waitForTimeout(500);
        assert((await page.locator("#view-list .list-row-preview-unreadable").count()) === 0, "the unreadable QuKi should be deletable");
        await page.click("#view-list .back-btn");
        await clickMenuEntry(page, "settings");
        await page.click(".trash-btn");
        await page.locator("#view-trash .list-row").first().waitFor();
        await page.waitForFunction((u) => document.querySelector("#view-trash .list-row-preview")?.textContent === u, UNREADABLE);
        texts = await previews(page, "#view-trash");
        assert(texts.length === 1 && texts[0] === UNREADABLE, `Trash should show the unreadable state, got ${JSON.stringify(texts)}`);
        assert((await failureLog(page)).includes("trash-preview-read"), "the Trash failure is recorded");
        console.log(`${tag} PASS: Trash shows the unreadable state and records it`);

        // A rejected listing shows an error state, not a stuck list or an unhandled rejection.
        await page.evaluate(() => {
          for (const method of ["entries", "values", "keys"] as const) {
            Object.defineProperty(FileSystemDirectoryHandle.prototype, method, {
              configurable: true,
              value: () => {
                throw new DOMException("simulated listing failure", "NotReadableError");
              },
            });
          }
        });
        await page.click("#view-trash .back-btn");
        await page.waitForSelector("#view-settings:not([hidden])");
        await page.click(".trash-btn");
        await page.locator("#view-trash .list-load-error").waitFor({ timeout: 5000 });
        assert((await failureLog(page)).includes("trash-load"), "trash-load is recorded");
        await page.click("#view-trash .back-btn");
        await page.click("#view-settings .back-btn");
        await page.waitForSelector("#view-editor:not([hidden])");
        await page.evaluate(() => (document.querySelector("#btn-quki-list") as HTMLElement).click());
        await page.locator("#view-list .list-load-error").waitFor({ timeout: 5000 });
        assert((await failureLog(page)).includes("list-load"), "list-load is recorded");
        const rejections = await page.evaluate(() => (window as unknown as { __rejections: string[] }).__rejections);
        assert(rejections.length === 0, `no unhandled rejection, got ${JSON.stringify(rejections)}`);
        console.log(`${tag} PASS: a rejected listing shows an error state in the list and in Trash`);
        await context.close();
      }
    }
    console.log("[e2e-unreadable] ALL SCENARIOS PASSED");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err: unknown) => {
  console.error("[e2e-unreadable] FAILED:", err);
  process.exit(1);
});
