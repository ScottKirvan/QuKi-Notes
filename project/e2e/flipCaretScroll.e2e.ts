import { chromium, type Browser, type CDPSession, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-flip-caret-scroll]";

type Driver = "touch" | "mouse";

interface View {
  state: { doc: { length: number; toString(): string }; selection: { main: { anchor: number; head: number } } };
  scrollDOM: HTMLElement;
  coordsAtPos(pos: number): { top: number; bottom: number } | null;
  dispatch(spec: unknown): void;
}

async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: View }).qukiView.state.doc.toString());
}

async function state(page: Page): Promise<{ head: number; anchor: number; scrollTop: number; caretVisible: boolean; length: number }> {
  return page.evaluate(() => {
    const view = (window as unknown as { qukiView: View }).qukiView;
    const { anchor, head } = view.state.selection.main;
    const rect = view.scrollDOM.getBoundingClientRect();
    const coords = view.coordsAtPos(head);
    return {
      head,
      anchor,
      scrollTop: view.scrollDOM.scrollTop,
      caretVisible: coords !== null && coords.top >= rect.top - 1 && coords.bottom <= rect.bottom + 1,
      length: view.state.doc.length,
    };
  });
}

/** Puts the caret on the given line (0-based) and scrolls so that line sits `linesBelowTop` lines under the top. */
async function placeCaret(page: Page, line: number, linesBelowTop: number): Promise<number> {
  return page.evaluate(
    ({ line, linesBelowTop }) => {
      const view = (window as unknown as { qukiView: View & { state: { doc: { line(n: number): { from: number } } } } }).qukiView;
      const pos = view.state.doc.line(line + 1).from + 3;
      view.dispatch({ selection: { anchor: pos } });
      const top = view.coordsAtPos(pos)!.top - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop;
      view.scrollDOM.scrollTop = Math.max(0, top - linesBelowTop * 22);
      return pos;
    },
    { line, linesBelowTop },
  );
}

function longText(label: string, lines: number): string {
  return Array.from({ length: lines }, (_, i) => `${label} line ${i + 1} with some words`).join("\n");
}

async function makeQuKi(page: Page, text: string): Promise<void> {
  await page.click("#btn-new-quki");
  await page.waitForTimeout(200);
  await clickFirstLine(page);
  await page.evaluate((text) => (window as unknown as { qukiView: View }).qukiView.dispatch({ changes: { from: 0, insert: text } }), text);
  await page.waitForTimeout(400);
}

async function setup(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await makeQuKi(page, longText("alpha", 150));
  await page.waitForTimeout(1500);
  await makeQuKi(page, longText("bravo", 70));
  await page.waitForTimeout(2200);
  assert((await body(page)).startsWith("bravo line 1 "), "starts on bravo (newest first)");
}

async function swipe(page: Page, cdp: CDPSession, driver: Driver, direction: "left" | "right"): Promise<void> {
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  const x = box.x + (direction === "left" ? box.width - 60 : 60);
  const y = box.y + box.height / 2;
  const sign = direction === "left" ? -1 : 1;
  if (driver === "touch") {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (sign * 200 * i) / 8, y }] });
      await page.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + (sign * 200 * i) / 8, y);
    await page.mouse.up();
  }
  await page.waitForTimeout(700);
}

let lastAlpha: { caret: number; scroll: number } | null = null;

