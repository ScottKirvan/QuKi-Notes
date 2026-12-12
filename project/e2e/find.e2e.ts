import { chromium, type Browser, type Page } from "playwright";

import { clickMenuEntry } from "./menu.ts";
import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

type QukiWindow = typeof window & {
  qukiView: {
    state: { doc: { toString(): string; length: number }; selection: { main: { from: number; to: number } } };
    contentDOM: HTMLElement;
    scrollDOM: HTMLElement;
    dispatch(spec: unknown): void;
  };
  qukiSystemBack: () => Promise<void>;
};

const tag = "[e2e-find]";
const MATCHES = ".cm-quki-find-match, .cm-quki-find-current";

const body = (page: Page): Promise<string> => page.evaluate(() => (window as QukiWindow).qukiView.state.doc.toString());
const selection = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const { from, to } = (window as QukiWindow).qukiView.state.selection.main;
    return JSON.stringify({ from, to });
  });
const setText = (page: Page, doc: string): Promise<void> =>
  page.evaluate((text) => {
    const view = (window as QukiWindow).qukiView;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } });
  }, doc);
const select = (page: Page, from: number, to: number = from): Promise<void> =>
  page.evaluate(([a, b]) => (window as QukiWindow).qukiView.dispatch({ selection: { anchor: a, head: b } }), [from, to] as const);
const editorHasFocus = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement === (window as QukiWindow).qukiView.contentDOM);
const fieldHasFocus = (page: Page): Promise<boolean> => page.evaluate(() => document.activeElement?.classList.contains("find-input") === true);
const count = (page: Page): Promise<string> => page.locator(".find-count").innerText();
const barVisible = (page: Page): Promise<boolean> => page.locator(".find-bar").isVisible();
const toolbarVisible = (page: Page): Promise<boolean> => page.locator("#view-editor .formatting-toolbar").isVisible();
const currentText = (page: Page): Promise<string> => page.locator(".cm-quki-find-current").first().innerText();

const mdFiles = (page: Page): Promise<Record<string, number>> =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle("quki");
    const out: Record<string, number> = {};
    for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (handle.kind === "file" && name.endsWith(".md")) out[name] = (await (handle as FileSystemFileHandle).getFile()).lastModified;
    }
    return out;
  });

async function currentIsInView(page: Page): Promise<boolean> {
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const current = document.querySelector(".cm-quki-find-current")?.getBoundingClientRect();
    const scroller = (window as QukiWindow).qukiView.scrollDOM.getBoundingClientRect();
    return current !== undefined && current.top >= scroller.top && current.bottom <= scroller.bottom;
  });
}

async function openFind(page: Page): Promise<void> {
  await clickMenuEntry(page, "find");
  await page.locator(".find-bar").waitFor({ state: "visible" });
}

const longDoc = (): string => {
  const lines: string[] = [];
  for (let i = 1; i <= 90; i++) {
    lines.push(
      i === 1
        ? "The first needle is here"
        : i === 3
          ? "Second Needle"
          : i === 5
            ? "needle needle together"
            : i === 40
              ? "A word in the middle"
              : i === 85
                ? "needle at the end"
                : `Filler line number ${i} with nothing to see`,
    );
  }
  return lines.join("\n\n");
};

