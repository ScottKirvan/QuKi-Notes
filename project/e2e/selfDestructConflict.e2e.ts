import { chromium, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-self-destruct-conflict]";

async function setOneHour(page: Page): Promise<void> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=properties]");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  await dialog.locator('.properties-self-destruct-choice[data-choice="1h"]').click();
  await page.waitForTimeout(300);
  await dialog.locator(".properties-close").click();
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.clock.install({ time: new Date() });
    await page.goto(url);
    await page.waitForSelector(".cm-content");
    await page.evaluate(() => {
      const w = window as unknown as { __toasts: string[] };
      w.__toasts = [];
      new MutationObserver(() => {
        const t = document.querySelector(".toast:not([hidden])")?.textContent ?? "";
        if (t.includes("Could not save your changes")) w.__toasts.push(t);
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    });

    await clickFirstLine(page);
    await page.keyboard.type("conflicted");
    await page.clock.runFor(4000);
    await page.waitForTimeout(500);
    await setOneHour(page);
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle("quki");
      for await (const [name, handle] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (!name.endsWith(".md")) continue;
        const w = await (handle as FileSystemFileHandle).createWritable();
        await w.write("changed by another program");
        await w.close();
      }
    });
    await page.click(".cm-content");
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" more");
    for (let i = 0; i < 6; i++) {
      await page.clock.runFor(1000);
      await page.waitForTimeout(300);
    }
    await page.waitForSelector("#save-status:not([hidden])", { timeout: 6000 });

    await page.clock.fastForward("01:01:00");
    await page.waitForTimeout(500);
    await page.clock.runFor(20_000);
    await page.waitForTimeout(300);
    const toasts = await page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts.length);
    assert(toasts >= 1, `the blocked self-destruct must be reported, got ${toasts} notices`);
    const before = toasts;
    await page.clock.runFor(20_000);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts.length);
    assert(after === before, `the blocked self-destruct must not report again within the back-off, got ${before} then ${after}`);
    console.log(`${tag} PASS: a self-destruct blocked by a save conflict is reported once, not every second`);
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
