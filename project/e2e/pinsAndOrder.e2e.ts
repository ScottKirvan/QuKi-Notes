import { chromium, type CDPSession, type Locator, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-pins]";

const NAMES = ["Q1", "Q2", "Q3", "Q4", "Q5"];

/** Writes one QuKi file per name straight into the app's storage, a little apart so their modification times differ. */
async function seed(page: Page, names: string[]): Promise<void> {
  await page.evaluate(async (list) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki", { create: true });
    for (const name of list) {
      const handle = await dir.getFileHandle(`${name}.md`, { create: true });
      const writable = await handle.createWritable();
      await writable.write(`${name} note`);
      await writable.close();
      await new Promise((r) => setTimeout(r, 40));
    }
  }, names);
  await page.reload();
  await page.waitForSelector(".cm-content");
  await page.waitForFunction(() => !(document.querySelector("#btn-quki-list") as HTMLButtonElement).disabled);
}

async function sidecar(page: Page, id: string): Promise<Record<string, unknown>> {
  return page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    try {
      const meta = await dir.getDirectoryHandle(".meta");
      const file = await (await meta.getFileHandle(`${name}.json`)).getFile();
      return JSON.parse(await file.text()) as Record<string, unknown>;
    } catch {
      return {};
    }
  }, id);
}

async function modifiedAt(page: Page, id: string): Promise<number> {
  return page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    return (await (await dir.getFileHandle(`${name}.md`)).getFile()).lastModified;
  }, id);
}

async function readConfig(page: Page): Promise<Record<string, unknown> | null> {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    try {
      const folder = await dir.getDirectoryHandle(".quki");
      return JSON.parse(await (await (await folder.getFileHandle("notebook.json")).getFile()).text()) as Record<string, unknown>;
    } catch {
      return null;
    }
  });
}

async function order(page: Page): Promise<string> {
  const texts = await page.locator("#view-list .list-row-preview").allTextContents();
  return texts.map((t) => t.split(" ")[0]).join(",");
}

async function showList(page: Page): Promise<void> {
  if (!(await page.locator("#view-list").isVisible())) await page.click("#btn-quki-list");
  await page.locator("#view-list .list-row").first().waitFor();
  await page.waitForTimeout(350);
}

async function reopenList(page: Page): Promise<void> {
  if (await page.locator("#view-list").isVisible()) await page.click("#view-list .back-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.click("#btn-quki-list");
  await showList(page);
}

function row(page: Page, name: string): Locator {
  return page.locator("#view-list .list-row", { hasText: `${name} ` });
}

async function stableBox(el: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  let previous = await el.boundingBox();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 30));
    const current = await el.boundingBox();
    if (previous && current && previous.x === current.x && previous.y === current.y && current.width > 0) return current;
    previous = current;
  }
  throw new Error("row position never stabilized");
}

async function openTray(page: Page, name: string): Promise<void> {
  const box = await stableBox(row(page, name));
  const y = box.y + box.height / 2;
  const startX = box.x + box.width - 10;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (250 * i) / 12, y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}

async function trayAction(page: Page, name: string, action: string): Promise<void> {
  await openTray(page, name);
  await row(page, name).locator(`.list-row-tray-btn[data-action=${action}]`).click();
  await page.waitForTimeout(500);
}

