import { chromium, type CDPSession, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-flip-stored-caret]";

interface View {
  state: { doc: { length: number; line(n: number): { from: number; to: number } }; selection: { main: { head: number } } };
  scrollDOM: HTMLElement;
  dispatch(spec: unknown): void;
}

const head = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { qukiView: View }).qukiView.state.selection.main.head);

const longText = (label: string, lines: number): string =>
  Array.from({ length: lines }, (_, i) => `${label} line ${i + 1} with some words`).join("\n");

async function makeQuKi(page: Page, text: string): Promise<void> {
  await page.click("#btn-new-quki");
  await page.waitForTimeout(200);
  await clickFirstLine(page);
  await page.evaluate((t) => (window as unknown as { qukiView: View }).qukiView.dispatch({ changes: { from: 0, insert: t } }), text);
  await page.waitForTimeout(2500);
}

async function swipeRight(page: Page, cdp: CDPSession): Promise<void> {
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  const x = box.x + 60;
  const y = box.y + box.height / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (200 * i) / 8, y }] });
    await page.waitForTimeout(20);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(900);
}

async function openFromList(page: Page, text: string): Promise<void> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row").first().waitFor();
  await page.waitForTimeout(300);
  await list.locator(".list-row", { hasText: text }).locator(".list-row-content").click({ position: { x: 150, y: 20 } });
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(400);
}

const { server, url } = await serveDist();
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await page.goto(url);
  await page.waitForSelector(".cm-content");

  await makeQuKi(page, longText("alpha", 90));
  await page.click("#dog-ear-corner");
  await page.waitForTimeout(300);
  const stored = await page.evaluate(() => {
    const v = (window as unknown as { qukiView: View }).qukiView;
    const at = v.state.doc.line(40).from + 7;
    v.dispatch({ selection: { anchor: at } });
    return at;
  });
  await page.waitForTimeout(1600);
  await makeQuKi(page, longText("bravo", 60));
  await page.click("#dog-ear-corner");
  await page.waitForTimeout(500);

  // A fresh session: nothing is remembered in memory, only the stored caret mark is left.
  await page.reload();
  await page.waitForSelector(".cm-content");
  await page.waitForTimeout(500);
  await openFromList(page, "bravo line 1");
  await swipeRight(page, cdp);
  assert((await page.evaluate(() => (window as unknown as { qukiView: View }).qukiView.state.doc.line(1).from === 0)) === true, "editor loaded");
  const at = await head(page);
  assert(
    (await page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString())).startsWith("alpha line 1 "),
    "the swipe reached alpha",
  );
  assert(at === stored, `a page not visited this session opens at its stored caret (${stored}), got ${at}`);
  console.log(`${tag} PASS: flipping to a page not visited this session opens at its stored caret`);
} finally {
  await browser.close();
  server.close();
}
