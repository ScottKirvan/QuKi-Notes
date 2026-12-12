import { chromium, type CDPSession, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";
import { WRAP, assertHangs, focusEditor, near, setDocAndSelection } from "./hangSupport.ts";
import { clickMenuEntry } from "./menu.ts";

const tag = "[e2e-pinchZoom]";
const KEY = "quki.settings.fontSize";

const LONG = Array.from({ length: 80 }, (_, i) => `line number ${i + 1} of the long document`).join("\n");
const DOC = `# Heading\n\n- ${WRAP}\n\n\`\`\`\ncode block\n\`\`\`\n\n${LONG}`;

type QuKiWindow = {
  qukiView: {
    posAtCoords(c: { x: number; y: number }): number | null;
    state: { doc: { toString(): string; lineAt(p: number): { number: number } }; selection: { main: unknown } };
  };
};

async function editorPx(page: Page): Promise<number> {
  return page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector(".cm-editor")!).fontSize));
}
async function stored(page: Page): Promise<string | null> {
  return page.evaluate((k) => localStorage.getItem(k), KEY);
}
async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as QuKiWindow).qukiView.state.doc.toString());
}
async function lineAtPoint(page: Page, x: number, y: number): Promise<number> {
  return page.evaluate(
    ({ x, y }) => {
      const view = (window as unknown as QuKiWindow).qukiView;
      return view.state.doc.lineAt(view.posAtCoords({ x, y })!).number;
    },
    { x, y },
  );
}
async function pageScale(page: Page): Promise<number> {
  return page.evaluate(() => window.visualViewport?.scale ?? 1);
}
async function toastText(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector(".toast")?.textContent ?? "");
}
async function blur(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

interface Fingers {
  cx: number;
  cy: number;
}

/** Two fingers land `from` apart (horizontally) around the centre, spread to `to`, then lift. */
async function pinch(cdp: CDPSession, page: Page, at: Fingers, from: number, to: number, probe?: () => Promise<void>): Promise<void> {
  const points = (d: number) => [
    { x: at.cx - d / 2, y: at.cy, id: 1 },
    { x: at.cx + d / 2, y: at.cy, id: 2 },
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(from) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(from + ((to - from) * i) / 10) });
    await page.waitForTimeout(20);
  }
  if (probe) await probe();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(250);
}