async function scenario(page: Page, cdp: CDPSession, driver: Driver, mode: string): Promise<void> {
  const label = `${driver}/${mode}`;
  // bravo (open): caret deep in the text, scrolled so it is near the top of the screen
  const bravoCaret = await placeCaret(page, 45, 3);
  const bravoScroll = (await state(page)).scrollTop;
  assert(bravoScroll > 500, `${label}: bravo must be scrolled (got ${bravoScroll})`);

  await swipe(page, cdp, driver, "left");
  assert((await body(page)).startsWith("alpha line 1 "), `${label}: swipe left reaches alpha`);
  let s = await state(page);
  const expectAlpha = lastAlpha ?? { caret: 0, scroll: 0 };
  assert(s.anchor === expectAlpha.caret && s.head === expectAlpha.caret, `${label}: alpha opens with its own caret ${expectAlpha.caret} (start if never visited), got ${s.head}`);
  assert(Math.abs(s.scrollTop - expectAlpha.scroll) <= 30, `${label}: alpha opens at its own scroll ${expectAlpha.scroll}, not bravo's ${bravoScroll}, got ${s.scrollTop}`);
  assert(s.caretVisible, `${label}: alpha's caret is visible`);

  const alphaCaret = await placeCaret(page, 120, 8);
  const alphaScroll = (await state(page)).scrollTop;
  lastAlpha = { caret: alphaCaret, scroll: alphaScroll };
  assert(alphaScroll > bravoScroll, `${label}: alpha scrolled further than bravo`);

  await swipe(page, cdp, driver, "right");
  assert((await body(page)).startsWith("bravo line 1 "), `${label}: swipe right returns to bravo`);
  s = await state(page);
  assert(s.head === bravoCaret && s.anchor === bravoCaret, `${label}: bravo's own caret ${bravoCaret}, got ${s.head}`);
  assert(Math.abs(s.scrollTop - bravoScroll) <= 30, `${label}: bravo's own scroll ${bravoScroll}, got ${s.scrollTop}`);
  assert(s.caretVisible, `${label}: bravo's caret is visible`);

  await swipe(page, cdp, driver, "left");
  s = await state(page);
  assert(s.head === alphaCaret, `${label}: alpha's own caret ${alphaCaret}, got ${s.head}`);
  assert(Math.abs(s.scrollTop - alphaScroll) <= 30, `${label}: alpha's own scroll ${alphaScroll}, got ${s.scrollTop}`);
  assert(s.caretVisible, `${label}: alpha's caret is visible after the second visit`);

  // go back to bravo and leave it as it was, for the next scenario
  await swipe(page, cdp, driver, "right");
  console.log(`${tag} PASS: ${label}: each page keeps its own caret and scroll`);
}

