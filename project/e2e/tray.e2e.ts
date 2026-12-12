import { chromium, type Locator, type Page } from "playwright";

import { assert, serveDist } from "./serveDist.ts";

const tag = "[e2e-tray]";

async function typeNewQuKi(page: Page, text: string): Promise<void> {
  await page.click(".cm-content");
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
  await page.waitForTimeout(2500); // 2s auto-save debounce + margin
}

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

async function dragRow(page: Page, row: Locator, dx: number): Promise<void> {
  const box = await stableBox(row);
  const y = box.y + box.height / 2;
  const startX = dx < 0 ? box.x + box.width - 10 : box.x + 40;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX + (dx * i) / 12, y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}

async function contentOffset(row: Locator): Promise<number> {
  return row.locator(".list-row-content").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
}

async function editorBody(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
}

async function assertPropertiesDialog(page: Page, name: string): Promise<void> {
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  assert((await dialog.locator("h2").textContent()) === "Properties", `${name}: dialog must be titled Properties`);
  const labels = await dialog.locator("dt").allTextContents();
  assert(labels.join("|") === "Created|Last changed", `${name}: expected Created then Last changed, got ${labels.join("|")}`);
  const times = await dialog.locator("dd time").evaluateAll((els) => els.map((el) => ({ iso: el.getAttribute("datetime"), text: el.textContent })));
  for (const t of times) {
    assert(t.iso !== null && !Number.isNaN(Date.parse(t.iso)), `${name}: time must carry a valid datetime, got ${t.iso}`);
    assert(t.text !== "" && t.text !== "Unknown", `${name}: time must read as a date, got "${t.text}"`);
  }
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector(".cm-content");
    const list = page.locator("#view-list");

    await typeNewQuKi(page, "Tray QuKi A");
    await page.click("#btn-new-quki");
    await page.waitForTimeout(100);
    await typeNewQuKi(page, "Tray QuKi B");

    // --- Editor app bar: More is last and opens the menu ---
    const barOrder = await page.locator("#view-editor .app-header button").evaluateAll((els) => els.map((el) => el.id));
    assert(
      barOrder.join(",") === "btn-quki-list,btn-mode-toggle,btn-new-quki,btn-help,btn-send,btn-more",
      `app bar order wrong: ${barOrder.join(",")}`,
    );
    assert((await page.locator("#btn-more").getAttribute("aria-label")) === "More", "More button must be labelled More");
    await page.click("#btn-more");
    const menuItems = page.locator(".quki-menu [role=menuitem]");
    const entries = await menuItems.evaluateAll((els) =>
      els.map((el) => ({ entry: (el as HTMLElement).dataset.entry, label: el.getAttribute("aria-label"), text: el.textContent?.trim(), icon: el.querySelector("svg") !== null, height: el.getBoundingClientRect().height })),
    );
    assert(entries.map((e) => e.entry).join(",") === "insert,find,properties,settings,delete", `the editor menu must hold Insert, Find, Properties, Settings, Delete in order, got ${entries.map((e) => e.entry)}`);
    assert(entries.map((e) => e.label).join(",") === "Insert,Find,Properties,Settings,Delete", "every entry keeps its accessible name");
    assert(entries.every((e) => e.text === "" && e.icon), "every menu entry is icon-only: an icon and no visible words");
    assert(entries.every((e) => e.height >= 44), "every menu entry is at least 44px tall");
    const roles = await page.locator(".quki-menu").evaluate((menu) => Array.from(menu.children).map((c) => c.getAttribute("role")));
    assert(roles.join(",") === "menuitem,menuitem,menuitem,menuitem,separator,menuitem", `a separator sits between Settings and Delete, got ${roles}`);
    await page.keyboard.press("ArrowDown");
    assert((await page.evaluate(() => (document.activeElement as HTMLElement).dataset.entry)) === "find", "ArrowDown moves to the next entry");
    await page.keyboard.press("Escape");
    assert((await page.locator(".quki-menu").count()) === 0, "Escape must close the menu");
    assert((await page.evaluate(() => document.activeElement?.id)) === "btn-more", "closing the menu must return focus to More");
    console.log(`${tag} PASS: editor More is the last bar button and opens Properties, Settings, then a separator and Delete, all icon-only; Escape closes it`);

    await page.click("#btn-more");
    await page.mouse.click(5, 300);
    assert((await page.locator(".quki-menu").count()) === 0, "a press outside must close the menu");
    await page.click("#btn-more");
    await page.locator(".quki-menu [data-entry=properties]").click();
    await assertPropertiesDialog(page, "editor");
    await page.click(".properties-close");
    assert(await page.locator(".properties-dialog").isHidden(), "Close must close Properties");
    console.log(`${tag} PASS: editor More > Properties shows created and last-changed times; Close closes it`);

    // --- An unsaved QuKi has no Properties to show ---
    await page.click("#btn-new-quki");
    await page.waitForTimeout(100);
    await page.click("#btn-more");
    assert(await page.locator(".quki-menu [data-entry=properties]").isDisabled(), "Properties must be disabled for a QuKi that was never saved");
    assert(await page.locator(".quki-menu [data-entry=delete]").isDisabled(), "Delete must be disabled for a QuKi that was never saved");
    assert(!(await page.locator(".quki-menu [data-entry=settings]").isDisabled()), "Settings stays enabled for an unsaved QuKi");
    await page.keyboard.press("Escape");
    console.log(`${tag} PASS: Properties is disabled for an unsaved QuKi`);

    // --- List tray ---
    await page.click("#btn-quki-list");
    await list.locator(".list-row").nth(1).waitFor({ timeout: 5000 });
    const rowA = list.locator(".list-row", { hasText: "Tray QuKi A" });
    const rowB = list.locator(".list-row", { hasText: "Tray QuKi B" });
    await page.waitForTimeout(300);

    assert((await contentOffset(rowA)) === 0, "a row starts closed");
    await dragRow(page, rowA, -250);
    const trayWidth = await rowA.locator(".list-row-tray").evaluate((el) => el.getBoundingClientRect().width);
    assert(Math.abs((await contentOffset(rowA)) + trayWidth) <= 1, `swiping must slide the row aside by the tray's width (${trayWidth}), offset ${await contentOffset(rowA)}`);
    assert((await list.locator(".list-row").count()) === 2, "a swipe must not delete");
    const actions = await rowA.locator(".list-row-tray-btn").evaluateAll((els) => els.map((el) => ({ id: (el as HTMLElement).dataset.action, danger: el.classList.contains("list-row-tray-btn-danger") })));
    assert(actions.map((a) => a.id).join(",") === "dog-ear,pin,lock,more,delete", `tray must hold Dog-ear, Pin, Lock, More then Delete, got ${actions.map((a) => a.id)}`);
    assert(actions[4]!.danger && actions.slice(0, 4).every((a) => !a.danger), "Delete must be the set-apart (danger) button");
    console.log(`${tag} PASS: a swipe reveals the tray (Dog-ear, Pin, Lock, More, then Delete last) without deleting`);

    // Tapping the open row closes the tray and does not open the QuKi.
    await rowA.locator(".list-row-content").click({ position: { x: 300, y: 20 } });
    await page.waitForTimeout(350);
    assert((await contentOffset(rowA)) === 0, "tapping the open row must close its tray");
    assert(await list.isVisible(), "tapping the open row must not open the QuKi");
    console.log(`${tag} PASS: a tap on the open row closes the tray without opening the QuKi`);

    // A press elsewhere closes it.
    await dragRow(page, rowA, -250);
    await list.locator("h1").click();
    await page.waitForTimeout(350);
    assert((await contentOffset(rowA)) === 0, "a press outside must close the tray");

    // Swiping the row back closes it.
    await dragRow(page, rowA, -250);
    await dragRow(page, rowA, 250);
    assert((await contentOffset(rowA)) === 0, "swiping the row back must close the tray");
    console.log(`${tag} PASS: a press elsewhere, or swiping back, closes the tray`);

    // Only one tray is open at a time; right-click opens it too.
    await dragRow(page, rowA, -250);
    await rowB.locator(".list-row-content").click({ button: "right" });
    await page.waitForTimeout(350);
    assert((await contentOffset(rowA)) === 0, "opening another row's tray must close the first");
    assert((await contentOffset(rowB)) < 0, "a right-click must open the row's tray");
    await rowB.locator(".list-row-content").click();
    await page.waitForTimeout(350);
    console.log(`${tag} PASS: one tray at a time; right-click opens a tray`);

    // A tap on a closed row still opens the QuKi.
    await rowA.locator(".list-row-preview").click();
    await page.waitForSelector(".cm-content");
    assert((await editorBody(page)).includes("Tray QuKi A"), "a tap on a closed row must open its QuKi");
    console.log(`${tag} PASS: a row tap still opens the QuKi`);

    // --- The tray's More opens the same menu, for that row ---
    await page.click("#btn-quki-list");
    await list.locator(".list-row").nth(1).waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await dragRow(page, rowB, -250);
    await rowB.locator(".list-row-tray-btn[data-action=more]").click();
    assert((await menuItems.count()) === 1 && (await menuItems.first().getAttribute("data-entry")) === "properties", "the tray's More must open the menu with Properties only: no Settings, no Delete");
    assert((await page.locator(".quki-menu [role=separator]").count()) === 0, "with one entry the tray's menu has no separator");
    await menuItems.first().click();
    await assertPropertiesDialog(page, "tray");
    await page.click(".properties-close");
    console.log(`${tag} PASS: the tray's More opens the shared menu, and Properties shows that QuKi's times`);

    // --- Delete from the tray ---
    // The More press closed row B's tray; a drag started while it is still
    // sliding shut lands on the tray's own buttons, not on the row.
    await page.waitForFunction(() => {
      const row = [...document.querySelectorAll("#view-list .list-row")].find((r) => r.textContent?.includes("Tray QuKi B"));
      if (row === undefined || row.classList.contains("tray-revealing")) return false;
      const content = row.querySelector(".list-row-content")!;
      return new DOMMatrix(getComputedStyle(content).transform).m41 === 0;
    });
    await dragRow(page, rowB, -250);
    await rowB.locator(".list-row-tray-btn[data-action=delete]").click();
    const toast = await page.waitForSelector(".toast:not([hidden])").then((el) => el.textContent());
    assert(toast === "QuKi moved to Trash.", `expected the Trash toast, got "${toast}"`);
    await page.waitForFunction(() => document.querySelectorAll("#view-list .list-row").length === 1, { timeout: 5000 });
    console.log(`${tag} PASS: the tray's Delete moves the QuKi to Trash with the toast and no confirmation`);

    // --- Settings opens from the editor menu ---
    await page.click("#view-list .back-btn");
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.click("#btn-more");
    await page.locator(".quki-menu [data-entry=settings]").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    console.log(`${tag} PASS: Settings in the editor menu opens the Settings screen`);

    await context.close();
    console.log(`${tag} ALL SCENARIOS PASSED`);
  } finally {
    await browser.close();
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(`${tag} FAILED:`, err);
    process.exit(1);
  });