async function oneFinger(cdp: CDPSession, page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...from, id: 1 }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8, id: 1 }] });
    await page.waitForTimeout(20);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function openRow(page: Page, text: string): Promise<void> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row").first().waitFor();
  await page.waitForTimeout(300);
  await list.locator(".list-row", { hasText: text }).locator(".list-row-content").click({ position: { x: 150, y: 20 } });
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(300);
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(String(err)));
    const cdp = await context.newCDPSession(page);
    await page.goto(url);
    await page.waitForSelector(".cm-content");
    await setDocAndSelection(page, DOC, DOC.length);
    await page.waitForTimeout(300);
    await blur(page);
    assert((await editorPx(page)) === 16, "starts at Normal");

    const box0 = (await page.locator(".cm-scroller").boundingBox())!;
    const at: Fingers = { cx: box0.x + box0.width / 2, cy: box0.y + 200 };

    // Pinch out: live size under the fingers, then the nearest step is saved.
    let live = 0;
    await pinch(cdp, page, at, 100, 120, async () => {
      live = await editorPx(page);
    });
    assert(live > 18.5 && live < 20, `a 1.2x spread should show about 19.2px under the fingers, got ${live}`);
    assert((await editorPx(page)) === 19, `released at 19.2px must snap to Large (19px), got ${await editorPx(page)}`);
    assert((await stored(page)) === "large", `the step must be saved as the Text size setting, got ${await stored(page)}`);
    assert((await toastText(page)).includes("Text size: Large"), `toast must name the step, got "${await toastText(page)}"`);
    assert((await pageScale(page)) === 1, "the page must not be zoomed");
    console.log(`${tag} PASS: pinch out shows a live size, snaps to Large, saves it and toasts it; the page is not zoomed`);

    // Clamping.
    await pinch(cdp, page, at, 200, 30);
    assert((await editorPx(page)) === 12 && (await stored(page)) === "teeny", `a big pinch in clamps at Teeny, got ${await editorPx(page)}`);
    await pinch(cdp, page, at, 40, 300);
    assert((await editorPx(page)) === 26 && (await stored(page)) === "huge", `a big pinch out clamps at Huge, got ${await editorPx(page)}`);
    assert((await pageScale(page)) === 1, "the page must not be zoomed after the extremes");
    console.log(`${tag} PASS: pinching in and out clamps at Teeny and Huge`);

    // Layout at a pinched size.
    await pinch(cdp, page, at, 200, 123);
    assert((await editorPx(page)) === 16, `back at Normal, got ${await editorPx(page)}`);
    await pinch(cdp, page, at, 100, 140);
    assert((await editorPx(page)) === 22, `1.4x from 16px is 22.4 -> Extra large, got ${await editorPx(page)}`);
    await page.waitForTimeout(200);
    const heading = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector(".cm-quki-heading-1")!).fontSize));
    assert(near(heading, 22 * 1.6), `headings scale with the pinch, got ${heading}`);
    const clearance = await page.evaluate(() => Number.parseFloat(document.querySelector<HTMLElement>(".cm-scroller")!.style.getPropertyValue("--quki-caret-clearance")));
    assert(near(clearance, 2 * 22 * 1.4, 1), `caret clearance follows the new size, got ${clearance}`);
    await focusEditor(page);
    await setDocAndSelection(page, DOC, DOC.indexOf("- lorem") + 1);
    await assertHangs(page, "after a pinch to Extra large", "lorem", "auto");
    await blur(page);
    console.log(`${tag} PASS: headings, caret clearance and a wrapped list's hanging indent are right at the pinched size`);

    // The line under the fingers stays under them.
    await setDocAndSelection(page, DOC, 0);
    await page.evaluate(() => {
      document.querySelector(".cm-scroller")!.scrollTop = 1500;
    });
    await page.waitForTimeout(300);
    await blur(page);
    const before = await lineAtPoint(page, at.cx, at.cy);
    await pinch(cdp, page, at, 100, 125);
    const after = await lineAtPoint(page, at.cx, at.cy);
    assert(before > 30, `the document was scrolled (line ${before})`);
    assert(Math.abs(before - after) <= 1, `the line under the fingers must stay put (was line ${before}, now ${after})`);
    await pinch(cdp, page, at, 125, 90);
    const back = await lineAtPoint(page, at.cx, at.cy);
    assert(Math.abs(before - back) <= 1, `and when pinching back in (was line ${before}, now ${back})`);
    console.log(`${tag} PASS: the line under the fingers stays under them (line ${before} -> ${after} -> ${back})`);

    // A pinch that starts on text does not select, focus or edit.
    await blur(page);
    const docBefore = await body(page);
    const selBefore = await page.evaluate(() => JSON.stringify((window as unknown as QuKiWindow).qukiView.state.selection.main));
    await pinch(cdp, page, { cx: at.cx, cy: at.cy + 60 }, 80, 110);
    const focused = await page.evaluate(() => document.querySelector(".cm-editor")!.classList.contains("cm-focused"));
    const selAfter = await page.evaluate(() => JSON.stringify((window as unknown as QuKiWindow).qukiView.state.selection.main));
    assert(!focused, "a pinch must not focus the editor (the keyboard stays where it was)");
    assert(selBefore === selAfter && docBefore === (await body(page)), "a pinch on text moves no caret and changes no text");
    console.log(`${tag} PASS: a pinch starting on text does not focus, select or edit`);

    await page.touchscreen.tap(at.cx - 60, at.cy);
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => (window as unknown as { qukiView: { hasFocus: boolean } }).qukiView.hasFocus), "a tap after a pinch still starts editing");
    await blur(page);
    // One finger still scrolls, and a tap still starts editing.
    const top0 = await page.evaluate(() => document.querySelector(".cm-scroller")!.scrollTop);
    await oneFinger(cdp, page, { x: at.cx, y: at.cy + 200 }, { x: at.cx, y: at.cy + 40 });
    await page.waitForTimeout(300);
    const top1 = await page.evaluate(() => document.querySelector(".cm-scroller")!.scrollTop);
    assert(top1 > top0 + 40, `one-finger scrolling must still work (${top0} -> ${top1})`);
    console.log(`${tag} PASS: one-finger scroll still works and a tap after a pinch still starts editing`);
    await blur(page);

    // Settings: the preview follows the choice, and a pinch is reflected there.
    await clickMenuEntry(page, "settings");
    await page.waitForSelector("#view-settings .font-size-preview", { state: "visible" });
    const previewPx = (): Promise<number> => page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector(".font-size-preview")!).fontSize));
    assert((await page.inputValue("#view-settings .font-size-select")) === (await stored(page)) && (await previewPx()) === (await editorPx(page)), "Settings shows the size the pinch chose");
    for (const [value, px] of [["huge", 26], ["teeny", 12], ["large", 19]] as const) {
      await page.selectOption("#view-settings .font-size-select", value);
      assert((await previewPx()) === px, `the preview must render at ${px}px for ${value}, got ${await previewPx()}`);
      assert((await page.textContent(".font-size-readout"))!.includes(`${px}px`), "the readout names the size");
    }
    const headingPx = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector(".font-size-preview-heading")!).fontSize));
    assert(near(headingPx, 19 * 1.6), `the sample heading is 1.6em, got ${headingPx}`);
    await page.click("#view-settings .font-size-larger");
    assert((await previewPx()) === 22 && (await stored(page)) === "extra-large", "the larger-text button steps up and saves");
    await page.click("#view-settings .font-size-smaller");
    await page.click("#view-settings .font-size-smaller");
    assert((await previewPx()) === 16 && (await stored(page)) === "normal", "the smaller-text button steps down");
    for (const selector of [".font-size-select", ".font-size-smaller", ".font-size-larger"]) {
      const box = (await page.locator(`#view-settings ${selector}`).boundingBox())!;
      assert(box.height >= 44 && box.width >= 44, `${selector} must be a 44px target, got ${box.width}x${box.height}`);
    }
    await page.focus("#view-settings .font-size-larger");
    await page.keyboard.press("Enter");
    assert((await previewPx()) === 19, "the stepper works from the keyboard");
    assert((await page.getAttribute("#view-settings .font-size-smaller", "aria-label")) === "Smaller text", "labelled");
    console.log(`${tag} PASS: the Settings preview follows the select and the stepper, with 44px targets and labels`);
    await page.click("#view-settings .back-btn");
    await page.waitForTimeout(400);

    await pinch(cdp, page, at, 100, 150);
    await clickMenuEntry(page, "settings");
    assert((await page.inputValue("#view-settings .font-size-select")) === (await stored(page)), "Settings reflects a pinch made in the editor");
    await page.click("#view-settings .back-btn");
    await page.waitForTimeout(400);

    // Persists across a reload.
    const saved = await stored(page);
    const savedPx = await editorPx(page);
    await page.reload();
    await page.waitForSelector(".cm-content");
    assert((await stored(page)) === saved && (await editorPx(page)) === savedPx, "the pinched size persists across a reload");
    console.log(`${tag} PASS: a pinched size persists across a reload (${saved})`);

    // Ctrl+wheel and the keys.
    await page.mouse.move(at.cx, at.cy);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, 100);
    await page.keyboard.up("Control");
    await page.waitForTimeout(500);
    const wheelStep = await stored(page);
    assert(wheelStep !== saved, `Ctrl+wheel must change the size (still ${wheelStep})`);
    assert((await pageScale(page)) === 1, "Ctrl+wheel must not zoom the page");
    await page.keyboard.press("Control+0");
    assert((await stored(page)) === "normal" && (await editorPx(page)) === 16, "Ctrl+0 resets to Normal");
    await page.keyboard.press("Control+=");
    assert((await stored(page)) === "large", `Ctrl+= steps up, got ${await stored(page)}`);
    await page.keyboard.press("Control+-");
    await page.keyboard.press("Control+-");
    assert((await stored(page)) === "small", `Ctrl+- steps down, got ${await stored(page)}`);
    assert((await toastText(page)).includes("Text size: Small"), "the keys toast the step too");
    console.log(`${tag} PASS: Ctrl+wheel, Ctrl+=, Ctrl+- and Ctrl+0 change the size`);

    // Keys do nothing outside the editor; so does a pinch in the list.
    await page.click("#btn-quki-list");
    await page.waitForTimeout(300);
    await page.keyboard.press("Control+=");
    assert((await stored(page)) === "small", "the keys only work in the editor");
    console.log(`${tag} PASS: the keys leave the text size alone in the list`);
    await page.reload();
    await page.waitForSelector(".cm-content");

    // A second finger cancels a flip and never starts one.
    await clickFirstLine(page);
    await page.keyboard.type("alpha page");
    for (const name of ["bravo page", "charlie page"]) {
      await page.click("#btn-new-quki");
      await page.waitForTimeout(200);
      await clickFirstLine(page);
      await page.keyboard.type(name);
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(2500);
    await openRow(page, "charlie");
    await blur(page);
    const box = (await page.locator(".cm-scroller").boundingBox())!;
    const y = box.y + box.height - 120;
    const x0 = box.x + box.width - 60;
    const pageOffset = (): Promise<number> =>
      page.evaluate(() => {
        const t = getComputedStyle(document.querySelector(".cm-editor")!).transform;
        return t === "none" ? 0 : new DOMMatrix(t).m41;
      });
    const startBody = await body(page);
    await oneFinger(cdp, page, { x: x0, y }, { x: x0 - 240, y });
    await page.waitForTimeout(900);
    assert((await body(page)) !== startBody, "control: a one-finger swipe flips");
    await openRow(page, "charlie");
    await blur(page);
    assert((await body(page)) === startBody, "back on charlie");

    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y, id: 1 }] });
    for (let i = 1; i <= 5; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - i * 30, y, id: 1 }] });
      await page.waitForTimeout(20);
    }
    const sliding = await pageOffset();
    assert(sliding < -20, `the page follows the first finger (${sliding})`);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: x0 - 150, y, id: 1 },
        { x: x0 - 250, y, id: 2 },
      ],
    });
    await page.waitForTimeout(500);
    assert((await pageOffset()) === 0, `a second finger must put the page back (${await pageOffset()})`);
    for (let i = 1; i <= 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          { x: x0 - 150 - i * 20, y, id: 1 },
          { x: x0 - 250 - i * 20, y, id: 2 },
        ],
      });
      await page.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(900);
    assert((await body(page)) === startBody, `a second finger must cancel the flip, got "${await body(page)}"`);

    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: x0, y, id: 1 },
        { x: x0 - 100, y, id: 2 },
      ],
    });
    for (let i = 1; i <= 8; i++) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          { x: x0 - i * 30, y, id: 1 },
          { x: x0 - 100 - i * 30, y, id: 2 },
        ],
      });
      await page.waitForTimeout(20);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(900);
    assert((await body(page)) === startBody && (await pageOffset()) === 0, "two fingers never start a flip");
    console.log(`${tag} PASS: a second finger cancels a started flip, and two fingers never start one`);

    // The list is not a pinch target: the text size stays (the browser's own page zoom is left alone there).
    await page.click("#btn-quki-list");
    await page.waitForTimeout(300);
    const sizeInList = await stored(page);
    await pinch(cdp, page, { cx: 195, cy: 300 }, 100, 200);
    assert((await stored(page)) === sizeInList, "a pinch in the list does not change the text size");
    console.log(`${tag} PASS: a pinch in the list leaves the text size alone`);

    assert(errors.length === 0, `page errors: ${errors.join("; ")}`);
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
