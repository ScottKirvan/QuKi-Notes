import { chromium, type Locator, type Page } from "playwright";

import { assert, serveDist } from "./serveDist.ts";

const tag = "[e2e-tags]";

type View = {
  state: { doc: { toString(): string; length: number }; selection: { main: { head: number } } };
  dispatch: (spec: unknown) => void;
  focus: () => void;
};
type Win = typeof window & { qukiView: View };

const A_DOC = ["Trip #Work notes", "see #workshop, `#code` and https://x.com/a#frag", "again #work.", "", "| h | i |", "| - | - |", "| #intable | y |"].join("\n");

async function setDoc(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => {
    const view = (window as Win).qukiView;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } });
  }, text);
  await page.waitForTimeout(2500);
}

async function doc(page: Page): Promise<string> {
  return page.evaluate(() => (window as Win).qukiView.state.doc.toString());
}

async function openList(page: Page): Promise<Locator> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row").first().waitFor();
  await page.waitForTimeout(300);
  return list;
}

async function openRow(page: Page, text: string): Promise<void> {
  const list = await openList(page);
  await list.locator(".list-row", { hasText: text }).first().locator(".list-row-content").click({ position: { x: 150, y: 20 } });
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(400);
}

async function listPreviews(page: Page): Promise<string[]> {
  await page.waitForTimeout(500);
  return page.locator("#view-list .list-row-preview").allTextContents();
}

async function listIsOpenWith(page: Page, query: string): Promise<void> {
  await page.waitForSelector("#view-list:not([hidden])", { timeout: 5000 });
  await page
    .waitForFunction((q) => (document.querySelector("#view-list .search-input") as HTMLInputElement).value === q, query, { timeout: 5000 })
    .catch(async () => {
      const value = await page.locator("#view-list .search-input").inputValue();
      throw new Error(`ASSERTION FAILED: the list's search box should hold "${query}", got "${value}"`);
    });
  await page.locator("#view-list .list-row").first().waitFor({ timeout: 5000 });
}

async function backToEditor(page: Page): Promise<void> {
  await page.locator("#view-list .back-btn").click();
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(400);
}

async function editorFocused(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement?.closest(".cm-content") != null);
}

function tagNamed(page: Page, name: string): Locator {
  return page.locator(".cm-content .cm-quki-tag").filter({ hasText: new RegExp(`^${name}$`) }).first();
}

async function tagTexts(page: Page): Promise<string[]> {
  return page.locator(".cm-content .cm-quki-tag").allTextContents();
}

