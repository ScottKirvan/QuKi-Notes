import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";
import { clickMenuEntry } from "./menu.ts";

type QukiView = {
  state: { doc: { length: number } };
  dispatch(spec: unknown): void;
  scrollDOM: HTMLElement;
};
type WindowWithQukiView = typeof window & { qukiView: QukiView };

const TAG = "[e2e-statusStrip]";
const LONG = Array.from({ length: 80 }, (_, i) => `line number ${i + 1} with some text that runs right across`).join("\n");
const TITLED = `# Groceries for the week\n${LONG}`;
const SHOTS = process.env.STRIP_SHOTS;

interface Strip {
  visible: boolean;
  title: string | null;
  timer: string | null;
  count: string | null;
  order: string[];
  box: { left: number; right: number; top: number; bottom: number; height: number } | null;
}

async function strip(page: Page): Promise<Strip> {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".status-strip")!;
    const shown = (sel: string): HTMLElement | null => {
      const slot = el.querySelector<HTMLElement>(sel)!;
      return slot.hidden || slot.getBoundingClientRect().width === 0 ? null : slot;
    };
    const title = shown(".status-title");
    const timer = shown(".status-timer");
    const count = shown(".status-count");
    const slots = [title && "title", timer && "timer", count && "count"].filter((s): s is string => !!s);
    const rect = el.getBoundingClientRect();
    const visible = !el.hidden && rect.height > 0;
    return {
      visible,
      title: title?.textContent ?? null,
      timer: timer?.textContent ?? null,
      count: count?.textContent ?? null,
      order: slots,
      box: visible ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height } : null,
    };
  });
}

async function setDoc(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => {
    const view = (window as WindowWithQukiView).qukiView;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } });
    view.scrollDOM.scrollTop = 0;
  }, text);
  await page.waitForTimeout(250);
}

async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate((top) => {
    (window as WindowWithQukiView).qukiView.scrollDOM.scrollTop = top;
  }, top);
  await page.waitForTimeout(200);
}

async function setWordCount(page: Page, on: boolean): Promise<void> {
  await clickMenuEntry(page, "settings");
  const toggle = page.locator("#view-settings .word-count-toggle");
  await toggle.waitFor({ state: "visible" });
  if ((await toggle.isChecked()) !== on) await toggle.click();
  await page.click("#view-settings .back-btn");
  await page.waitForTimeout(400);
}

async function saveNow(page: Page): Promise<void> {
  await page.clock.runFor(2500);
  await page.waitForTimeout(400);
}

async function setSelfDestruct(page: Page, choice: string): Promise<void> {
  await saveNow(page);
  await clickMenuEntry(page, "properties");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  await dialog.locator(`.properties-self-destruct-choice[data-choice="${choice}"]`).click();
  await page.waitForTimeout(300);
  await dialog.locator(".properties-close").click();
}

async function blurEditor(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator(".formatting-toolbar").waitFor({ state: "hidden" });
  await page.waitForTimeout(200);
}

async function freshPage(browser: Browser, width: number, scheme: "dark" | "light" = "dark", wordCount = false): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width, height: 700 }, colorScheme: scheme });
  if (wordCount) await context.addInitScript(() => localStorage.setItem("quki.settings.showWordCount", "true"));
  const page = await context.newPage();
  await page.clock.install({ time: new Date() });
  await page.goto(serveUrl);
  await page.waitForSelector(".cm-content");
  await page.waitForTimeout(300);
  return { context, page };
}

let serveUrl = "";

