import { chromium, type Locator, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-codex]";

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

async function waitUntil(what: string, check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for: ${what}`);
}

async function previews(page: Page): Promise<string[]> {
  await page.waitForTimeout(250);
  return page.locator("#view-list .list-row-preview").allTextContents();
}

async function showList(page: Page): Promise<Locator> {
  if (await page.locator("#view-list").isHidden()) await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.waitFor({ state: "visible" });
  await page.waitForTimeout(350);
  return list;
}

async function newQuKiFromList(page: Page, text: string): Promise<void> {
  await page.click("#view-list .new-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(200);
  await page.keyboard.type(text);
  await page.waitForTimeout(150);
}

async function tabLabels(page: Page): Promise<string[]> {
  return page.locator("#view-list .notebook-tab[data-notebook]").allTextContents();
}

async function selectTab(page: Page, label: string): Promise<void> {
  await page.locator("#view-list .notebook-tab[data-notebook]", { hasText: new RegExp(`^${label}$`) }).click();
  await page.waitForTimeout(400);
}

async function longPress(page: Page, tab: Locator): Promise<void> {
  const box = (await tab.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.locator(".notebook-menu").waitFor();
}

async function setCodex(page: Page, on: boolean): Promise<void> {
  await page.locator("#view-list .settings-btn").click();
  await page.locator("#view-settings:not([hidden])").waitFor();
  const toggle = page.locator("#view-settings .codex-mode-toggle");
  if (on) await toggle.check();
  else await toggle.uncheck();
  await page.locator("#view-settings .back-btn").click();
  await page.waitForTimeout(500);
}

async function trayButton(page: Page, row: Locator, action: string): Promise<Locator> {
  await openTray(page, row);
  return row.locator(`.list-row-tray-btn[data-action=${action}]`);
}

async function toastText(page: Page, expected: string): Promise<string> {
  await waitUntil(`the toast "${expected}"`, async () => (await page.locator(".toast:not([hidden])").count()) > 0 && (await page.locator(".toast").innerText()).trim() === expected);
  return (await page.locator(".toast").innerText()).trim();
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.CODEX_SHOTS;
  const scheme = process.env.CODEX_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    // --- Codex mode is off by default: one list, no tabs, no Move or Copy ---
    await clickFirstLine(page);
    await page.keyboard.type("main one");
    let list = await showList(page);
    assert((await page.locator("#view-list .notebook-tabs").isHidden()), "with Codex mode off the list has no tab bar");
    let row = list.locator(".list-row", { hasText: "main one" });
    await openTray(page, row);
    assert((await row.locator(".list-row-tray-btn[data-action=move-to-notebook]").count()) === 0, "Codex off: no Move to notebook in the tray");
    assert((await row.locator(".list-row-tray-btn[data-action=copy-to-notebook]").count()) === 0, "Codex off: no Copy to notebook in the tray");
    await list.locator("h1").click();
    await page.waitForTimeout(350);
    await page.click("#view-list .settings-btn");
    await page.locator("#view-settings:not([hidden])").waitFor();
    assert(!(await page.locator("#view-settings .codex-mode-toggle").isChecked()), "Codex mode must be off by default");
    assert((await page.locator("#view-settings .codex-mode-note").innerText()).includes("notebook"), "Codex mode has a short explanation");
    assert((await page.locator("#view-settings .codex-mode-help").getAttribute("href"))?.startsWith("https://") === true, "Codex mode links to a help page");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-settings-codex.png` });
    await page.locator("#view-settings .back-btn").click();
    console.log(`${tag} PASS: Codex mode is off by default, with an explanation and a help link, and the list shows no tabs or Move/Copy`);

    // --- Turn it on: with one notebook only the "+" tab is there; on the web it offers New notebook only ---
    await setCodex(page, true);
    list = await showList(page);
    assert((await tabLabels(page)).length === 0, "with one notebook there are no notebook tabs");
    const plus = page.locator("#view-list .notebook-tab-plus");
    assert(await plus.isVisible(), "the + tab shows with Codex mode on");
    assert((await plus.getAttribute("aria-label")) === "New notebook", "on the web the + tab offers New notebook only");
    await plus.click();
    const prompt = page.locator(".notebook-dialog");
    await prompt.waitFor();
    assert((await prompt.locator(".notebook-dialog-action").count()) === 0, "the web + tab opens New notebook directly, with no Import a folder choice");
    assert(await prompt.locator(".notebook-dialog-ok").isDisabled(), "a notebook needs a name");
    await prompt.locator(".notebook-dialog-input").fill("a/b");
    await prompt.locator(".notebook-dialog-ok").click();
    await page.locator(".notebook-dialog .confirm-message").waitFor();
    assert((await page.locator(".notebook-dialog .confirm-message").innerText()).includes("cannot be used"), "a name that cannot be a folder is refused with a message");
    await page.locator(".notebook-dialog .notebook-dialog-input").fill("Work");
    await page.locator(".notebook-dialog .notebook-dialog-ok").click();
    await page.waitForTimeout(500);
    assert((await tabLabels(page)).join() === "A,B,+".replace(",+", ""), `two tabs A and B expected, got ${(await tabLabels(page)).join()}`);
    assert((await page.locator("#view-list .notebook-tab-current").textContent()) === "B", "the new notebook's tab is current");
    assert((await previews(page)).length === 0, "a new notebook starts empty");
    console.log(`${tag} PASS: New notebook creates a notebook, labelled with the next letter, and shows its tab`);

    // --- Tabs: narrow, 44px touch targets, colour-coded, current highlighted ---
    const boxes = await page.locator("#view-list .notebook-tab").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    assert(boxes.every((b) => b.height >= 44 && b.width >= 44), "every tab keeps a 44px touch target");
    assert(boxes.every((b) => b.width <= 64), `tabs are narrow, got widths ${boxes.map((b) => b.width).join(",")}`);
    const colours = await page.locator("#view-list .notebook-tab[data-notebook]").evaluateAll((els) => els.map((el) => (el as HTMLElement).style.borderBottomColor));
    assert(new Set(colours).size === 2 && colours.every((c) => c !== ""), "each tab carries its own colour");
    const currentBg = await page.locator("#view-list .notebook-tab-current").evaluate((el) => getComputedStyle(el).backgroundColor);
    const otherBg = await page.locator("#view-list .notebook-tab[data-notebook]:not(.notebook-tab-current)").evaluate((el) => getComputedStyle(el).backgroundColor);
    assert(currentBg !== otherBg && otherBg === "rgba(0, 0, 0, 0)", "the current tab is filled, the others are not");
    console.log(`${tag} PASS: tabs are narrow, 44px tall, coloured, and the current one is highlighted`);

    // --- A new QuKi goes into the current notebook; each tab shows its own QuKis ---
    await newQuKiFromList(page, "work one");
    list = await showList(page);
    assert((await previews(page)).join() === "work one", "notebook B lists its own QuKi");
    await selectTab(page, "A");
    assert((await previews(page)).join() === "main one", "notebook A lists only its own QuKi");
    await selectTab(page, "B");
    await newQuKiFromList(page, "work two");
    await showList(page);
    assert((await previews(page)).join() === "work two,work one", "newest first inside notebook B");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-tabs.png` });
    console.log(`${tag} PASS: a new QuKi is created in the current notebook and each tab lists its own`);

    // --- Search stays inside the notebook ---
    await page.locator("#view-list .search-input").fill("main");
    await page.waitForTimeout(300);
    assert((await previews(page)).length === 0, "search in notebook B does not find a QuKi of notebook A");
    await page.locator("#view-list .search-input").fill("work");
    await page.waitForTimeout(300);
    assert((await previews(page)).length === 2, "search in notebook B finds its own QuKis");
    await page.locator("#view-list .search-input").fill("");
    await page.waitForTimeout(300);
    console.log(`${tag} PASS: search is inside the current notebook`);

    // --- Move to notebook: tray, picker, snackbar, no undo ---
    row = page.locator("#view-list .list-row", { hasText: "work two" });
    const moveBtn = await trayButton(page, row, "move-to-notebook");
    assert(!(await moveBtn.isDisabled()), "Move to notebook is available for an unlocked QuKi");
    await moveBtn.click();
    const picker = page.locator(".notebook-dialog");
    await picker.waitFor();
    assert((await picker.locator(".notebook-dialog-row").count()) === 1, "the picker lists the other notebooks only");
    assert((await picker.locator(".notebook-dialog-row .notebook-chip").textContent()) === "A", "the picker shows the notebook's label");
    assert((await picker.locator(".notebook-dialog-row .notebook-dialog-name").textContent()) === "Main folder", "the picker shows the notebook's name");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-move-picker.png` });
    await picker.locator(".notebook-dialog-row").click();
    assert((await toastText(page, "Moved to A.")) === "Moved to A.", "a move says Moved to A.");
    assert((await page.locator(".toast .toast-action:visible").count()) === 0, "a move has no undo");
    await page.waitForTimeout(300);
    assert((await previews(page)).join() === "work one", "the moved QuKi left notebook B");
    await selectTab(page, "A");
    assert((await previews(page)).sort().join() === "main one,work two", "the moved QuKi is in notebook A");
    console.log(`${tag} PASS: Move to notebook moves the QuKi, with a snackbar and no undo`);

    // --- Copy to notebook ---
    row = page.locator("#view-list .list-row", { hasText: "main one" });
    await (await trayButton(page, row, "copy-to-notebook")).click();
    await page.locator(".notebook-dialog .notebook-dialog-row").click();
    assert((await toastText(page, "Copied to B.")) === "Copied to B.", "a copy says Copied to B.");
    await page.waitForTimeout(300);
    assert((await previews(page)).sort().join() === "main one,work two", "a copy leaves the original in place");
    await selectTab(page, "B");
    assert((await previews(page)).sort().join() === "main one,work one", "the copy is in notebook B");
    console.log(`${tag} PASS: Copy to notebook leaves the original and adds a copy`);

    // --- A locked QuKi can be copied but not moved ---
    row = page.locator("#view-list .list-row", { hasText: "work one" });
    await (await trayButton(page, row, "lock")).click();
    await page.waitForTimeout(400);
    row = page.locator("#view-list .list-row", { hasText: "work one" });
    await openTray(page, row);
    assert(await row.locator(".list-row-tray-btn[data-action=move-to-notebook]").isDisabled(), "a locked QuKi cannot be moved");
    assert(!(await row.locator(".list-row-tray-btn[data-action=copy-to-notebook]").isDisabled()), "a locked QuKi can be copied");
    await (await trayButton(page, row, "lock")).click();
    await page.waitForTimeout(400);
    console.log(`${tag} PASS: a locked QuKi cannot be moved but can be copied`);

    // --- Properties: the notebook section, Move and Copy ---
    await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(300);
    await page.click("#btn-more");
    await page.click(".quki-menu [data-entry=properties]");
    const dialog = page.locator(".properties-dialog");
    await dialog.waitFor({ state: "visible" });
    const section = dialog.locator("[data-section=notebook]");
    assert((await section.locator(".notebook-chip").textContent()) === "B", "Properties shows the QuKi's notebook");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-properties-notebook.png` });
    await section.locator(".properties-notebook-move").click();
    await page.locator(".notebook-dialog .notebook-dialog-row").click();
    assert((await toastText(page, "Moved to A.")) === "Moved to A.", "Properties moves the QuKi");
    assert((await section.locator(".notebook-chip").textContent()) === "A", "Properties shows the new notebook after a move");
    await dialog.locator(".properties-close").click();
    await clickFirstLine(page);
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" edited");
    await page.waitForTimeout(100);
    await showList(page);
    await selectTab(page, "A");
    assert((await previews(page)).some((p) => p.includes("edited")), "editing a QuKi after moving it saves into its new notebook");
    await selectTab(page, "B");
    assert(!(await previews(page)).some((p) => p.includes("edited")), "and not into the old one");
    console.log(`${tag} PASS: Properties shows the notebook, moves from the editor, and the editor follows the QuKi`);

    // --- Per-notebook list order in Settings ---
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    assert((await page.locator("#view-settings .list-order-select").inputValue()) === "newest", "notebook B starts on Newest first");
    await page.locator("#view-settings .list-order-select").selectOption("manual");
    await page.waitForTimeout(300);
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(400);
    await selectTab(page, "A");
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.waitForTimeout(300);
    assert((await page.locator("#view-settings .list-order-select").inputValue()) === "newest", "notebook A keeps its own order");
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(400);
    await selectTab(page, "B");
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.waitForTimeout(300);
    assert((await page.locator("#view-settings .list-order-select").inputValue()) === "manual", "notebook B still has Manual");
    await page.locator("#view-settings .list-order-select").selectOption("newest");
    await page.waitForTimeout(300);
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(400);
    console.log(`${tag} PASS: the List order row follows the current notebook`);

    // --- Trash is per notebook ---
    row = page.locator("#view-list .list-row", { hasText: "main one" });
    await (await trayButton(page, row, "delete")).click();
    await page.waitForTimeout(400);
    await selectTab(page, "A");
    row = page.locator("#view-list .list-row", { hasText: "work two" });
    await (await trayButton(page, row, "delete")).click();
    await page.waitForTimeout(400);
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.locator("#view-settings .trash-btn").click();
    await page.locator("#view-trash:not([hidden])").waitFor();
    await page.waitForTimeout(500);
    assert((await page.locator("#view-trash .list-row-preview").allTextContents()).join() === "work two", "with Codex on Trash shows the current notebook's trash");
    await page.locator("#view-trash .back-btn").click();
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(400);
    await selectTab(page, "B");
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.locator("#view-settings .trash-btn").click();
    await page.locator("#view-trash:not([hidden])").waitFor();
    await page.waitForTimeout(500);
    assert((await page.locator("#view-trash .list-row-preview").allTextContents()).join() === "main one", "notebook B has its own trash");
    await page.locator("#view-trash .back-btn").click();
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(400);
    console.log(`${tag} PASS: each notebook has its own Trash`);

    // --- Notebook menu: rename, label, colour, order ---
    const tabB = page.locator("#view-list .notebook-tab[data-notebook=Work]");
    await longPress(page, tabB);
    const menuEntries = await page.locator(".notebook-menu .quki-menu-item").allTextContents();
    assert(menuEntries.join() === "Rename,Change label,Change colour,Move left,Move right,Remove", `notebook menu entries, got ${menuEntries.join()}`);
    assert(await page.locator(".notebook-menu [data-entry=right]").isDisabled(), "the last tab cannot move right");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-notebook-menu.png` });
    await page.locator(".notebook-menu [data-entry=rename]").click();
    await page.locator(".notebook-dialog .notebook-dialog-input").fill("Day job");
    await page.locator(".notebook-dialog .notebook-dialog-ok").click();
    await page.waitForTimeout(400);
    assert((await tabB.getAttribute("title")) === "Day job", "the name shows on a long-press and as the tab's title, never on the tab");
    assert((await tabB.textContent()) === "B", `the name is not on the tab, got "${await tabB.textContent()}"`);

    await longPress(page, tabB);
    await page.locator(".notebook-menu [data-entry=label]").click();
    await page.locator(".notebook-dialog .notebook-dialog-input").fill("W");
    await page.locator(".notebook-dialog .notebook-dialog-ok").click();
    await page.waitForTimeout(400);
    assert((await tabLabels(page)).join() === "A,W", `label changed, got ${(await tabLabels(page)).join()}`);

    await longPress(page, tabB);
    await page.locator(".notebook-menu [data-entry=colour]").click();
    await page.locator(".notebook-dialog .notebook-swatch").nth(6).click();
    await page.waitForTimeout(400);
    assert((await tabB.evaluate((el) => (el as HTMLElement).style.backgroundColor)) !== "", "the tab takes the chosen colour");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-tabs-recoloured.png` });

    await longPress(page, tabB);
    await page.locator(".notebook-menu [data-entry=left]").click();
    await page.waitForTimeout(500);
    assert((await tabLabels(page)).join() === "W,A", `tab moved left, got ${(await tabLabels(page)).join()}`);
    console.log(`${tag} PASS: a long-press renames, relabels, recolours and reorders a notebook`);

    // --- Persistence across a reload ---
    await page.reload();
    await page.waitForSelector(".cm-content");
    await page.waitForTimeout(500);
    await page.click("#btn-quki-list");
    await page.locator("#view-list:not([hidden])").waitFor();
    await page.waitForTimeout(500);
    assert((await tabLabels(page)).join() === "W,A", `tab order survives a reload, got ${(await tabLabels(page)).join()}`);
    assert((await page.locator("#view-list .notebook-tab[data-notebook=Work]").getAttribute("title")) === "Day job", "the name survives a reload");
    console.log(`${tag} PASS: Codex mode, notebooks, labels, colours and order survive a reload`);

    // --- Codex off: one list of every notebook, nothing disappears ---
    await setCodex(page, false);
    list = await showList(page);
    assert(await page.locator("#view-list .notebook-tabs").isHidden(), "Codex off hides the tabs");
    const everything = (await previews(page)).sort();
    assert(everything.some((p) => p.includes("work one")) && everything.some((p) => p === "main one" || p.includes("main")), `Codex off lists every notebook's QuKis, got ${everything.join("|")}`);
    row = list.locator(".list-row", { hasText: "work one" });
    await openTray(page, row);
    assert((await row.locator(".list-row-tray-btn[data-action=move-to-notebook]").count()) === 0, "Codex off: no Move to notebook");
    await list.locator("h1").click();
    await page.waitForTimeout(300);
    await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await clickFirstLine(page);
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" more");
    await showList(page);
    assert((await previews(page)).some((p) => p.includes("work one") && p.includes("more")), "a QuKi from another notebook edits in place with Codex off");
    await page.locator("#view-list .search-input").fill("main");
    await page.waitForTimeout(300);
    assert((await previews(page)).length >= 1, "Codex off: search spans every notebook");
    await page.locator("#view-list .search-input").fill("");
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.locator("#view-settings .trash-btn").click();
    await page.locator("#view-trash:not([hidden])").waitFor();
    await page.waitForTimeout(500);
    assert((await page.locator("#view-trash .list-row-preview").allTextContents()).sort().join() === "main one,work two", "Codex off: Trash lists every notebook's trashed QuKis");
    await page.locator("#view-trash .back-btn").click();
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(300);
    await newQuKiFromList(page, "created with codex off");
    await showList(page);
    await setCodex(page, true);
    await showList(page);
    await selectTab(page, "A");
    assert((await previews(page)).some((p) => p.includes("created with codex off")), "with Codex off a new QuKi goes to the main folder (notebook A)");
    await selectTab(page, "W");
    assert(!(await previews(page)).some((p) => p.includes("created with codex off")), "and not into the other notebook");
    console.log(`${tag} PASS: with Codex mode off the list shows every notebook's QuKis and new QuKis go to the main folder; turning it on brings the tabs back`);

    // --- Remove: move the QuKis to the main folder ---
    await longPress(page, page.locator("#view-list .notebook-tab[data-notebook=Work]"));
    await page.locator(".notebook-menu [data-entry=remove]").click();
    const removeDialog = page.locator(".notebook-dialog");
    await removeDialog.waitFor();
    assert((await removeDialog.locator(".confirm-title").innerText()).includes("Day job"), "Remove names the notebook");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-remove.png` });
    await removeDialog.locator(".notebook-remove-move").click();
    await page.waitForTimeout(600);
    assert((await tabLabels(page)).length === 0, "after removing the only extra notebook there are no notebook tabs");
    assert((await previews(page)).some((p) => p.includes("work one")), "the removed notebook's QuKis moved to the main folder");
    console.log(`${tag} PASS: Remove can move the notebook's QuKis to the main folder`);

    // --- Remove: leave them, and nothing is deleted ---
    await page.locator("#view-list .notebook-tab-plus").click();
    await page.locator(".notebook-dialog .notebook-dialog-input").fill("Scratch");
    await page.locator(".notebook-dialog .notebook-dialog-ok").click();
    await page.waitForTimeout(500);
    await newQuKiFromList(page, "left behind");
    await showList(page);
    assert((await previews(page)).join() === "left behind", "the new notebook holds its QuKi");
    await longPress(page, page.locator("#view-list .notebook-tab[data-notebook=Scratch]"));
    await page.locator(".notebook-menu [data-entry=remove]").click();
    await page.locator(".notebook-dialog .notebook-remove-leave").click();
    await page.waitForTimeout(600);
    assert(!(await previews(page)).some((p) => p.includes("left behind")), "left-behind QuKis leave the list");
    await setCodex(page, false);
    await showList(page);
    assert(!(await previews(page)).some((p) => p.includes("left behind")), "and stay out of the single list too, since the folder is no longer a notebook");
    console.log(`${tag} PASS: Remove can leave the QuKis where they are, and they leave the list`);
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
