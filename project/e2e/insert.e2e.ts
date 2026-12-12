import { chromium, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";
import { menuEntryDisabled } from "./menu.ts";

type QukiWindow = typeof window & {
  qukiView: { state: { doc: { toString(): string; length: number } }; contentDOM: HTMLElement };
  qukiSystemBack: () => Promise<void>;
};

const ONE_PX_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const PAST_UNDO_GROUPING_MS = 700;

const body = (page: Page): Promise<string> => page.evaluate(() => (window as QukiWindow).qukiView.state.doc.toString());
const editorHasFocus = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement === (window as QukiWindow).qukiView.contentDOM);
const localDate = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });

async function openInsertPanel(page: Page): Promise<void> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=insert]");
  await page.locator(".quki-menu[aria-label=Insert]").waitFor();
}

async function insert(page: Page, entry: "timestamp" | "date"): Promise<void> {
  await openInsertPanel(page);
  await page.click(`.quki-menu [data-entry=${entry}]`);
  await page.locator(".quki-menu").waitFor({ state: "detached" });
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.INSERT_SHOTS;
  const scheme = process.env.INSERT_SCHEME === "light" ? "light" : "dark";
  const tag = "[e2e-insert]";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    await page.goto(url);
    await page.waitForSelector(".cm-content");
    await page.waitForFunction(() => typeof (window as QukiWindow).qukiSystemBack === "function");

    // --- The menu lists Insert first, icon-only; the panel holds Photo, Timestamp, Date ---
    await clickFirstLine(page);
    await page.keyboard.type("ab");
    await page.click("#btn-more");
    const ids = await page.locator(".quki-menu .quki-menu-item").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.entry));
    assert(JSON.stringify(ids) === JSON.stringify(["insert", "find", "properties", "settings", "delete"]), `${tag} menu order, got ${JSON.stringify(ids)}`);
    assert((await page.locator(".quki-menu [data-entry=insert]").getAttribute("aria-label")) === "Insert", `${tag} Insert needs its accessible name`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-menu-with-insert.png` });
    await page.click(".quki-menu [data-entry=insert]");
    await page.locator(".quki-menu[aria-label=Insert]").waitFor();
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-insert-panel.png` });
    const items = await page.locator(".quki-menu .quki-menu-item").evaluateAll((els) =>
      els.map((el) => ({
        entry: (el as HTMLElement).dataset.entry,
        label: el.getAttribute("aria-label"),
        text: (el.textContent ?? "").trim(),
        height: el.getBoundingClientRect().height,
        icon: el.querySelectorAll("svg").length,
      })),
    );
    assert(
      JSON.stringify(items.map((i) => [i.entry, i.label])) === JSON.stringify([["photo", "Photo"], ["timestamp", "Timestamp"], ["date", "Date"], ["link", "Link"]]),
      `${tag} panel entries, got ${JSON.stringify(items)}`,
    );
    assert(items.every((i) => i.text === "" && i.icon === 1 && i.height >= 44), `${tag} panel items must be icon-only with 44px targets, got ${JSON.stringify(items)}`);
    console.log(`${tag} PASS: Insert is first in More; its panel is icon-only with Photo, Timestamp, Date and Link`);

    // --- Escape closes the panel; so does Android Back ---
    await page.keyboard.press("Escape");
    await page.locator(".quki-menu").waitFor({ state: "detached" });
    await openInsertPanel(page);
    await page.evaluate(() => (window as QukiWindow).qukiSystemBack());
    await page.locator(".quki-menu").waitFor({ state: "detached" });
    assert(await page.locator("#view-editor").isVisible(), `${tag} Back closes the panel without leaving the editor`);
    assert((await body(page)) === "ab", `${tag} closing the panel inserts nothing`);
    await openInsertPanel(page);
    await page.keyboard.press("ArrowDown");
    const focused = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.entry);
    assert(focused === "timestamp", `${tag} arrow keys move through the panel, got ${focused}`);
    await page.keyboard.press("Escape");
    await page.locator(".quki-menu").waitFor({ state: "detached" });
    console.log(`${tag} PASS: Escape and Back close the panel, arrows move`);

    // --- Date at the caret, edit mode stays on ---
    await clickFirstLine(page);
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await insert(page, "date");
    const today = await localDate(page);
    assert((await body(page)) === `a${today}b`, `${tag} Date goes in at the caret, got ${await body(page)}`);
    assert(await editorHasFocus(page), `${tag} the editor keeps focus (edit mode) after an insert`);
    assert(await page.locator(".formatting-toolbar").first().isVisible(), `${tag} the toolbar stays up after an insert`);
    console.log(`${tag} PASS: Date inserted at the caret; edit mode kept`);

    // --- Timestamp, in a format, and undo takes out just the insert ---
    await page.keyboard.press("End");
    await page.waitForTimeout(PAST_UNDO_GROUPING_MS);
    await page.keyboard.type(" ");
    await insert(page, "timestamp");
    const withStamp = await body(page);
    assert(new RegExp(`^a${today}b ${today} \\d\\d:\\d\\d$`).test(withStamp), `${tag} Timestamp format, got ${withStamp}`);
    await page.keyboard.press("Control+z");
    assert((await body(page)) === `a${today}b `, `${tag} one undo removes the whole timestamp, got ${await body(page)}`);
    await page.keyboard.press("Control+y");
    assert((await body(page)) === withStamp, `${tag} redo brings it back as one step`);
    console.log(`${tag} PASS: Timestamp format and undo/redo as one step`);

    // --- A selection is replaced ---
    await page.keyboard.press("Control+a");
    await insert(page, "date");
    assert((await body(page)) === today, `${tag} the selection is replaced, got ${await body(page)}`);
    console.log(`${tag} PASS: insert replaces a selection`);

    // --- Photo through the file chooser ---
    await page.keyboard.press("Control+a");
    await page.keyboard.type("A\nB");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("End");
    await openInsertPanel(page);
    const chooser = page.waitForEvent("filechooser");
    await page.click(".quki-menu [data-entry=photo]");
    const fileChooser = await chooser;
    assert(fileChooser.isMultiple() === false, `${tag} the chooser takes one photo`);
    await fileChooser.setFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(ONE_PX_PNG_BASE64, "base64") });
    await page.waitForFunction(() => /!\[\]\(media\/[0-9a-f-]+\.png\)/.test((window as QukiWindow).qukiView.state.doc.toString()), undefined, { timeout: 5000 });
    const afterPhoto = await body(page);
    const match = /^A(!\[\]\((media\/([0-9a-f-]+\.png))\))\nB$/.exec(afterPhoto);
    assert(match !== null, `${tag} the photo link goes in at the caret as a relative link, got ${afterPhoto}`);
    const stored = await page.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory();
      const media = await (await root.getDirectoryHandle("quki")).getDirectoryHandle("media");
      return (await (await media.getFileHandle(name)).getFile()).size;
    }, match![3]!);
    assert(stored === Buffer.from(ONE_PX_PNG_BASE64, "base64").length, `${tag} the photo's bytes are in media/, got ${stored}`);
    await page.evaluate(() => (window as QukiWindow).qukiView.contentDOM.blur());
    await page.waitForFunction(() => {
      const img = document.querySelector<HTMLImageElement>(".cm-quki-image");
      return img !== null && img.complete && img.naturalWidth > 0;
    });
    console.log(`${tag} PASS: a photo chosen in the file chooser lands in media/ with a relative link that renders`);

    // --- Reading mode: inserts at the stored caret and stays in reading mode ---
    assert(!(await editorHasFocus(page)), `${tag} reading mode before the insert`);
    await insert(page, "date");
    assert((await body(page)).includes(today), `${tag} Insert works in reading mode`);
    assert(!(await editorHasFocus(page)), `${tag} Insert in reading mode stays in reading mode`);
    console.log(`${tag} PASS: Insert in reading mode keeps reading mode`);

    // --- Auto-save picks the insert up ---
    await page.waitForTimeout(2500);
    await page.reload();
    await page.waitForSelector(".cm-content");
    await page.click("#btn-quki-list");
    await page.locator("#view-list .list-row", { hasText: today }).first().waitFor();
    console.log(`${tag} PASS: an insert is saved like any edit (found in the list after a reload)`);

    // --- A blank QuKi starts like typing does, and saves ---
    await page.evaluate(() => (window as QukiWindow).qukiSystemBack());
    await page.click("#btn-new-quki");
    await page.waitForFunction(() => (window as QukiWindow).qukiView.state.doc.length === 0);
    await insert(page, "timestamp");
    assert(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(await body(page)), `${tag} Insert into a blank QuKi, got ${await body(page)}`);
    await page.waitForTimeout(2500);
    await page.click("#btn-quki-list");
    await page.locator("#view-list .list-row", { hasText: /^\s*\d{4}-\d\d-\d\d \d\d:\d\d/ }).first().waitFor();
    console.log(`${tag} PASS: Insert into a blank QuKi starts it and saves it`);

    // --- Locked: disabled ---
    await page.locator("#view-list .list-row", { hasText: /^\s*\d{4}-\d\d-\d\d \d\d:\d\d/ }).first().locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.click("#btn-more");
    await page.click(".quki-menu [data-entry=properties]");
    const dialog = page.locator(".properties-dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-close").click();
    assert(await menuEntryDisabled(page, "insert"), `${tag} Insert is disabled on a locked QuKi`);
    console.log(`${tag} PASS: Insert is disabled on a locked QuKi`);

    assert(pageErrors.length === 0, `${tag} page errors: ${pageErrors.join("; ")}`);
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