async function mouseScenario(browser: Browser, url: string, scheme: "dark" | "light"): Promise<void> {
  const shots = process.env.FIND_SHOTS;
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await page.waitForFunction(() => typeof (window as QukiWindow).qukiSystemBack === "function");

  await clickFirstLine(page);
  await page.keyboard.type("seed");
  await setText(page, longDoc());
  await page.waitForTimeout(2600);
  const savedBefore = await mdFiles(page);
  const textBefore = await body(page);

  // --- Menu: Find sits right after Insert, above the separator; icon only, with a name ---
  await page.click("#btn-more");
  const order = await page.locator(".quki-menu [data-entry]").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.entry));
  assert(JSON.stringify(order) === JSON.stringify(["insert", "find", "properties", "settings", "delete"]), `${tag} menu order, got ${order}`);
  const findItem = page.locator(".quki-menu [data-entry=find]");
  assert((await findItem.getAttribute("aria-label")) === "Find" && (await findItem.innerText()) === "", `${tag} Find is icon-only with an accessible name`);
  await page.keyboard.press("Escape");
  assert((await page.locator("#view-editor .formatting-toolbar [aria-label=Find]").count()) === 0, `${tag} Find is not on the formatting toolbar`);

  // --- Opening from the menu in edit mode: bar shows, field focused, no text change ---
  await page.locator(".cm-content .cm-line").first().click();
  assert(await editorHasFocus(page), `${tag} edit mode before opening`);
  await select(page, 0);
  await openFind(page);
  assert(await fieldHasFocus(page), `${tag} the field is focused on open`);
  assert((await count(page)) === "", `${tag} no count before typing`);
  assert((await page.locator(MATCHES).count()) === 0, `${tag} an empty query highlights nothing`);
  const labels = await page.locator(".find-bar button").evaluateAll((els) => els.map((el) => [el.getAttribute("aria-label"), el.textContent]));
  assert(
    JSON.stringify(labels) === JSON.stringify([["Match case", ""], ["Previous match", ""], ["Next match", ""], ["Close find", ""]]),
    `${tag} icon-only buttons with names, got ${JSON.stringify(labels)}`,
  );
  const barBox = (await page.locator(".find-bar").boundingBox())!;
  const headerBox = (await page.locator("#view-editor .app-header").boundingBox())!;
  assert(Math.abs(barBox.y - (headerBox.y + headerBox.height)) < 1 && barBox.x + barBox.width <= 390.5, `${tag} the bar sits below the app bar, inside the screen`);
  console.log(`${tag} PASS (${scheme}): Find opens from the More menu with the field focused`);

  // --- Typing: count, first match at or after the caret, every match marked, current distinct ---
  await page.keyboard.type("needle");
  assert((await count(page)) === "1 of 5", `${tag} count after typing, got ${await count(page)}`);
  assert((await page.locator(MATCHES).count()) === 4 && (await page.locator(".cm-quki-find-current").count()) === 1, `${tag} the four matches in view are marked, one current, got ${await page.locator(MATCHES).count()} / ${await page.locator(".cm-quki-find-current").count()}`);
  assert((await currentText(page)) === "needle", `${tag} first match is current`);
  const colours = await page.evaluate(() => {
    const bg = (sel: string): string => getComputedStyle(document.querySelector(sel)!).backgroundColor;
    return [bg(".cm-quki-find-match"), bg(".cm-quki-find-current")];
  });
  assert(colours[0] !== colours[1] && colours[0] !== "rgba(0, 0, 0, 0)" && colours[1] !== "rgba(0, 0, 0, 0)", `${tag} current differs from other matches: ${colours}`);
  assert((await body(page)) === textBefore, `${tag} typing in the field leaves the text alone`);
  assert((await selection(page)) === '{"from":0,"to":0}', `${tag} the editor's caret is not moved by searching, got ${await selection(page)}`);
  if (shots) await page.screenshot({ path: `${shots}/${scheme}-find-rendered.png` });

  // --- Next, previous, wrap, scroll into view ---
  await page.keyboard.press("Enter");
  assert((await count(page)) === "2 of 5" && (await currentText(page)) === "Needle" && (await currentIsInView(page)), `${tag} Enter goes to the next match and scrolls it into view (${await count(page)})`);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  assert((await count(page)) === "5 of 5" && (await currentIsInView(page)), `${tag} reaches the last match, in view (${await count(page)})`);
  await page.keyboard.press("Enter");
  assert((await count(page)) === "1 of 5" && (await currentIsInView(page)), `${tag} wraps past the last match to the first`);
  await page.keyboard.press("Shift+Enter");
  assert((await count(page)) === "5 of 5", `${tag} Shift+Enter from the first wraps to the last`);
  await page.click(".find-prev");
  assert((await count(page)) === "4 of 5", `${tag} the previous button steps back`);
  await page.click(".find-next");
  assert((await count(page)) === "5 of 5" && (await fieldHasFocus(page)), `${tag} the next button steps on and keeps the field focused`);
  console.log(`${tag} PASS (${scheme}): count, next/previous, wrap, scroll into view`);

  // --- Case toggle ---
  await page.click(".find-case");
  assert((await page.locator(".find-case").getAttribute("aria-pressed")) === "true", `${tag} case toggle is pressed`);
  assert((await page.locator(".cm-quki-find-current").count()) === 1 && (await count(page)).endsWith(" of 4"), `${tag} case-sensitive finds 4, got ${await count(page)}`);
  await page.click(".find-case");
  assert((await count(page)).endsWith(" of 5"), `${tag} case toggle off again`);
  await page.fill(".find-input", "zzzz");
  assert((await count(page)) === "No matches" && (await page.locator(MATCHES).count()) === 0, `${tag} No matches`);
  await page.fill(".find-input", "");
  assert((await count(page)) === "" && (await page.locator(MATCHES).count()) === 0, `${tag} clearing the query clears everything`);

  // --- Retyping keeps the current match; the caret start is honoured ---
  await select(page, (await body(page)).indexOf("Second"));
  await page.fill(".find-input", "need");
  assert((await currentText(page)) === "Need" && (await count(page)).startsWith("2 of"), `${tag} first match at or after the caret, got ${await count(page)}`);
  await page.keyboard.type("le");
  assert((await count(page)) === "2 of 5", `${tag} extending the query keeps the same match`);

  // --- Escape closes; edit mode comes back with the editor focused ---
  await page.keyboard.press("Escape");
  assert(!(await barVisible(page)) && (await page.locator(MATCHES).count()) === 0, `${tag} Escape closes the bar and clears the marks`);
  assert((await editorHasFocus(page)) && (await toolbarVisible(page)), `${tag} closing gives the editor and edit mode back`);
  assert((await body(page)) === textBefore, `${tag} text unchanged after a whole search`);
  await page.waitForTimeout(2600);
  const savedAfter = await mdFiles(page);
  assert(JSON.stringify(savedAfter) === JSON.stringify(savedBefore), `${tag} searching does not touch the saved files or their modification times`);
  console.log(`${tag} PASS (${scheme}): case toggle, no matches, retyping, Escape, focus back, nothing saved`);

  // --- Ctrl+F in reading mode, prefilled from a selection; closing leaves reading mode ---
  await page.evaluate(() => (window as QukiWindow).qukiView.contentDOM.blur());
  await page.waitForFunction(() => document.querySelector("#view-editor .formatting-toolbar") === null || getComputedStyle(document.querySelector("#view-editor .formatting-toolbar")!).display === "none" || document.querySelector<HTMLElement>("#view-editor .formatting-toolbar")!.hidden);
  const at = (await body(page)).indexOf("middle");
  await select(page, at, at + "middle".length);
  await page.keyboard.press("Control+F");
  await page.locator(".find-bar").waitFor({ state: "visible" });
  assert((await page.inputValue(".find-input")) === "middle" && (await fieldHasFocus(page)), `${tag} Ctrl+F opens with the selected text prefilled`);
  assert((await count(page)) === "1 of 1" && (await currentIsInView(page)), `${tag} reading mode finds and scrolls`);
  await page.keyboard.press("Control+F");
  assert(await fieldHasFocus(page), `${tag} Ctrl+F again keeps the field focused`);
  await page.keyboard.press("Escape");
  assert(!(await barVisible(page)) && !(await editorHasFocus(page)) && !(await toolbarVisible(page)), `${tag} closing in reading mode stays in reading mode`);
  await select(page, 0, 30);
  await page.keyboard.press("Control+F");
  assert((await page.inputValue(".find-input")) === "middle", `${tag} a multi-line selection is not prefilled; the last query stays`);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+F");
  assert(await barVisible(page), `${tag} Cmd+F opens it too`);

  // --- Android Back closes the bar first ---
  await page.evaluate(() => (window as QukiWindow).qukiSystemBack());
  assert(!(await barVisible(page)) && (await page.locator("#view-editor").isVisible()), `${tag} Back closes the bar and stays in the editor`);
  console.log(`${tag} PASS (${scheme}): Ctrl+F/Cmd+F, prefill, reading mode, Back`);

  // --- Plain-text mode ---
  await page.click("#btn-mode-toggle");
  await page.keyboard.press("Control+F");
  await page.fill(".find-input", "needle");
  assert((await count(page)).endsWith(" of 5") && (await page.locator(MATCHES).count()) >= 1 && (await page.locator(".cm-quki-find-current").count()) === 1, `${tag} plain text mode marks the matches, got ${await count(page)} with ${await page.locator(MATCHES).count()} marks`);
  if (shots) await page.screenshot({ path: `${shots}/${scheme}-find-plain.png` });
  await page.keyboard.press("Escape");
  await page.click("#btn-mode-toggle");

  // --- Hidden source: a link's URL and an image's path are revealed while current ---
  await setText(page, "see [the site](https://example.com/page) now\n\n![a cat](media/cat-photo.png)\n\n**bold** end");
  await page.keyboard.press("Control+F");
  await page.fill(".find-input", "example");
  assert((await count(page)) === "1 of 1", `${tag} a match inside a link's URL is found`);
  assert((await page.locator(".cm-line").first().innerText()).includes("https://example.com/page"), `${tag} the link's source is shown while its URL is the current match`);
  assert((await currentText(page)) === "example", `${tag} the URL match itself is marked`);
  if (shots) await page.screenshot({ path: `${shots}/${scheme}-find-hidden-url.png` });
  await page.fill(".find-input", "cat-photo");
  assert((await count(page)) === "1 of 1" && (await page.locator(".cm-content").innerText()).includes("media/cat-photo.png"), `${tag} an image's path is shown while it is the current match`);
  await page.fill(".find-input", "now");
  assert(!(await page.locator(".cm-content").innerText()).includes("https://example.com/page"), `${tag} the link collapses again when the match is elsewhere`);
  await page.fill(".find-input", "bold");
  assert((await page.locator(".cm-content").innerText()).includes("**bold**"), `${tag} a match in bold text shows its markers`);
  await page.keyboard.press("Escape");
  assert(!(await page.locator(".cm-content").innerText()).includes("**bold**"), `${tag} closing collapses them again`);

  // --- Leaving the editor closes the bar ---
  await page.keyboard.press("Control+F");
  await page.fill(".find-input", "end");
  await page.click("#btn-quki-list");
  await page.locator("#view-list").waitFor({ state: "visible" });
  assert(!(await barVisible(page)), `${tag} going to the list closes the bar`);
  assert(pageErrors.length === 0, `${tag} page errors: ${pageErrors.join("; ")}`);
  console.log(`${tag} PASS (${scheme}): plain text, hidden source revealed, leaving closes`);
  await context.close();
}

