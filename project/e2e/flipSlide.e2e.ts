import { chromium, type CDPSession, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-flip-slide]";

async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
}

/** The page's and the incoming preview's translateX in px (null when there is none). */
async function offsets(page: Page): Promise<{ page: number; preview: number | null; previewText: string | null }> {
  return page.evaluate(() => {
    const x = (el: Element | null): number | null => {
      if (!el) return null;
      const t = getComputedStyle(el).transform;
      return t === "none" ? 0 : new DOMMatrix(t).m41;
    };
    const preview = document.querySelector(".flip-preview");
    return { page: x(document.querySelector(".cm-editor")) ?? 0, preview: x(preview), previewText: preview ? preview.textContent : null };
  });
}

async function typeNew(page: Page, text: string): Promise<void> {
  await page.click("#btn-new-quki");
  await page.waitForTimeout(200);
  await clickFirstLine(page);
  await page.keyboard.type(text);
  await page.waitForTimeout(300);
}

async function setup(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await clickFirstLine(page);
  await page.keyboard.type("alpha page");
  await typeNew(page, "bravo page");
  await typeNew(page, "charlie page");
  await page.waitForTimeout(2500);
}

async function startPoint(page: Page, direction: "left" | "right"): Promise<{ x: number; y: number }> {
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  return { x: box.x + (direction === "left" ? box.width - 60 : 60), y: box.y + box.height - 90 };
}

async function touchDrag(cdp: CDPSession, page: Page, direction: "left" | "right", distance: number): Promise<{ x: number; y: number }> {
  const from = await startPoint(page, direction);
  const sign = direction === "left" ? -1 : 1;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (sign * distance * i) / steps, y: from.y }] });
    await page.waitForTimeout(25);
  }
  return from;
}

async function touchRelease(cdp: CDPSession): Promise<void> {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.SLIDE_SHOTS;
  const scheme = process.env.SLIDE_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme, hasTouch: true });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await setup(page, url);
    assert((await body(page)) === "charlie page", "starts on charlie");

    // --- The page follows the finger, the next page comes in beside it ---
    const from = await touchDrag(cdp, page, "left", 150);
    await page.waitForTimeout(100);
    let o = await offsets(page);
    assert(Math.abs(o.page - -150) < 3, `the page must follow the finger (-150), got ${o.page}`);
    assert(o.preview !== null && Math.abs(o.preview - (390 - 150)) < 3, `the incoming page must sit a screen width beyond the page, got ${o.preview}`);
    assert(o.previewText === "bravo page", `the incoming page must show the next QuKi's text, got "${o.previewText}"`);
    assert((await body(page)) === "charlie page", "the editor must not swap before release");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-mid-drag.png` });
    // the finger travels back to a short distance, then lets go: snaps back
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x - 40, y: from.y }] });
    await page.waitForTimeout(400);
    await touchRelease(cdp);
    await page.waitForTimeout(500);
    o = await offsets(page);
    assert((await body(page)) === "charlie page", "a short release must not flip");
    assert(o.page === 0 && o.preview === null, `a short release must snap back and remove the preview, got ${JSON.stringify(o)}`);
    console.log(`${tag} PASS: the page follows the finger, a short release snaps back without flipping`);

    // --- A committed release slides on, with the new text visible while the editor swaps ---
    await touchDrag(cdp, page, "left", 200);
    await page.evaluate(() => {
      const w = window as unknown as { __seen: string[] };
      w.__seen = [];
      const sample = () => {
        const p = document.querySelector(".flip-preview");
        if (p) w.__seen.push(`${p.textContent}|${getComputedStyle(document.querySelector(".cm-editor")!).transform}`);
        requestAnimationFrame(sample);
      };
      sample();
    });
    await touchRelease(cdp);
    await page.waitForTimeout(800);
    const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    assert(seen.length > 3 && seen.every((s) => s.startsWith("bravo page|")), "the incoming text must be visible throughout the slide");
    assert((await body(page)) === "bravo page", `a committed release must flip, got "${await body(page)}"`);
    o = await offsets(page);
    assert(o.page === 0 && o.preview === null, `after the flip the page is back in place with no preview, got ${JSON.stringify(o)}`);
    console.log(`${tag} PASS: a committed release slides to the new page, its text visible during the slide`);

    // --- A fast short flick commits too ---
    const flick = await startPoint(page, "left");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: flick.x, y: flick.y }] });
    for (let i = 1; i <= 4; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: flick.x - i * 12, y: flick.y }] });
    }
    await touchRelease(cdp);
    await page.waitForTimeout(700);
    assert((await body(page)) === "alpha page", `a short fast flick must flip, got "${await body(page)}"`);
    console.log(`${tag} PASS: a fast flick commits`);

    // --- The end of the set rubber-bands and snaps back ---
    await touchDrag(cdp, page, "left", 250);
    await page.waitForTimeout(100);
    o = await offsets(page);
    assert(o.page < -5 && o.page > -61, `at the end the page must resist (0 to -60), got ${o.page}`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-end-rubber-band.png` });
    await touchRelease(cdp);
    await page.waitForTimeout(500);
    o = await offsets(page);
    assert((await body(page)) === "alpha page" && o.page === 0 && o.preview === null, `at the end a release snaps back, got ${JSON.stringify(o)}`);
    console.log(`${tag} PASS: the end of the set rubber-bands and snaps back`);

    // --- A mouse drag follows the pointer too ---
    const m = await startPoint(page, "right");
    await page.mouse.move(m.x, m.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(m.x + i * 20, m.y);
    await page.waitForTimeout(150);
    o = await offsets(page);
    assert(Math.abs(o.page - 120) < 3 && o.previewText === "bravo page", `a mouse drag must slide the page and show the previous QuKi, got ${JSON.stringify(o)}`);
    await page.mouse.up();
    await page.waitForTimeout(700);
    assert((await body(page)) === "bravo page", "a mouse drag released past the distance flips");
    console.log(`${tag} PASS: a mouse drag slides the page too`);

    // --- Vertical scrolling does not slide ---
    const v = await startPoint(page, "left");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: v.x, y: v.y }] });
    for (let i = 1; i <= 6; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: v.x - 3, y: v.y - i * 20 }] });
      await page.waitForTimeout(15);
    }
    o = await offsets(page);
    assert(o.page === 0 && o.preview === null, `a vertical drag must not slide the page, got ${JSON.stringify(o)}`);
    await touchRelease(cdp);
    await page.waitForTimeout(300);
    console.log(`${tag} PASS: a vertical drag never slides`);
    await context.close();

    // --- Reduced motion: no slide, instant swap ---
    const calm = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme, hasTouch: true, reducedMotion: "reduce" });
    const calmPage = await calm.newPage();
    const calmCdp = await calm.newCDPSession(calmPage);
    await setup(calmPage, url);
    await touchDrag(calmCdp, calmPage, "left", 150);
    o = await offsets(calmPage);
    assert(o.page === 0 && o.preview === null, `with reduced motion the page must not move, got ${JSON.stringify(o)}`);
    await touchRelease(calmCdp);
    await calmPage.waitForTimeout(150);
    assert((await body(calmPage)) === "bravo page", "with reduced motion the swap happens at once");
    console.log(`${tag} PASS: reduced motion swaps instantly with no slide`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