async function slotsAlone(browser: Browser, scheme: "dark" | "light"): Promise<void> {
  const { context, page } = await freshPage(browser, 390, scheme);
  await clickFirstLine(page);
  await setDoc(page, TITLED);

  let s = await strip(page);
  assert(!s.visible, `a QuKi at the top with nothing set shows no strip: ${JSON.stringify(s)}`);
  console.log(`${TAG} PASS: nothing to show hides the strip`);

  await scrollTo(page, 400);
  s = await strip(page);
  assert(s.visible && s.title === "Groceries for the week" && s.order.join() === "title", `title alone once the top line is off screen: ${JSON.stringify(s)}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${scheme}-title-only.png` });
  await scrollTo(page, 0);
  s = await strip(page);
  assert(!s.visible, `the title goes when the top line comes back: ${JSON.stringify(s)}`);
  await scrollTo(page, 3);
  s = await strip(page);
  assert(!s.visible, "a top line only just clipped does not show the title");
  console.log(`${TAG} PASS: the title shows only while the top line is scrolled off, and goes when it returns`);

  await scrollTo(page, 400);
  await page.evaluate(() => {
    const view = (window as WindowWithQukiView).qukiView;
    view.dispatch({ changes: { from: 0, to: 24, insert: "## Renamed top line" } });
  });
  await page.waitForTimeout(250);
  s = await strip(page);
  assert(s.title === "Renamed top line", `the title follows edits: ${JSON.stringify(s)}`);
  await setDoc(page, "");
  s = await strip(page);
  assert(!s.visible, "an empty QuKi has no title and no strip");
  console.log(`${TAG} PASS: the title follows edits; an empty QuKi has none`);

  await setDoc(page, TITLED);
  await setSelfDestruct(page, "1h");
  s = await strip(page);
  assert(s.visible && s.order.join() === "timer" && /^(59m \d\ds|1h 0m)$/.test(s.timer ?? ""), `bomb alone: ${JSON.stringify(s)}`);
  const timerSlot = page.locator(".status-timer");
  assert((await timerSlot.getAttribute("role")) === "timer", "role=timer");
  assert(/^Self-destructs in /.test((await timerSlot.getAttribute("aria-label")) ?? ""), "the accessible name keeps the full sentence");
  assert((await timerSlot.locator("svg").count()) === 1, "the bomb icon is there");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${scheme}-bomb-only.png` });
  const before = s.timer;
  await page.clock.runFor(3000);
  s = await strip(page);
  assert(s.timer !== before, `the time ticks: ${before} -> ${s.timer}`);
  console.log(`${TAG} PASS: the bomb slot alone, with the full sentence as its name, ticking`);

  await context.close();
}

async function allThree(browser: Browser, scheme: "dark" | "light"): Promise<void> {
  const { context, page } = await freshPage(browser, 390, scheme, true);
  await clickFirstLine(page);
  await setDoc(page, TITLED);
  await setSelfDestruct(page, "1h");
  await page.evaluate(() => (window as unknown as { qukiView: { focus(): void } }).qukiView.focus());
  await scrollTo(page, 400);
  await page.locator(".formatting-toolbar").waitFor({ state: "visible" });
  let s = await strip(page);
  assert(s.order.join() === "title,timer,count", `all three, in order: ${JSON.stringify(s)}`);
  assert(/^[0-9,]+ words · [0-9,]+ characters$/.test(s.count ?? ""), `the count text: ${s.count}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${scheme}-all-three.png` });
  const geometry = await page.evaluate(() => {
    const rects = (sel: string): DOMRect => document.querySelector(sel)!.getBoundingClientRect();
    const title = rects(".status-title");
    const timer = rects(".status-timer");
    const count = rects(".status-count");
    const toolbar = document.querySelector(".formatting-toolbar")!.getBoundingClientRect();
    return { title: title.toJSON(), timer: timer.toJSON(), count: count.toJSON(), toolbarTop: toolbar.top, pointer: getComputedStyle(document.querySelector(".status-strip")!).pointerEvents };
  });
  assert(geometry.title.right <= geometry.timer.left && geometry.timer.right <= geometry.count.left, "title, then bomb, then count, left to right");
  assert(geometry.pointer === "none", "the strip does not take taps");
  assert(Math.abs(s.box!.bottom - (geometry.toolbarTop - 4)) <= 1, `the strip sits just above the toolbar: ${s.box!.bottom} vs ${geometry.toolbarTop}`);
  console.log(`${TAG} PASS (${scheme}): title, bomb and count together in that order, above the toolbar`);

  await setWordCount(page, false);
  await scrollTo(page, 400);
  s = await strip(page);
  assert(s.order.join() === "title,timer", `count setting off keeps the other slots: ${JSON.stringify(s)}`);
  await scrollTo(page, 0);
  s = await strip(page);
  assert(s.order.join() === "timer", `count off, top visible: only the bomb: ${JSON.stringify(s)}`);
  await setSelfDestruct(page, "never");
  s = await strip(page);
  assert(!s.visible, `nothing to show hides the strip: ${JSON.stringify(s)}`);
  await setWordCount(page, true);
  s = await strip(page);
  assert(s.order.join() === "count", `the count alone: ${JSON.stringify(s)}`);
  console.log(`${TAG} PASS (${scheme}): the count setting controls only the count slot`);
  await context.close();
}

async function placementAndClearance(browser: Browser): Promise<void> {
  const { context, page } = await freshPage(browser, 390, "dark", true);
  await clickFirstLine(page);
  await setDoc(page, TITLED);
  await setSelfDestruct(page, "1h");
  await page.evaluate(() => {
    const view = (window as WindowWithQukiView).qukiView as QukiView & { focus(): void };
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  });
  await page.keyboard.type(" more");
  await page.waitForTimeout(300);
  const clear = await page.evaluate(() => {
    const view = (window as unknown as { qukiView: { coordsAtPos(p: number): { bottom: number } | null; state: { selection: { main: { head: number } } } } }).qukiView;
    const caret = view.coordsAtPos(view.state.selection.main.head);
    return { caretBottom: caret?.bottom ?? null, stripTop: document.querySelector(".status-strip")!.getBoundingClientRect().top };
  });
  assert(clear.caretBottom !== null && clear.caretBottom <= clear.stripTop, `the caret stays above the strip: ${JSON.stringify(clear)}`);
  console.log(`${TAG} PASS: typing at the end of a long QuKi keeps the caret above the strip`);

  await blurEditor(page);
  const s = await strip(page);
  const host = await page.locator("#editor-host").boundingBox();
  assert(s.visible && host !== null && Math.abs(s.box!.bottom - (host.y + host.height - 4)) <= 1, `reading mode: the strip drops to the bottom edge: ${JSON.stringify(s.box)} vs ${JSON.stringify(host)}`);
  console.log(`${TAG} PASS: in reading mode the strip is at the editor's bottom edge`);
  await context.close();
}