async function touchScenario(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await page.locator(".cm-content .cm-line").first().tap();
  await setText(page, longDoc());
  await page.tap("#btn-more");
  await page.tap(".quki-menu [data-entry=find]");
  await page.locator(".find-bar").waitFor({ state: "visible" });
  assert(await fieldHasFocus(page), `${tag} touch: the field is focused`);
  await page.keyboard.type("needle");
  assert((await count(page)) === "1 of 5", `${tag} touch: count`);
  await page.tap(".find-next");
  assert((await count(page)) === "2 of 5" && (await fieldHasFocus(page)), `${tag} touch: next keeps the field (and so the keyboard) up`);
  await page.tap(".find-prev");
  assert((await count(page)) === "1 of 5", `${tag} touch: previous`);
  for (const sel of [".find-case", ".find-prev", ".find-next", ".find-close"]) {
    const box = (await page.locator(sel).boundingBox())!;
    assert(box.width >= 32 && box.height >= 32 && box.x + box.width <= 390, `${tag} touch: ${sel} is a tappable size and on screen: ${JSON.stringify(box)}`);
  }
  await page.tap(".find-close");
  assert(!(await barVisible(page)) && (await editorHasFocus(page)), `${tag} touch: close returns to the editor, focused`);
  assert(pageErrors.length === 0, `${tag} touch page errors: ${pageErrors.join("; ")}`);
  console.log(`${tag} PASS: touch taps open, step and close`);
  await context.close();
}

