import { chromium, type Locator, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-self-destruct]";

async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
}

async function showList(page: Page): Promise<Locator> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row, .empty-state").first().waitFor();
  await page.waitForTimeout(300);
  return list;
}

async function backToEditor(page: Page): Promise<void> {
  await page.click("#view-list .back-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
}

async function openProperties(page: Page): Promise<Locator> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=properties]");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

async function choose(page: Page, choice: string): Promise<void> {
  const dialog = await openProperties(page);
  await dialog.locator(`.properties-self-destruct-choice[data-choice="${choice}"]`).click();
  await page.waitForTimeout(300);
  await dialog.locator(".properties-close").click();
}

async function typeQuKi(page: Page, text: string): Promise<void> {
  await clickFirstLine(page);
  await page.keyboard.type(text);
  await page.waitForTimeout(2500);
}

async function trashCount(page: Page): Promise<number> {
  await page.click("#btn-quki-list");
  await page.click("#view-list .settings-btn");
  await page.click("#view-settings .trash-btn");
  await page.waitForSelector("#view-trash:not([hidden])");
  await page.waitForTimeout(400);
  const count = await page.locator("#view-trash .list-row").count();
  await page.click("#view-trash .back-btn");
  await page.click("#view-settings .back-btn");
  await page.click("#view-list .back-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
  return count;
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.SELFDESTRUCT_SHOTS;
  const scheme = process.env.SELFDESTRUCT_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.clock.install({ time: new Date() });
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    // --- Set 1 hour: countdown at the bottom of the editor, icon on the row ---
    await typeQuKi(page, "short lived");
    const countdown = page.locator("#expiry-countdown");
    assert(!(await countdown.isVisible()), "a QuKi with no self-destruct shows no countdown");
    await choose(page, "1h");
    assert(await countdown.isVisible(), "the countdown must show once a duration is chosen");
    let text = (await countdown.textContent()) ?? "";
    assert(/^Self-destructs in (59m \d\ds|1h 0m)$/.test(text), `1 hour must count down from about an hour, got "${text}"`);
    const box = await countdown.boundingBox();
    const host = await page.locator("#editor-host").boundingBox();
    assert(box !== null && host !== null && box.y + box.height > host.y + host.height - 60, "the countdown must sit at the bottom of the editor");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-editor-countdown.png` });
    let list = await showList(page);
    assert((await list.locator(".list-row .list-row-mark[data-mark=self-destruct]").count()) === 1, "the row must show the self-destruct icon");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-list-row.png` });
    await backToEditor(page);
    console.log(`${tag} PASS: 1 hour shows a countdown in the editor and an icon on the row`);

    // --- The countdown ticks ---
    const before = (await countdown.textContent()) ?? "";
    await page.clock.runFor(3000);
    const after = (await countdown.textContent()) ?? "";
    assert(before !== after, `the countdown must change as time passes, stayed "${before}"`);
    console.log(`${tag} PASS: the countdown ticks`);

    // --- Properties shows the duration and the time left; custom amounts; bad input ---
    let dialog = await openProperties(page);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-properties.png` });
    assert(/Self-destructs in/.test((await dialog.locator(".properties-self-destruct-status").textContent()) ?? ""), "Properties must show the time left");
    await dialog.locator(".properties-self-destruct-amount").fill("0");
    await dialog.locator(".properties-self-destruct-set").click();
    assert(await dialog.locator(".properties-self-destruct-problem").isVisible(), "0 is not a valid custom duration");
    await dialog.locator(".properties-self-destruct-amount").fill("2");
    await dialog.locator(".properties-self-destruct-unit").selectOption("days");
    await dialog.locator(".properties-self-destruct-set").click();
    await page.waitForTimeout(300);
    text = (await dialog.locator(".properties-self-destruct-status").textContent()) ?? "";
    assert(/^Self-destructs in 2d 0h$/.test(text), `2 days must read 2d 0h, got "${text}"`);
    await dialog.locator(".properties-close").click();
    await page.waitForTimeout(2500);
    console.log(`${tag} PASS: a custom number of days is set and bad input is refused`);

    // --- Persistence across a reload ---
    await page.reload();
    await page.waitForSelector(".cm-content");
    list = await showList(page);
    const row = list.locator(".list-row", { hasText: "short lived" });
    assert((await row.locator(".list-row-mark[data-mark=self-destruct]").count()) === 1, "the self-destruct must survive a reload");
    await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(300);
    text = (await countdown.textContent()) ?? "";
    assert(/^Self-destructs in 1d 23h$|^Self-destructs in 2d 0h$/.test(text), `the countdown must survive a reload, got "${text}"`);
    console.log(`${tag} PASS: the self-destruct persists across a reload`);

    // --- Never cancels ---
    await choose(page, "never");
    assert(!(await countdown.isVisible()), "Never must hide the countdown");
    list = await showList(page);
    assert((await list.locator(".list-row .list-row-mark[data-mark=self-destruct]").count()) === 0, "Never must remove the row's icon");
    await backToEditor(page);
    dialog = await openProperties(page);
    assert((await dialog.locator(".properties-self-destruct-status").textContent()) === "Never", "Properties must read Never");
    await dialog.locator(".properties-close").click();
    console.log(`${tag} PASS: Never cancels a self-destruct`);

    // --- Expiry while the QuKi is open in the editor ---
    await choose(page, "1h");
    await page.clock.fastForward("01:01:00");
    await page.waitForFunction(() => document.querySelector(".toast:not([hidden])")?.textContent?.includes("QuKi moved to Trash."), null, {
      timeout: 5000,
    });
    assert((await body(page)) === "", "the editor must reset to a blank new QuKi when the open QuKi expires");
    assert(!(await countdown.isVisible()), "the countdown must go with the QuKi");
    assert(await page.locator("#btn-quki-list").isDisabled(), "with the only QuKi gone and a blank editor the list button is off");
    await typeQuKi(page, "anchor");
    list = await showList(page);
    assert((await list.locator(".list-row").count()) === 1 && (await list.locator(".list-row", { hasText: "short lived" }).count()) === 0, "the expired QuKi must be out of the list");
    await backToEditor(page);
    assert((await trashCount(page)) === 1, "the expired QuKi must be in Trash");
    console.log(`${tag} PASS: an open QuKi that expires is flushed, the editor resets and it goes to Trash`);

    // --- Expiry while the list is open ---
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await typeQuKi(page, "list victim");
    await choose(page, "1h");
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await typeQuKi(page, "list survivor");
    list = await showList(page);
    assert((await list.locator(".list-row").count()) === 3, "three QuKis before the expiry");
    await page.clock.fastForward("01:01:00");
    await page.waitForFunction(() => document.querySelectorAll("#view-list .list-row").length === 2, null, { timeout: 5000 });
    assert((await list.locator(".list-row", { hasText: "list survivor" }).count()) === 1, "only the expired QuKi leaves the list");
    console.log(`${tag} PASS: a QuKi that expires while the list is open leaves it`);

    // --- A locked QuKi waits for the unlock ---
    await list.locator(".list-row", { hasText: "list survivor" }).locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(300);
    await choose(page, "1h");
    dialog = await openProperties(page);
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-close").click();
    await page.clock.fastForward("01:01:00");
    await page.waitForTimeout(1500);
    assert((await body(page)) === "list survivor", "a locked QuKi must not self-destruct");
    text = (await countdown.textContent()) ?? "";
    assert(/unlock/.test(text), `the countdown must say it waits for the unlock, got "${text}"`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-locked-due.png` });
    dialog = await openProperties(page);
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForFunction(() => document.querySelector(".toast:not([hidden])")?.textContent?.includes("QuKi moved to Trash."), null, {
      timeout: 5000,
    });
    assert((await body(page)) === "", "unlocking an expired QuKi sends it to Trash");
    await page.locator(".properties-close").click().catch(() => {});
    console.log(`${tag} PASS: a locked QuKi is left alone, and goes to Trash once unlocked`);

    // --- Expired while the app was closed: checked at launch ---
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await typeQuKi(page, "closed while due");
    await choose(page, "1h");
    await page.evaluate(async () => {
      const root = await (navigator.storage as StorageManager).getDirectory();
      const quki = await root.getDirectoryHandle("quki");
      const meta = await quki.getDirectoryHandle(".meta");
      for await (const [name, handle] of (meta as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        if (!name.endsWith(".json") || handle.kind !== "file") continue;
        const file = await (handle as FileSystemFileHandle).getFile();
        const data = JSON.parse(await file.text()) as Record<string, unknown>;
        if (data.expiresAt === undefined) continue;
        data.expiresAt = new Date(Date.now() - 60_000).toISOString();
        const writable = await (handle as FileSystemFileHandle).createWritable();
        await writable.write(JSON.stringify(data));
        await writable.close();
      }
    });
    await page.reload();
    await page.waitForSelector(".cm-content");
    list = await showList(page);
    assert((await list.locator(".list-row", { hasText: "closed while due" }).count()) === 0, "a QuKi that expired while closed must be gone at launch");
    console.log(`${tag} PASS: a QuKi that expired while the app was closed goes to Trash at launch`);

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