async function openTray(page: Page, row: Locator): Promise<void> {
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const startX = box.x + box.width - 10;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (250 * i) / 12, y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.TAGS_SHOTS;
  const scheme = process.env.TAGS_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    // Given three saved QuKis: one with tags, one with only a longer tag, one with none
    await setDoc(page, "Longer one: #workshop only");
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await setDoc(page, "No tags in this one");
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await setDoc(page, A_DOC);

    // Then tags are drawn as tags, in the --tag-color, and code, URLs and the like are not
    const drawn = await tagTexts(page);
    assert(JSON.stringify(drawn) === JSON.stringify(["#Work", "#workshop", "#work", "#intable"]), `expected the four tags drawn, got ${JSON.stringify(drawn)}`);
    const colours = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--tag-color)";
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      const actual = getComputedStyle(document.querySelector(".cm-content .cm-quki-tag")!).color;
      return { expected, actual };
    });
    assert(colours.expected === colours.actual, `a tag should use --tag-color (${colours.expected}), got ${colours.actual}`);
    assert((await doc(page)) === A_DOC, "drawing tags must not change the text");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-editor-tags.png` });
    console.log(`${tag} PASS: tags are drawn as tags in --tag-color; code, a URL fragment and the text itself are untouched`);

    // When the QuKi is opened for reading and a tag is tapped
    await openRow(page, "Trip");
    assert(!(await editorFocused(page)), "precondition: an opened QuKi is in reading mode");
    await tagNamed(page, "#work").click();

    // Then the list opens with that tag in the search box and the ordinary search's results
    await listIsOpenWith(page, "#work");
    const previews = await listPreviews(page);
    assert(previews.some((p) => p.includes("Trip")) && previews.some((p) => p.includes("Longer one")), `#work should find the QuKis holding #work and #workshop, got ${JSON.stringify(previews)}`);
    assert(!previews.some((p) => p.includes("No tags")), `#work must not find a QuKi without it, got ${JSON.stringify(previews)}`);
    assert((await page.locator("#view-list .search-hit").count()) > 0, "the results should highlight the match");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-list-after-tag-tap.png` });
    console.log(`${tag} PASS: a tap in reading mode opens the list with the tag searched`);

    // And Back returns to the QuKi, unchanged
    await backToEditor(page);
    assert((await doc(page)) === A_DOC, "Back from the list returns to the same QuKi");
    assert(!(await editorFocused(page)), "a tag tap in reading mode must not start editing");
    console.log(`${tag} PASS: Back returns to the QuKi, still reading`);

    // When editing, a tap on a tag elsewhere than the caret opens the search too
    await page.evaluate(() => {
      const view = (window as Win).qukiView;
      view.dispatch({ selection: { anchor: 3 } });
      view.focus();
    });
    await page.waitForTimeout(300);
    assert(await editorFocused(page), "precondition: editing");
    await tagNamed(page, "#Work").click();
    await listIsOpenWith(page, "#Work");
    await backToEditor(page);
    assert((await doc(page)) === A_DOC, "the text is unchanged after an edit-mode tag tap");
    console.log(`${tag} PASS: a tap in edit mode opens the search too`);

    // When the caret is inside the tag being edited, a tap is plain text
    await page.evaluate(() => {
      const view = (window as Win).qukiView;
      const at = view.state.doc.toString().indexOf("#Work") + 3;
      view.dispatch({ selection: { anchor: at } });
      view.focus();
    });
    await page.waitForTimeout(300);
    await tagNamed(page, "#Work").click({ position: { x: 4, y: 6 } });
    await page.waitForTimeout(400);
    assert(await page.locator("#view-list").isHidden(), "a tap on the tag the caret is in must not open the list");
    console.log(`${tag} PASS: a tap on the tag being edited places the caret`);

    // A selection: tapping a tag with text selected does not open the list
    await page.evaluate(() => {
      const view = (window as Win).qukiView;
      view.dispatch({ selection: { anchor: 0, head: 4 } });
      view.focus();
    });
    await tagNamed(page, "#workshop").click();
    await page.waitForTimeout(400);
    assert(await page.locator("#view-list").isHidden(), "a tap while text is selected must not open the list");
    console.log(`${tag} PASS: a tap with a selection does not open the list`);

    // A tag in a rendered table opens the search
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(300);
    await page.locator(".cm-quki-table .cm-quki-tag", { hasText: "#intable" }).click();
    await listIsOpenWith(page, "#intable");
    await backToEditor(page);
    console.log(`${tag} PASS: a tag in a rendered table opens the search`);

    // Plain-text mode draws nothing
    await page.click("#btn-mode-toggle");
    await page.waitForTimeout(400);
    assert((await tagTexts(page)).length === 0, "plain-text mode must not draw tags");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-plain-text.png` });
    await page.click("#btn-mode-toggle");
    await page.waitForTimeout(400);
    assert((await tagTexts(page)).length === 4, "rendered mode draws tags again");
    console.log(`${tag} PASS: plain-text mode does not draw tags`);

    // Locked QuKi: the tap still works
    let list = await openList(page);
    let row = list.locator(".list-row", { hasText: "Trip" });
    await openTray(page, row);
    await row.locator(".list-row-tray-btn[data-action=lock]").click();
    await page.waitForTimeout(400);
    await list.locator("h1").click();
    await page.waitForTimeout(350);
    await list.locator(".list-row", { hasText: "Trip" }).first().locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(400);
    assert((await page.locator(".cm-content").getAttribute("contenteditable")) === "false", "precondition: the QuKi is locked");
    await tagNamed(page, "#work").click();
    await listIsOpenWith(page, "#work");
    await backToEditor(page);
    assert((await doc(page)) === A_DOC, "a locked QuKi is unchanged");
    console.log(`${tag} PASS: a tag tap works on a locked QuKi`);
    list = await openList(page);
    row = list.locator(".list-row", { hasText: "Trip" });
    await openTray(page, row);
    await row.locator(".list-row-tray-btn[data-action=lock]").click();
    await page.waitForTimeout(400);
    await list.locator("h1").click();

    // Codex mode on: the same tap, the list's own scope
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.locator("#view-settings .codex-mode-toggle").check();
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(500);
    await list.locator(".list-row", { hasText: "Trip" }).first().locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(400);
    await tagNamed(page, "#work").click();
    await listIsOpenWith(page, "#work");
    assert(await page.locator("#view-list .notebook-tabs").isVisible(), "with Codex mode on the list shows its notebook tabs");
    const codexPreviews = await listPreviews(page);
    assert(codexPreviews.some((p) => p.includes("Trip")), `Codex on: the tag search should find the QuKi, got ${JSON.stringify(codexPreviews)}`);
    assert(!codexPreviews.some((p) => p.includes("No tags")), "Codex on: no unrelated QuKi");
    console.log(`${tag} PASS: with Codex mode on the tap opens the list's own search`);

    // The numbers setting: off by default, flipped in Settings, live in the editor
    await page.locator("#view-list .back-btn").click();
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const view = (window as Win).qukiView;
      view.dispatch({ changes: { from: view.state.doc.length, insert: " Year #2026 here" } });
    });
    await page.waitForTimeout(300);
    assert(!(await tagTexts(page)).includes("#2026"), "with the numbers setting off, #2026 is plain text");
    const setNumbers = async (on: boolean): Promise<void> => {
      await openList(page);
      await page.locator("#view-list .settings-btn").click();
      await page.locator("#view-settings:not([hidden])").waitFor();
      const toggle = page.locator("#view-settings .numbers-are-tags-toggle");
      if (on) await toggle.check();
      else await toggle.uncheck();
      if (shots && on) await page.screenshot({ path: `${shots}/${scheme}-settings-numbers.png` });
      await page.locator("#view-settings .back-btn").click();
      await page.locator("#view-list .back-btn").click();
      await page.waitForSelector("#view-editor:not([hidden])");
      await page.waitForTimeout(400);
    };
    assert(!(await page.evaluate(() => document.querySelector(".numbers-are-tags-toggle") === null)), "the setting's switch exists");
    await setNumbers(true);
    assert((await tagTexts(page)).includes("#2026"), "with the numbers setting on, #2026 is a tag");
    await tagNamed(page, "#2026").click();
    await listIsOpenWith(page, "#2026");
    await page.locator("#view-list .back-btn").click();
    await page.waitForSelector("#view-editor:not([hidden])");
    await setNumbers(false);
    assert(!(await tagTexts(page)).includes("#2026"), "turning the setting off makes #2026 plain text again");
    console.log(`${tag} PASS: the numbers setting is off by default and turns #2026 into a tag live`);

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