async function lockedScenario(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await clickFirstLine(page);
  await page.keyboard.type("lock task needle and Needle");
  await page.waitForTimeout(2500);
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row").first().waitFor();
  await page.waitForTimeout(300);
  const row = list.locator(".list-row", { hasText: "lock task" });
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const startX = box.x + box.width - 10;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (250 * i) / 12, y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  await row.locator(".list-row-tray-btn[data-action=lock]").click();
  await page.waitForTimeout(500);
  await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(300);
  assert(await page.locator("#lock-indicator").isVisible(), `${tag} the QuKi is locked`);
  const before = await body(page);
  await openFind(page);
  await page.keyboard.type("needle");
  assert((await count(page)) === "1 of 2" && (await page.locator(MATCHES).count()) === 2, `${tag} a locked QuKi can be searched`);
  await page.keyboard.press("Enter");
  assert((await count(page)) === "2 of 2", `${tag} and stepped through`);
  await page.keyboard.press("Escape");
  assert((await body(page)) === before && (await page.locator(".cm-content").getAttribute("contenteditable")) === "false", `${tag} still read-only and unchanged`);
  assert(!(await editorHasFocus(page)), `${tag} a locked editor takes no focus when the bar closes`);
  console.log(`${tag} PASS: a locked QuKi can be searched, nothing changes`);
  await context.close();
}

const { server, url } = await serveDist();
const browser = await chromium.launch();
try {
  await mouseScenario(browser, url, process.env.FIND_SCHEME === "light" ? "light" : "dark");
  await touchScenario(browser, url);
  await lockedScenario(browser, url);
} finally {
  await browser.close();
  server.close();
}
