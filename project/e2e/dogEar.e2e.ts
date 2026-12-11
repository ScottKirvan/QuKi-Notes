import { chromium, type CDPSession, type Locator, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-dogear]";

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

async function body(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { qukiView: { state: { doc: { toString(): string } } } }).qukiView.state.doc.toString());
}

async function selection(page: Page): Promise<{ anchor: number; head: number }> {
  return page.evaluate(() => {
    const { anchor, head } = (window as unknown as { qukiView: { state: { selection: { main: { anchor: number; head: number } } } } }).qukiView.state.selection.main;
    return { anchor, head };
  });
}

async function showList(page: Page): Promise<Locator> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row").first().waitFor();
  await page.waitForTimeout(300);
  return list;
}

async function openRow(page: Page, text: string): Promise<void> {
  const list = (await page.locator("#view-list").isVisible()) ? page.locator("#view-list") : await showList(page);
  await list.locator(".list-row", { hasText: text }).locator(".list-row-content").click({ position: { x: 150, y: 20 } });
  await page.waitForSelector("#view-editor:not([hidden])");
  await page.waitForTimeout(300);
}

async function typeNew(page: Page, text: string): Promise<void> {
  await page.click("#btn-new-quki");
  await page.waitForTimeout(200);
  await clickFirstLine(page);
  await page.keyboard.type(text);
  await page.waitForTimeout(300);
}

/** A mouse drag that starts in the blank space under the text. */
async function mouseSwipe(page: Page, direction: "left" | "right"): Promise<void> {
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  const y = box.y + box.height - 90;
  const from = box.x + (direction === "left" ? box.width - 60 : 60);
  const to = box.x + (direction === "left" ? 60 : box.width - 60);
  await page.mouse.move(from, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from + ((to - from) * i) / 8, y);
  await page.mouse.up();
  await page.waitForTimeout(700);
}