async function narrowLongTitle(browser: Browser): Promise<void> {
  const { context, page } = await freshPage(browser, 360, "dark", true);
  await clickFirstLine(page);
  await setDoc(page, `# ${"A very long title that goes on and on ".repeat(5)}\n${LONG}`);
  await setSelfDestruct(page, "1d");
  await scrollTo(page, 400);
  const s = await strip(page);
  assert(s.order.join() === "title,timer,count", `all three at 360px: ${JSON.stringify(s)}`);
  const m = await page.evaluate(() => {
    const strip = document.querySelector(".status-strip")!.getBoundingClientRect();
    const title = document.querySelector<HTMLElement>(".status-title")!;
    const count = document.querySelector(".status-count")!.getBoundingClientRect();
    return {
      strip: strip.toJSON(),
      titleHeight: title.getBoundingClientRect().height,
      overflowing: title.scrollWidth > title.clientWidth,
      textOverflow: getComputedStyle(title).textOverflow,
      countRight: count.right,
      width: window.innerWidth,
      pageScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  assert(m.strip.height <= 20, `the strip stays one line: height ${m.strip.height}`);
  assert(m.titleHeight <= 20, `the title does not wrap: ${m.titleHeight}`);
  assert(m.overflowing && m.textOverflow === "ellipsis", "a long title is cut with an ellipsis");
  assert(m.countRight <= m.width && !m.pageScroll, "nothing overflows the screen");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/narrow-long-title.png` });
  console.log(`${TAG} PASS: a long title at 360px is ellipsised on one line, nothing overflows`);
  await context.close();
}

async function withFindLockedPlain(browser: Browser): Promise<void> {
  const { context, page } = await freshPage(browser, 390, "dark", true);
  await clickFirstLine(page);
  await setDoc(page, TITLED);
  await scrollTo(page, 400);

  await clickMenuEntry(page, "find");
  await page.locator(".find-bar").waitFor({ state: "visible" });
  let s = await strip(page);
  assert(s.order.join() === "title,count", `the strip works with the find bar open: ${JSON.stringify(s)}`);
  await page.keyboard.press("Escape");

  await page.click("#btn-mode-toggle");
  await page.waitForTimeout(250);
  await scrollTo(page, 500);
  s = await strip(page);
  assert(s.title === "Groceries for the week", `plain-text mode: title is the list's preview text: ${JSON.stringify(s)}`);
  await page.click("#btn-mode-toggle");

  await saveNow(page);
  await clickMenuEntry(page, "properties");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  await dialog.locator(".properties-lock-toggle").click();
  await page.waitForTimeout(300);
  await dialog.locator(".properties-close").click();
  await scrollTo(page, 400);
  s = await strip(page);
  assert(s.order.join() === "title,count", `a locked QuKi still shows the strip: ${JSON.stringify(s)}`);
  console.log(`${TAG} PASS: the strip works with find open, in plain-text mode and on a locked QuKi`);
  await context.close();
}

async function withCodex(browser: Browser): Promise<void> {
  const { context, page } = await freshPage(browser, 390, "dark", true);
  await clickFirstLine(page);
  await setDoc(page, TITLED);
  await page.click("#btn-quki-list");
  await page.locator("#view-list .settings-btn").click();
  await page.locator("#view-settings:not([hidden])").waitFor();
  await page.locator("#view-settings .codex-mode-toggle").check();
  await page.locator("#view-settings .back-btn").click();
  await page.waitForTimeout(400);
  if (await page.locator("#view-list:not([hidden])").count()) await page.click("#view-list .back-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
  await scrollTo(page, 400);
  const s = await strip(page);
  assert(s.order.join() === "title,count", `the strip works with Codex mode on: ${JSON.stringify(s)}`);
  console.log(`${TAG} PASS: the strip works with Codex mode on`);
  await context.close();
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  serveUrl = url;
  const browser = await chromium.launch();
  try {
    await slotsAlone(browser, "dark");
    await slotsAlone(browser, "light");
    await allThree(browser, "dark");
    await allThree(browser, "light");
    await placementAndClearance(browser);
    await narrowLongTitle(browser);
    await withFindLockedPlain(browser);
    await withCodex(browser);
    console.log(`${TAG} ALL SCENARIOS PASSED`);
  } finally {
    await browser.close();
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(`${TAG} FAILED:`, err);
    process.exit(1);
  });