/** Long-press with the mouse on one row, then drag to the middle of another and let go. */
async function mouseDrag(page: Page, from: string, to: string, holdMs = 600): Promise<void> {
  const a = await stableBox(row(page, from));
  const b = await stableBox(row(page, to));
  const x = a.x + 60;
  await page.mouse.move(x, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  const startY = a.y + a.height / 2;
  const endY = b.y + b.height / 2 + (b.y > a.y ? 4 : -4);
  for (let i = 1; i <= 10; i++) await page.mouse.move(x, startY + ((endY - startY) * i) / 10);
  await page.mouse.up();
  await page.waitForTimeout(700);
}

async function touchPoint(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
}

async function touchDrag(cdp: CDPSession, page: Page, from: string, to: string, holdMs = 700): Promise<void> {
  const a = await stableBox(row(page, from));
  const b = await stableBox(row(page, to));
  const x = a.x + 60;
  const startY = a.y + a.height / 2;
  const endY = b.y + b.height / 2 + (b.y > a.y ? 4 : -4);
  await touchPoint(cdp, "touchStart", x, startY);
  await page.waitForTimeout(holdMs);
  for (let i = 1; i <= 10; i++) {
    await touchPoint(cdp, "touchMove", x, startY + ((endY - startY) * i) / 10);
    await page.waitForTimeout(16);
  }
  await touchPoint(cdp, "touchEnd", x, endY);
  await page.waitForTimeout(700);
}

async function openSettings(page: Page): Promise<void> {
  await page.click("#view-list .settings-btn");
  await page.waitForSelector("#view-settings:not([hidden])");
  await page.waitForTimeout(300);
}

async function chooseOrder(page: Page, value: "newest" | "manual"): Promise<void> {
  await page.click("#view-list .back-btn").catch(() => undefined);
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.click("#btn-quki-list");
  await showList(page);
  await openSettings(page);
  await page.selectOption("#view-settings .list-order-select", value);
  await page.waitForTimeout(300);
  await page.click("#view-settings .back-btn");
  await showList(page);
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await page.goto(url);
    await page.waitForSelector(".cm-content");
    await seed(page, NAMES);
    await page.click("#btn-quki-list");
    await showList(page);

    assert((await order(page)) === "Q5,Q4,Q3,Q2,Q1", `Newest first by default, got ${await order(page)}`);
    console.log(`${tag} PASS: the list starts Newest first`);

    // --- The tray: five actions at 44px, Pin between Dog-ear and Lock ---
    await openTray(page, "Q2");
    const buttons = await row(page, "Q2").locator(".list-row-tray-btn").evaluateAll((els) =>
      els.map((el) => ({ id: (el as HTMLElement).dataset.action, w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height })),
    );
    assert(buttons.map((b) => b.id).join(",") === "dog-ear,pin,lock,more,delete", `tray actions wrong: ${buttons.map((b) => b.id)}`);
    assert(buttons.every((b) => b.w >= 44 && b.h >= 44), `every tray button must be at least 44px: ${JSON.stringify(buttons)}`);
    const rowBox = await stableBox(row(page, "Q2"));
    const trayBox = (await row(page, "Q2").locator(".list-row-tray").boundingBox())!;
    assert(trayBox.x >= rowBox.x && trayBox.x + trayBox.width <= rowBox.x + rowBox.width + 1, "the tray must sit inside the row at 390px");
    console.log(`${tag} PASS: the tray holds Dog-ear, Pin, Lock, More, Delete, each at least 44px, inside a 390px row`);

    // --- Pin from the tray ---
    const mtimeBefore = await modifiedAt(page, "Q2");
    assert((await row(page, "Q2").locator("[data-action=pin]").getAttribute("aria-label")) === "Pin", "the tray button must read Pin");
    await row(page, "Q2").locator("[data-action=pin]").click();
    await page.waitForTimeout(500);
    assert((await order(page)) === "Q2,Q5,Q4,Q3,Q1", `a pinned QuKi goes first, got ${await order(page)}`);
    assert((await row(page, "Q2").locator("[data-mark=pin]").count()) === 1, "a pinned row shows the pin icon");
    assert(typeof (await sidecar(page, "Q2")).pinnedAt === "string", "the pin is stored as pinnedAt in the sidecar");
    assert((await modifiedAt(page, "Q2")) === mtimeBefore, "pinning must not change the file's modification time");
    await trayAction(page, "Q4", "pin");
    assert((await order(page)) === "Q4,Q2,Q5,Q3,Q1", `the most recently pinned goes first, got ${await order(page)}`);
    await openTray(page, "Q2");
    assert((await row(page, "Q2").locator("[data-action=pin]").getAttribute("aria-label")) === "Unpin", "a pinned row's tray button must read Unpin");
    console.log(`${tag} PASS: Pin from the tray puts the QuKi first, most recently pinned first, shows the icon, leaves the file's time alone`);

    // --- A locked QuKi can still be pinned ---
    await trayAction(page, "Q3", "lock");
    await trayAction(page, "Q3", "pin");
    assert((await order(page)) === "Q3,Q4,Q2,Q5,Q1", `a locked QuKi can be pinned, got ${await order(page)}`);
    assert((await row(page, "Q3").locator("[data-mark=lock]").count()) === 1, "it keeps its lock icon");
    await trayAction(page, "Q3", "pin");
    await trayAction(page, "Q3", "lock");
    console.log(`${tag} PASS: a locked QuKi can be pinned and unpinned`);

    // --- Unpin from the tray ---
    await trayAction(page, "Q4", "pin");
    await trayAction(page, "Q2", "pin");
    assert((await order(page)) === "Q5,Q4,Q3,Q2,Q1", `unpinning returns the QuKi to its place, got ${await order(page)}`);
    assert(!("pinnedAt" in (await sidecar(page, "Q2"))), "unpinning clears pinnedAt");
    console.log(`${tag} PASS: Unpin returns QuKis to their place`);

    // --- Pin from Properties ---
    await trayAction(page, "Q1", "more");
    await page.click(".quki-menu [role=menuitem]");
    const pinToggle = page.locator(".properties-dialog .properties-pin-toggle");
    await pinToggle.waitFor({ state: "visible" });
    assert((await pinToggle.textContent()) === "Pin", "Properties offers Pin");
    await pinToggle.click();
    await page.waitForFunction(() => document.querySelector(".properties-pin-toggle")?.textContent === "Unpin");
    assert(typeof (await sidecar(page, "Q1")).pinnedAt === "string", "Properties' Pin stores pinnedAt");
    await page.click(".properties-close");
    await reopenList(page);
    assert((await order(page)) === "Q1,Q5,Q4,Q3,Q2", `pinned from Properties, got ${await order(page)}`);
    await trayAction(page, "Q1", "more");
    await page.click(".quki-menu [role=menuitem]");
    await page.locator(".properties-pin-toggle").click();
    await page.waitForFunction(() => document.querySelector(".properties-pin-toggle")?.textContent === "Pin");
    await page.click(".properties-close");
    await reopenList(page);
    assert((await order(page)) === "Q5,Q4,Q3,Q2,Q1", `unpinned from Properties, got ${await order(page)}`);
    console.log(`${tag} PASS: Properties pins and unpins`);

    // --- Newest first: drag with the mouse ---
    const q1Before = await modifiedAt(page, "Q1");
    await mouseDrag(page, "Q1", "Q4");
    assert(await page.locator("#view-list").isVisible(), "a drag must not open the QuKi");
    assert((await order(page)) === "Q5,Q1,Q4,Q3,Q2", `a mouse drag in Newest first, got ${await order(page)}`);
    const q1 = await sidecar(page, "Q1");
    assert(typeof q1.sortAt === "string" && q1.sortAtFor === new Date(q1Before).toISOString(), `sortAt must be set with sortAtFor = the file's time: ${JSON.stringify(q1)}`);
    assert(!("order" in q1), "Newest first writes no order");
    assert((await modifiedAt(page, "Q1")) === q1Before, "a drag must not change the file's modification time");
    console.log(`${tag} PASS: a long-press and mouse drag moves a QuKi by sortAt and leaves its file time alone`);

    // --- Newest first: drag with touch ---
    await touchDrag(cdp, page, "Q2", "Q5");
    assert(await page.locator("#view-list").isVisible(), "a touch drag must not open the QuKi");
    assert((await order(page)) === "Q2,Q5,Q1,Q4,Q3", `a touch drag in Newest first, got ${await order(page)}`);
    console.log(`${tag} PASS: a long-press and touch drag moves a QuKi to the top`);

    // A vertical drag with no hold is a scroll, not a move.
    await mouseDrag(page, "Q3", "Q2", 0);
    assert((await order(page)) === "Q2,Q5,Q1,Q4,Q3", `a drag without the long-press must not move a QuKi, got ${await order(page)}`);
    console.log(`${tag} PASS: a drag with no long-press moves nothing`);

    // --- It survives a reload, and an edit puts the QuKi back where its time says ---
    await page.reload();
    await page.waitForSelector(".cm-content");
    await page.click("#btn-quki-list");
    await showList(page);
    assert((await order(page)) === "Q2,Q5,Q1,Q4,Q3", `the dragged order must survive a reload, got ${await order(page)}`);
    await row(page, "Q1").locator(".list-row-content").click({ position: { x: 60, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await clickFirstLine(page);
    await page.keyboard.press("End");
    await page.keyboard.type(" edited");
    await page.waitForTimeout(2600);
    await page.click("#btn-quki-list");
    await showList(page);
    assert((await order(page)) === "Q1,Q2,Q5,Q4,Q3", `a QuKi edited after the drag returns to its modification-time place, got ${await order(page)}`);
    console.log(`${tag} PASS: the order survives a reload; an edit ends a QuKi's dragged place`);

    // --- Pinned QuKis stay in the pinned group ---
    await trayAction(page, "Q4", "pin");
    await trayAction(page, "Q3", "pin");
    assert((await order(page)) === "Q3,Q4,Q1,Q2,Q5", `two pins, got ${await order(page)}`);
    await mouseDrag(page, "Q4", "Q3");
    assert((await order(page)) === "Q4,Q3,Q1,Q2,Q5", `a pinned QuKi moves within the pinned group, got ${await order(page)}`);
    await mouseDrag(page, "Q5", "Q4");
    assert((await order(page)) === "Q4,Q3,Q5,Q1,Q2", `an unpinned QuKi dropped on the pinned ones stays below them, got ${await order(page)}`);
    await mouseDrag(page, "Q3", "Q1");
    assert((await order(page)) === "Q4,Q3,Q5,Q1,Q2", `a pinned QuKi dropped on the rest stays among the pinned, got ${await order(page)}`);
    await trayAction(page, "Q4", "pin");
    await trayAction(page, "Q3", "pin");
    console.log(`${tag} PASS: pinned QuKis stay first; a drag never crosses between the groups`);

    // --- Dragging is off while searching ---
    const beforeSearch = await order(page);
    await page.fill("#view-list .search-input", "note");
    await page.waitForTimeout(500);
    const marksBefore = JSON.stringify(await Promise.all(NAMES.map((n) => sidecar(page, n))));
    await mouseDrag(page, "Q1", "Q4");
    assert(JSON.stringify(await Promise.all(NAMES.map((n) => sidecar(page, n)))) === marksBefore, "a drag while searching must write nothing");
    await page.fill("#view-list .search-input", "");
    await page.waitForTimeout(500);
    assert((await order(page)) === beforeSearch, "a search must not reorder the list");
    console.log(`${tag} PASS: no drag while a search is showing`);

    // --- The order setting: Manual, kept in the folder's .quki/ configuration ---
    await chooseOrder(page, "manual");
    const config = await readConfig(page);
    assert(config?.listOrder === "manual", `the setting must be kept in .quki/, got ${JSON.stringify(config)}`);
    assert((await order(page)) === "Q1,Q5,Q4,Q3,Q2", `Manual with no places yet shows newest first by file time, ignoring sortAt, got ${await order(page)}`);
    console.log(`${tag} PASS: List order > Manual is stored in .quki/ and the list follows it`);

    const q3Before = await modifiedAt(page, "Q3");
    await touchDrag(cdp, page, "Q3", "Q2");
    assert((await order(page)) === "Q1,Q5,Q4,Q2,Q3", `a touch drag in Manual, got ${await order(page)}`);
    const q3 = await sidecar(page, "Q3");
    assert(typeof q3.order === "number" && !("sortAt" in q3), `Manual writes order and no sortAt: ${JSON.stringify(q3)}`);
    assert((await modifiedAt(page, "Q3")) === q3Before, "a Manual drag must not change the file's modification time");

    await mouseDrag(page, "Q5", "Q1");
    assert((await order(page)) === "Q5,Q1,Q4,Q2,Q3", `a mouse drag in Manual, got ${await order(page)}`);
    const second = await order(page);
    await page.reload();
    await page.waitForSelector(".cm-content");
    await page.click("#btn-quki-list");
    await showList(page);
    assert((await order(page)) === second, `the Manual order must survive a reload, got ${await order(page)} instead of ${second}`);
    const settingsReload = await (async () => {
      await openSettings(page);
      return page.locator("#view-settings .list-order-select").inputValue();
    })();
    assert(settingsReload === "manual", `the setting must show Manual after a reload, got ${settingsReload}`);
    await page.click("#view-settings .back-btn");
    await showList(page);
    console.log(`${tag} PASS: Manual drags (touch and mouse) set a fixed order; it and the setting survive a reload`);

    // An edit does not move a QuKi in Manual; a new QuKi goes to the top.
    const middle = (await order(page)).split(",")[2]!;
    await row(page, middle).locator(".list-row-content").click({ position: { x: 60, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await clickFirstLine(page);
    await page.keyboard.press("End");
    await page.keyboard.type(" again");
    await page.waitForTimeout(2600);
    await page.click("#btn-quki-list");
    await showList(page);
    assert((await order(page)).split(",")[2] === middle, `an edited QuKi keeps its Manual place, got ${await order(page)}`);
    await page.click("#view-list .back-btn");
    await page.click("#btn-new-quki");
    await page.waitForTimeout(200);
    await clickFirstLine(page);
    await page.keyboard.type("Fresh");
    await page.waitForTimeout(2600);
    await page.click("#btn-quki-list");
    await showList(page);
    assert((await order(page)).startsWith("Fresh,"), `a new QuKi goes to the top in Manual, got ${await order(page)}`);
    console.log(`${tag} PASS: in Manual an edit keeps the place and a new QuKi goes to the top`);

    // --- Back to Newest first: the modification times decide again ---
    await chooseOrder(page, "newest");
    assert((await order(page)).startsWith("Fresh,"), "Newest first: the newest QuKi is first");
    assert((await readConfig(page))?.listOrder === "newest", "the setting is stored again");
    console.log(`${tag} PASS: switching back to Newest first`);
    await context.close();

    // --- A narrow screen: the tray scrolls instead of overflowing ---
    const narrow = await browser.newContext({ viewport: { width: 260, height: 700 }, hasTouch: true });
    const small = await narrow.newPage();
    await small.goto(url);
    await small.waitForSelector(".cm-content");
    await seed(small, ["N1", "N2"]);
    await small.click("#btn-quki-list");
    await showList(small);
    await openTray(small, "N1");
    const metrics = await row(small, "N1").locator(".list-row-tray").evaluate((el) => ({
      tray: el.getBoundingClientRect().width,
      row: el.closest(".list-row")!.getBoundingClientRect().width,
      scrollable: el.scrollWidth > el.clientWidth,
    }));
    assert(metrics.scrollable && metrics.tray < metrics.row, `at 260px the tray must be narrower than the row and scroll: ${JSON.stringify(metrics)}`);
    await row(small, "N1").locator(".list-row-tray").evaluate((el) => (el.scrollLeft = el.scrollWidth));
    await row(small, "N1").locator("[data-action=delete]").click();
    await small.waitForFunction(() => document.querySelectorAll("#view-list .list-row").length === 1);
    console.log(`${tag} PASS: when the actions do not fit, the tray scrolls and Delete is still reachable`);
    await narrow.close();
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(`${tag} FAIL:`, err);
  process.exit(1);
});
