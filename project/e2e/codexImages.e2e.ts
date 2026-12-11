import { chromium, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-codex-images]";

const ONE_PX_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

async function opfsFiles(page: Page, dir: string): Promise<string[]> {
  return page.evaluate(async (path) => {
    let handle = await navigator.storage.getDirectory();
    for (const part of ["quki", ...path.split("/").filter(Boolean)]) handle = await handle.getDirectoryHandle(part);
    const names: string[] = [];
    for await (const name of (handle as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    return names;
  }, dir);
}

async function renderedImageLoaded(page: Page): Promise<boolean> {
  return page
    .waitForFunction(
      () => {
        const img = document.querySelector<HTMLImageElement>(".cm-quki-image");
        return img !== null && img.complete && img.naturalWidth > 0 && !img.classList.contains("cm-quki-image-broken");
      },
      undefined,
      { timeout: 5000 },
    )
    .then(
      () => true,
      () => false,
    );
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await context.addInitScript(() => window.localStorage.setItem("quki.settings.codexMode", "true"));
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    await clickFirstLine(page);
    await page.keyboard.type("main text");
    await page.click("#btn-quki-list");
    await page.locator("#view-list .notebook-tab-plus").click();
    await page.locator(".notebook-dialog .notebook-dialog-input").fill("Pics");
    await page.locator(".notebook-dialog .notebook-dialog-ok").click();
    await page.waitForTimeout(500);

    await page.click("#view-list .new-btn");
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.keyboard.type("AB");
    await page.keyboard.press("ArrowLeft");
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
    }, ONE_PX_PNG_BASE64);
    await page.keyboard.press("Control+V");
    await page.waitForFunction(() =>
      /!\[\]\(media\//.test((window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString()),
    );
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("tail");
    assert(await renderedImageLoaded(page), "an image pasted into a QuKi in a notebook renders from that notebook's media/");
    assert((await opfsFiles(page, "Pics/media")).length === 1, "the image is in the notebook's own media/");
    assert(!(await opfsFiles(page, "")).includes("media"), "and not in the main folder's media/");
    console.log(`${tag} PASS: a pasted image goes into the notebook's media/ and renders`);

    await page.click("#btn-quki-list");
    await page.locator("#view-list .list-row").first().waitFor();
    await page.waitForTimeout(500);
    const row = page.locator("#view-list .list-row").first();
    const box = (await row.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 10, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width - 10 - (250 * i) / 12, y);
    await page.mouse.up();
    await page.waitForTimeout(350);
    await row.locator(".list-row-tray-btn[data-action=move-to-notebook]").click();
    await page.locator(".notebook-dialog .notebook-dialog-row").click();
    await page.waitForTimeout(600);
    assert((await opfsFiles(page, "media")).length === 1, "a move brings the image into the target notebook's media/");
    await page.locator("#view-list .notebook-tab[data-notebook='']").click();
    await page.waitForTimeout(500);
    await page.locator("#view-list .list-row", { hasText: "![](media/" }).first().locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.keyboard.press("Control+End");
    assert(await renderedImageLoaded(page), "the moved QuKi still shows its image");
    console.log(`${tag} PASS: moving a QuKi takes its image along and it still renders`);
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`${tag} all passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
