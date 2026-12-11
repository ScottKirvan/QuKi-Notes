import { chromium, type Locator, type Page } from "playwright";

import { menuEntryDisabled } from "./menu.ts";
import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-lock]";

async function stableBox(row: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  let previous = await row.boundingBox();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 30));
    const current = await row.boundingBox();
    if (previous && current && previous.x === current.x && previous.y === current.y && current.width > 0) return current;
    previous = current;
  }
  throw new Error("row position never stabilized");
}

async function openTray(page: Page, row: Locator): Promise<void> {
  const box = await stableBox(row);
  const y = box.y + box.height / 2;
  const startX = box.x + box.width - 10;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (250 * i) / 12, y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}

async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
}

async function contentEditable(page: Page): Promise<string | null> {
  return page.locator(".cm-content").getAttribute("contenteditable");
}

async function showList(page: Page): Promise<Locator> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row").first().waitFor();
  await page.waitForTimeout(300);
  return list;
}

async function trayButton(page: Page, row: Locator, action: string): Promise<Locator> {
  await openTray(page, row);
  return row.locator(`.list-row-tray-btn[data-action=${action}]`);
}

async function openProperties(page: Page): Promise<Locator> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=properties]");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.LOCK_SHOTS;
  const scheme = process.env.LOCK_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    await clickFirstLine(page);
    await page.keyboard.type("- [ ] lock task");
    await page.waitForTimeout(2500);

    // --- Lock from the tray ---
    let list = await showList(page);
    let row = list.locator(".list-row", { hasText: "lock task" });
    assert((await row.locator(".list-row-mark").count()) === 0, "an unlocked row must show no lock icon");
    let lockBtn = await trayButton(page, row, "lock");
    assert((await lockBtn.getAttribute("aria-label")) === "Lock", "the tray action must read Lock on an unlocked QuKi");
    await lockBtn.click();
    await page.waitForTimeout(500);
    row = list.locator(".list-row", { hasText: "lock task" });
    assert((await row.locator(".list-row-mark[data-mark=lock]").count()) === 1, "a locked row must show the lock icon");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-list-locked.png` });
    console.log(`${tag} PASS: Lock in the tray puts a lock icon on the list row`);

    // --- Tray: Unlock label, Delete disabled ---
    lockBtn = await trayButton(page, row, "lock");
    assert((await lockBtn.getAttribute("aria-label")) === "Unlock", "the tray action must read Unlock on a locked QuKi");
    assert(await row.locator(".list-row-tray-btn[data-action=delete]").isDisabled(), "Delete must be disabled in the tray for a locked QuKi");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-tray-locked.png` });
    console.log(`${tag} PASS: the tray reads Unlock and its Delete is disabled while locked`);
    await list.locator("h1").click();
    await page.waitForTimeout(350);

    // --- Open the locked QuKi: read-only with the indicator ---
    await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(300);
    assert(await page.locator("#lock-indicator").isVisible(), "the editor must show the lock indicator");
    assert((await contentEditable(page)) === "false", "a locked QuKi's editor must not be contenteditable");
    assert(await menuEntryDisabled(page, "delete"), "the editor's Delete must be disabled while locked");
    const before = await body(page);
    await page.locator(".cm-content").click({ position: { x: 100, y: 10 }, force: true });
    await page.keyboard.type("zzz");
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Tab");
    const scroller = await page.locator(".cm-scroller").boundingBox();
    await page.mouse.click(scroller!.x + 100, scroller!.y + scroller!.height - 60);
    assert((await body(page)) === before, `typing, Delete, Tab and a tap below the text must not change a locked QuKi, got "${await body(page)}"`);
    assert(!(await page.evaluate(() => document.activeElement?.closest(".cm-content") != null)), "a locked editor must not take focus");
    assert((await page.locator("#view-editor .formatting-toolbar:visible").count()) === 0, "the formatting toolbar must not show on a locked QuKi");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-editor-locked.png` });
    console.log(`${tag} PASS: a locked QuKi shows the indicator, cannot be typed into and has Delete disabled`);

    // --- Paste is refused too ---
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "pasted");
      document.querySelector(".cm-content")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    assert((await body(page)) === before, "paste must not change a locked QuKi");

    // --- A checkbox tap does nothing until the setting is on ---
    await page.locator(".cm-quki-checkbox").click();
    assert((await body(page)) === before, "a checkbox tap must do nothing on a locked QuKi without the setting");

    // --- Properties: Lock section ---
    let dialog = await openProperties(page);
    const toggle = dialog.locator(".properties-lock-toggle");
    assert((await toggle.textContent()) === "Unlock", "Properties must offer Unlock on a locked QuKi");
    const checks = dialog.locator(".properties-lock-checks-input");
    assert(!(await checks.isDisabled()) && !(await checks.isChecked()), "the checkbox setting must be enabled and off on a fresh lock");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-properties-locked.png` });
    await checks.check();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-close").click();
    await page.locator(".cm-quki-checkbox").click();
    await page.waitForTimeout(200);
    assert((await body(page)) === "- [x] lock task", `with the setting on a checkbox tap must toggle, got "${await body(page)}"`);
    assert((await contentEditable(page)) === "false", "the editor must stay uneditable after a checkbox tap");
    console.log(`${tag} PASS: the checkbox setting in Properties lets checkboxes work on a locked QuKi, and nothing else`);
    await page.waitForTimeout(2500);

    // --- Persistence across a reload ---
    await page.reload();
    await page.waitForSelector(".cm-content");
    list = await showList(page);
    row = list.locator(".list-row", { hasText: "lock task" });
    assert((await row.locator(".list-row-mark[data-mark=lock]").count()) === 1, "the lock must survive a reload");
    await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(300);
    assert((await contentEditable(page)) === "false" && (await page.locator("#lock-indicator").isVisible()), "the reopened QuKi must be locked");
    dialog = await openProperties(page);
    assert(await dialog.locator(".properties-lock-checks-input").isChecked(), "the checkbox setting must survive a reload");
    await dialog.locator(".properties-close").click();
    await page.locator(".cm-quki-checkbox").click();
    await page.waitForTimeout(200);
    assert((await body(page)) === "- [ ] lock task", "the persisted setting must still let a checkbox toggle");
    console.log(`${tag} PASS: lock and the checkbox setting persist across a reload`);

    // --- Unlock from Properties: editable and deletable again ---
    dialog = await openProperties(page);
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    assert((await dialog.locator(".properties-lock-toggle").textContent()) === "Lock", "after Unlock the section must offer Lock");
    assert(await dialog.locator(".properties-lock-checks-input").isDisabled(), "the checkbox setting is off-limits while unlocked");
    await dialog.locator(".properties-close").click();
    assert((await contentEditable(page)) === "true", "an unlocked QuKi must be editable again");
    assert(!(await page.locator("#lock-indicator").isVisible()), "the indicator must go when unlocked");
    assert(!(await menuEntryDisabled(page, "delete")), "Delete must be enabled again");
    await clickFirstLine(page);
    await page.keyboard.press("Control+End");
    await page.keyboard.type("!");
    assert((await body(page)).endsWith("!"), "typing must work after unlocking");
    console.log(`${tag} PASS: Unlock from Properties restores editing and Delete`);

    // --- Lock from Properties on the open QuKi ends editing at once ---
    dialog = await openProperties(page);
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-close").click();
    assert((await contentEditable(page)) === "false", "locking the open QuKi must make it read-only at once");
    await page.waitForTimeout(2500);

    // --- A new QuKi is not locked ---
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    assert((await contentEditable(page)) === "true" && !(await page.locator("#lock-indicator").isVisible()), "a new QuKi must not inherit the lock");
    await page.keyboard.type("fresh");
    assert((await body(page)) === "fresh", "a new QuKi must take typing");
    console.log(`${tag} PASS: locking the open QuKi from Properties, and a new QuKi starts unlocked`);

    // --- Unlock from the tray, then Delete works ---
    await page.waitForTimeout(2500);
    list = await showList(page);
    row = list.locator(".list-row", { hasText: "lock task" });
    lockBtn = await trayButton(page, row, "lock");
    await lockBtn.click();
    await page.waitForTimeout(500);
    row = list.locator(".list-row", { hasText: "lock task" });
    assert((await row.locator(".list-row-mark").count()) === 0, "Unlock in the tray must remove the row's icon");
    const del = await trayButton(page, row, "delete");
    assert(!(await del.isDisabled()), "Delete must be enabled in the tray after Unlock");
    console.log(`${tag} PASS: Unlock in the tray removes the icon and enables Delete`);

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
