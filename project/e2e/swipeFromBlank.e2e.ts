import { chromium, type CDPSession, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-swipe-from-blank]";

async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
}

async function typeNew(page: Page, text: string): Promise<void> {
  await page.click("#btn-new-quki");
  await page.waitForTimeout(200);
  await clickFirstLine(page);
  await page.keyboard.type(text);
  await page.waitForTimeout(300);
}

async function blankWithWelcome(page: Page): Promise<void> {
  await page.click("#btn-new-quki");
  await page.waitForSelector(".welcome", { state: "visible" });
  await page.waitForSelector(".welcome-recent-row");
  await page.waitForTimeout(300);
  assert((await body(page)) === "", "the editor must be blank");
}

type Where = "recent-row" | "blank-area";

/** Where a swipe starts: on the welcome's own recent row, or in the empty space below the welcome. */
async function startY(page: Page, where: Where): Promise<number> {
  if (where === "recent-row") {
    const row = (await page.locator(".welcome-recent-row").first().boundingBox())!;
    return row.y + row.height / 2;
  }
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  return box.y + box.height - 90;
}

async function bounds(page: Page): Promise<{ left: number; right: number }> {
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  return { left: box.x + 60, right: box.x + box.width - 60 };
}

async function touchSwipe(cdp: CDPSession, page: Page, direction: "left" | "right", where: Where, probe?: () => Promise<void>): Promise<void> {
  const y = await startY(page, where);
  const { left, right } = await bounds(page);
  const from = direction === "left" ? right : left;
  const to = direction === "left" ? left : right;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + ((to - from) * i) / 8, y }] });
    await page.waitForTimeout(20);
  }
  if (probe) await probe();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(800);
}

async function mouseSwipe(page: Page, direction: "left" | "right", where: Where): Promise<void> {
  const y = await startY(page, where);
  const { left, right } = await bounds(page);
  const from = direction === "left" ? right : left;
  const to = direction === "left" ? left : right;
  await page.mouse.move(from, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from + ((to - from) * i) / 8, y);
  await page.mouse.up();
  await page.waitForTimeout(800);
}

async function pageOffset(page: Page): Promise<number> {
  return page.evaluate(() => {
    const t = getComputedStyle(document.querySelector(".cm-editor")!).transform;
    return t === "none" ? 0 : new DOMMatrix(t).m41;
  });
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

    // A fresh install: nothing to flip to, nothing happens, nothing breaks.
    await touchSwipe(cdp, page, "left", "blank-area");
    await mouseSwipe(page, "right", "blank-area");
    assert((await body(page)).trim() === "" && (await pageOffset(page)) === 0, "with no QuKis a swipe does nothing");
    console.log(`${tag} PASS: with no QuKis a swipe does nothing`);

    await clickFirstLine(page);
    await page.keyboard.type("alpha page");
    await typeNew(page, "bravo page");
    await typeNew(page, "charlie page");
    await page.waitForTimeout(2500);

    // Nothing dog-eared: either direction, from the welcome or beside it, lands on the first of the list (charlie).
    for (const where of ["recent-row", "blank-area"] as const) {
      for (const direction of ["left", "right"] as const) {
        await blankWithWelcome(page);
        await touchSwipe(cdp, page, direction, where);
        assert((await body(page)) === "charlie page", `touch swipe ${direction} from ${where} must open the first QuKi, got "${await body(page)}"`);
        await blankWithWelcome(page);
        await mouseSwipe(page, direction, where);
        assert((await body(page)) === "charlie page", `mouse swipe ${direction} from ${where} must open the first QuKi, got "${await body(page)}"`);
      }
    }
    console.log(`${tag} PASS: from a blank QuKi, either swipe direction (touch and mouse, on the welcome or beside it) opens the first QuKi of the list`);

    // The page follows the finger from the welcome.
    await blankWithWelcome(page);
    let seen = 0;
    await touchSwipe(cdp, page, "right", "recent-row", async () => {
      seen = await pageOffset(page);
    });
    assert(seen > 20, `the page must slide under a finger that starts on the welcome, got ${seen}`);
    assert((await body(page)) === "charlie page", "that swipe must flip to the first QuKi");
    console.log(`${tag} PASS: the page slides under the finger from the welcome`);

    // A tap on a recent row still opens it.
    await blankWithWelcome(page);
    await page.locator(".welcome-recent-row", { hasText: "bravo" }).click();
    await page.waitForTimeout(500);
    assert((await body(page)) === "bravo page", `a tap on a recent row must still open it, got "${await body(page)}"`);
    console.log(`${tag} PASS: tapping a recent row still opens it`);

    // A swipe that starts on a recent row must not also open that row.
    await blankWithWelcome(page);
    await mouseSwipe(page, "left", "recent-row");
    assert((await body(page)) === "charlie page", `a swipe over a recent row must flip, not open the row, got "${await body(page)}"`);
    console.log(`${tag} PASS: a swipe over a recent row does not open the row`);

    // Dog-eared QuKis: either direction enters at the first dog-eared one, oldest dog-ear first (bravo, then alpha).
    await openRow(page, "bravo");
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);
    await openRow(page, "alpha");
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);
    for (const direction of ["left", "right"] as const) {
      await blankWithWelcome(page);
      await touchSwipe(cdp, page, direction, "recent-row");
      assert((await body(page)) === "bravo page", `with dog-ears, a touch swipe ${direction} from the welcome must open the oldest dog-eared QuKi (bravo), got "${await body(page)}"`);
      await blankWithWelcome(page);
      await mouseSwipe(page, direction, "blank-area");
      assert((await body(page)) === "bravo page", `with dog-ears, a mouse swipe ${direction} must open the oldest dog-eared QuKi (bravo), got "${await body(page)}"`);
    }
    console.log(`${tag} PASS: with dog-ears, either direction from a blank QuKi opens the oldest dog-eared one`);

    // A QuKi outside the set (charlie, not dog-eared) also enters at the first.
    await openRow(page, "charlie");
    await touchSwipe(cdp, page, "right", "blank-area");
    assert((await body(page)) === "bravo page", `from a QuKi outside the set, a swipe right enters at the first, got "${await body(page)}"`);
    console.log(`${tag} PASS: from a QuKi outside the set a swipe right enters at the first`);

    assert(errors.length === 0, `page errors: ${errors.join("; ")}`);
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