async function touchSwipe(cdp: CDPSession, page: Page, direction: "left" | "right", startOnText = false): Promise<void> {
  const box = (await page.locator(".cm-scroller").boundingBox())!;
  const y = startOnText ? box.y + 24 : box.y + box.height - 90;
  const from = box.x + (direction === "left" ? box.width - 60 : 60);
  const to = box.x + (direction === "left" ? 60 : box.width - 60);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + ((to - from) * i) / 8, y }] });
    await page.waitForTimeout(10);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(700);
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.DOGEAR_SHOTS;
  const scheme = process.env.DOGEAR_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme, hasTouch: true });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    await clickFirstLine(page);
    await page.keyboard.type("alpha page");
    await typeNew(page, "bravo page");
    await typeNew(page, "charlie page");
    await page.waitForTimeout(2500);
    assert(await page.locator("#dog-ear-corner").isEnabled(), "the corner must be enabled on a saved QuKi");
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "false", "a fresh QuKi must not be dog-eared");
    const crease = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector("#dog-ear-corner")!, "::before");
      return { mask: style.maskImage || style.webkitMaskImage, clip: style.clipPath };
    });
    assert(/svg/.test(crease.mask) && crease.clip === "none", `an unfolded corner is a dotted crease, not a triangle: ${JSON.stringify(crease)}`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-editor-unfolded.png` });

    // --- With none dog-eared, flipping goes through the list order (newest first: charlie, bravo, alpha) ---
    await mouseSwipe(page, "left");
    assert((await body(page)) === "bravo page", `a mouse swipe left must go to the next QuKi in the list, got "${await body(page)}"`);
    await touchSwipe(cdp, page, "left");
    assert((await body(page)) === "alpha page", `a touch swipe left must go on to the next, got "${await body(page)}"`);
    await touchSwipe(cdp, page, "left");
    assert((await body(page)) === "alpha page", "a swipe left at the end of the set must do nothing");
    await mouseSwipe(page, "right");
    assert((await body(page)) === "bravo page", "a mouse swipe right must go to the previous QuKi");
    await touchSwipe(cdp, page, "right");
    assert((await body(page)) === "charlie page", "a touch swipe right must go to the previous QuKi");
    await touchSwipe(cdp, page, "right");
    assert((await body(page)) === "charlie page", "a swipe right at the start of the set must do nothing");
    console.log(`${tag} PASS: with nothing dog-eared, swipes (mouse and touch) flip through the list and stop at both ends`);

    // --- Saving before flipping ---
    await clickFirstLine(page);
    await page.keyboard.press("End");
    await page.keyboard.type(" edited");
    await mouseSwipe(page, "left");
    assert((await body(page)) === "bravo page", "flipping must work from edit mode");
    await mouseSwipe(page, "right");
    assert((await body(page)) === "charlie page edited", `an edit made just before flipping must have been saved, got "${await body(page)}"`);
    console.log(`${tag} PASS: flipping saves the open QuKi first`);

    // --- A swipe never flips with text selected, and a drag that selects text does not flip ---
    await clickFirstLine(page);
    await page.keyboard.press("Control+A");
    await touchSwipe(cdp, page, "left");
    assert((await body(page)) === "charlie page edited", "a swipe must not flip while text is selected");
    await page.keyboard.press("ArrowRight");
    const line = (await page.locator(".cm-line").first().boundingBox())!;
    await page.mouse.move(line.x + 150, line.y + 8);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(line.x + 150 - i * 14, line.y + 8);
    await page.mouse.up();
    await page.waitForTimeout(500);
    assert((await body(page)) === "charlie page edited", "a mouse drag that selects text must not flip");
    console.log(`${tag} PASS: selecting text never flips`);

    // --- The caret and selection are kept per QuKi while the app is open ---
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    const caret = await selection(page);
    await mouseSwipe(page, "left");
    assert((await body(page)) === "bravo page", "flip to bravo");
    await mouseSwipe(page, "right");
    const back = await selection(page);
    assert(back.head === caret.head && back.anchor === caret.anchor, `the caret must come back as it was, ${JSON.stringify(caret)} vs ${JSON.stringify(back)}`);
    console.log(`${tag} PASS: a flipped-away QuKi gets its caret back`);

    // --- Dog-ear with the corner (alpha), the tray (charlie) and Properties (bravo) ---
    await mouseSwipe(page, "left");
    await mouseSwipe(page, "left");
    assert((await body(page)) === "alpha page", "at alpha");
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "true", "tapping the corner must dog-ear the QuKi");
    const folded = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector("#dog-ear-corner")!, "::before");
      return { mask: style.maskImage || style.webkitMaskImage, clip: style.clipPath };
    });
    assert(folded.mask === "none" && folded.clip !== "none", `a folded corner keeps the filled triangle: ${JSON.stringify(folded)}`);
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-label")) === "Unfold", "a dog-eared corner offers Unfold");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-editor-dogeared.png` });
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "false", "tapping the corner again must unfold it");
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);

    let list = await showList(page);
    let row = list.locator(".list-row", { hasText: "charlie" });
    await openTray(page, row);
    const trayBtn = row.locator(".list-row-tray-btn[data-action=dog-ear]");
    assert((await trayBtn.getAttribute("aria-label")) === "Dog-ear", "the tray reads Dog-ear on a QuKi that is not dog-eared");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-tray.png` });
    await trayBtn.click();
    await page.waitForTimeout(500);
    row = list.locator(".list-row", { hasText: "charlie" });
    assert((await row.locator(".list-row-mark[data-mark=dog-ear]").count()) === 1, "a dog-eared row must show the dog-ear icon");
    assert((await list.locator(".list-row-mark[data-mark=dog-ear]").count()) === 2, "alpha and charlie must be dog-eared, bravo not");
    await openTray(page, row);
    assert((await row.locator(".list-row-tray-btn[data-action=dog-ear]").getAttribute("aria-label")) === "Unfold", "the tray reads Unfold on a dog-eared QuKi");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-list-dogeared.png` });
    await list.locator("h1").click();
    await page.waitForTimeout(350);

    await openRow(page, "bravo");
    await page.click("#btn-more");
    await page.click(".quki-menu [data-entry=properties]");
    const dialog = page.locator(".properties-dialog");
    await dialog.waitFor({ state: "visible" });
    const propToggle = dialog.locator(".properties-dog-ear-toggle");
    assert((await propToggle.textContent()) === "Dog-ear", "Properties offers Dog-ear on a QuKi that is not dog-eared");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-properties.png` });
    await propToggle.click();
    await page.waitForTimeout(300);
    assert((await propToggle.textContent()) === "Unfold", "Properties then offers Unfold");
    await dialog.locator(".properties-close").click();
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "true", "the open QuKi's corner must follow a change made in Properties");
    console.log(`${tag} PASS: dog-ear and unfold from the corner, the tray and Properties`);

    // --- Dog-eared set, oldest first: alpha, charlie, bravo ---
    await openRow(page, "alpha");
    await touchSwipe(cdp, page, "left");
    assert((await body(page)) === "charlie page edited", `flipping goes through the dog-eared QuKis in dog-ear order, got "${await body(page)}"`);
    await touchSwipe(cdp, page, "left");
    assert((await body(page)) === "bravo page", "then the most recently dog-eared one");
    await touchSwipe(cdp, page, "left");
    assert((await body(page)) === "bravo page", "and stops at the end");
    await mouseSwipe(page, "right");
    await mouseSwipe(page, "right");
    assert((await body(page)) === "alpha page", "right goes back to the oldest");
    console.log(`${tag} PASS: with QuKis dog-eared, flipping uses them, oldest dog-ear first`);

    // --- A dog-eared corner and the lock indicator coexist; a locked QuKi can be flipped to ---
    await page.click("#btn-more");
    await page.click(".quki-menu [data-entry=properties]");
    await dialog.waitFor({ state: "visible" });
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-close").click();
    assert(await page.locator("#lock-indicator").isVisible(), "the lock indicator shows");
    const corner = (await page.locator("#dog-ear-corner").boundingBox())!;
    const lock = (await page.locator("#lock-indicator").boundingBox())!;
    assert(lock.x + lock.width <= corner.x + 1, `the lock indicator must sit left of the corner, lock ${JSON.stringify(lock)} corner ${JSON.stringify(corner)}`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-editor-locked-dogeared.png` });
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "false", "a locked QuKi can still be unfolded");
    await page.click("#dog-ear-corner");
    await page.waitForTimeout(300);
    const lockedText = await body(page);
    await mouseSwipe(page, "right");
    const prev = await body(page);
    assert(prev !== lockedText, "flipped away from the locked QuKi");
    await mouseSwipe(page, "left");
    assert((await body(page)) === lockedText, "a locked QuKi can be flipped to");
    assert((await page.locator(".cm-content").getAttribute("contenteditable")) === "false", "and opens read-only");
    console.log(`${tag} PASS: the corner and the lock indicator coexist, and a locked QuKi can be dog-eared and flipped to`);

    // --- Persistence across reload ---
    await page.reload();
    await page.waitForSelector(".cm-content");
    list = await showList(page);
    assert((await list.locator(".list-row-mark[data-mark=dog-ear]").count()) === 3, "all three dog-ears must survive a reload");
    assert((await list.locator(".unfold-all-btn").isVisible()), "Unfold all shows while any QuKi is dog-eared");
    await list.locator(".list-row", { hasText: "alpha" }).locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    await page.waitForTimeout(300);
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "true", "the corner must show the dog-ear after a reload");
    console.log(`${tag} PASS: dog-ears persist across a reload`);

    // --- Unfold all ---
    list = await showList(page);
    await list.locator(".unfold-all-btn").click();
    await page.waitForTimeout(500);
    assert((await list.locator(".list-row-mark[data-mark=dog-ear]").count()) === 0, "Unfold all must clear every dog-ear");
    assert(!(await list.locator(".unfold-all-btn").isVisible()), "Unfold all hides when nothing is dog-eared");
    await list.locator(".list-row", { hasText: "alpha" }).locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForTimeout(300);
    assert((await page.locator("#dog-ear-corner").getAttribute("aria-pressed")) === "false", "the open QuKi's corner follows Unfold all");
    console.log(`${tag} PASS: Unfold all`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