async function run(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await setup(page, url);
  await scenario(page, cdp, "touch", "edit");
  await scenario(page, cdp, "mouse", "edit");
  await page.click("#btn-mode-toggle");
  await page.waitForTimeout(200);
  const pressed = await page.getAttribute("#btn-mode-toggle", "aria-pressed");
  await scenario(page, cdp, "touch", `toggled(aria-pressed=${pressed})`);
  await scenario(page, cdp, "mouse", `toggled(aria-pressed=${pressed})`);

  // a flip made while the debounced writes are pending, and quick back-and-forth, never carries an offset across
  await placeCaret(page, 10, 2);
  const quick = await state(page);
  await swipe(page, cdp, "touch", "left");
  await swipe(page, cdp, "touch", "right");
  const after = await state(page);
  assert(after.head === quick.head && Math.abs(after.scrollTop - quick.scrollTop) <= 30, `quick flips keep bravo's caret ${quick.head}/${quick.scrollTop}, got ${after.head}/${after.scrollTop}`);
  console.log(`${tag} PASS: quick flips A -> B -> A keep both pages' state`);
  await context.close();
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

async function dogEarOpen(page: Page): Promise<void> {
  await page.click("#dog-ear-corner");
  await page.waitForTimeout(300);
}

/** Scott's consolidation: three dog-eared QuKis, lines cut from one, pasted into another, edited, flipped around. */
async function consolidation(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  for (const [label, lines] of [["testing", 80], ["brainstorm", 60], ["rewrite", 30]] as const) {
    await makeQuKi(page, longText(label, lines));
    await page.waitForTimeout(2500);
    await dogEarOpen(page);
  }
  assert((await body(page)).startsWith("rewrite line 1 "), "starts on rewrite");
  const view = (fn: string) => page.evaluate(fn);
  void view;

  await swipe(page, cdp, "touch", "right");
  await swipe(page, cdp, "touch", "right");
  assert((await body(page)).startsWith("testing line 1 "), "reached testing");

  // select lines 20-23 on testing, cut them, tap to collapse
  await page.evaluate(() => {
    const v = (window as unknown as { qukiView: View & { state: { doc: { line(n: number): { from: number; to: number } } }; focus(): void } }).qukiView;
    v.dispatch({ selection: { anchor: v.state.doc.line(20).from, head: v.state.doc.line(23).to + 1 } });
    v.focus();
  });
  const cutText = await page.evaluate(() => {
    const v = (window as unknown as { qukiView: View & { state: { sliceDoc(a: number, b: number): string } } }).qukiView;
    const { anchor, head } = v.state.selection.main;
    return v.state.sliceDoc(anchor, head);
  });
  await page.keyboard.press("Control+X");
  await page.waitForTimeout(200);
  const testingCaret = await placeCaret(page, 40, 4);
  const testingScroll = (await state(page)).scrollTop;
  const testingBody = await body(page);
  assert(!testingBody.includes("testing line 21 "), "the cut removed the lines from testing");

  await swipe(page, cdp, "touch", "left");
  assert((await body(page)).startsWith("brainstorm line 1 "), "flipped to brainstorm");
  let s = await state(page);
  assert(s.head === 0 && s.scrollTop === 0, `brainstorm, not yet visited, opens at its start, got ${s.head}/${s.scrollTop}`);
  const brainCaret = await placeCaret(page, 25, 3);
  await page.evaluate(() => (window as unknown as { qukiView: { focus(): void } }).qukiView.focus());
  await page.keyboard.press("Control+V");
  await page.waitForTimeout(200);
  // delete two lines above the caret, so every later line moves
  await page.evaluate(() => {
    const v = (window as unknown as { qukiView: View & { state: { doc: { line(n: number): { from: number; to: number } } } } }).qukiView;
    v.dispatch({ changes: { from: v.state.doc.line(2).from, to: v.state.doc.line(4).from } });
  });
  const brainAfter = await state(page);
  const brainBody = await body(page);
  assert(brainBody.includes(cutText), "the pasted lines are in brainstorm");
  assert(brainAfter.head > brainCaret, `the caret moved on with the paste, got ${brainAfter.head} from ${brainCaret}`);

  await swipe(page, cdp, "touch", "left");
  assert((await body(page)).startsWith("rewrite line 1 "), "flipped to rewrite, saving brainstorm first");
  s = await state(page);
  assert(s.head === 0 && s.scrollTop === 0, `rewrite opens at its own start, got ${s.head}/${s.scrollTop}`);

  await swipe(page, cdp, "touch", "right");
  assert((await body(page)) === brainBody, "brainstorm was saved with the paste and the deletion, against brainstorm");
  s = await state(page);
  assert(s.head === brainAfter.head && Math.abs(s.scrollTop - brainAfter.scrollTop) <= 30 && s.caretVisible, `brainstorm keeps where Scott was working: ${JSON.stringify(brainAfter)} vs ${JSON.stringify(s)}`);

  await swipe(page, cdp, "touch", "right");
  assert((await body(page)) === testingBody, "testing was saved with the cut, against testing");
  s = await state(page);
  assert(s.head === testingCaret && Math.abs(s.scrollTop - testingScroll) <= 30 && s.caretVisible, `testing keeps its caret and scroll: ${testingCaret}/${testingScroll} vs ${s.head}/${s.scrollTop}`);
  await swipe(page, cdp, "touch", "left");
  await swipe(page, cdp, "touch", "left");
  assert((await body(page)).startsWith("rewrite line 1 ") && (await body(page)) === longText("rewrite", 30), "rewrite was never touched");
  console.log(`${tag} PASS: copy/cut, paste and delete across three dog-eared QuKis keeps each page's caret, scroll and text`);

  // brainstorm edited from the list while its page is away: the remembered caret follows the edit
  await swipe(page, cdp, "touch", "right");
  const beforeEdit = (await state(page)).head;
  await openFromList(page, "brainstorm");
  await page.evaluate(() => (window as unknown as { qukiView: View }).qukiView.dispatch({ changes: { from: 0, insert: "NEW\nNEW\n" } }));
  await page.waitForTimeout(2500);
  await openFromList(page, "testing");
  await swipe(page, cdp, "touch", "left");
  assert((await body(page)).startsWith("NEW\nNEW\nbrainstorm"), "brainstorm reopened with the edit");
  s = await state(page);
  assert(s.head === beforeEdit + 8, `the remembered caret moves with the 8 characters added above it: ${beforeEdit + 8}, got ${s.head}`);
  assert(s.caretVisible, "and it is on screen");
  console.log(`${tag} PASS: a QuKi edited on another path does not leave a stale offset`);
  await context.close();
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    await run(browser, url);
    await consolidation(browser, url);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
