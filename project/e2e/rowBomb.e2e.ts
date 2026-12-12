import { chromium, type Locator, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-row-bomb]";

async function showList(page: Page): Promise<Locator> {
  await page.click("#btn-quki-list");
  const list = page.locator("#view-list");
  await list.locator(".list-row, .empty-state").first().waitFor();
  await page.waitForTimeout(300);
  return list;
}

async function backToEditor(page: Page): Promise<void> {
  await page.click("#view-list .back-btn");
  await page.waitForSelector("#view-editor:not([hidden])");
}

async function openProperties(page: Page): Promise<Locator> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=properties]");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

async function setSelfDestruct(page: Page, choice: string): Promise<void> {
  const dialog = await openProperties(page);
  await dialog.locator(`.properties-self-destruct-choice[data-choice="${choice}"]`).click();
  await page.waitForTimeout(300);
  await dialog.locator(".properties-close").click();
}

async function newQuKi(page: Page, text: string): Promise<void> {
  await clickFirstLine(page);
  await page.keyboard.type(text);
  await page.waitForTimeout(2500);
}

async function swipeOpen(page: Page, row: Locator): Promise<void> {
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const startX = box.x + box.width - 10;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(startX - (250 * i) / 12, y, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}

async function trayAction(page: Page, row: Locator, action: string): Promise<void> {
  await swipeOpen(page, row);
  await row.locator(`.list-row-tray-btn[data-action=${action}]`).click();
  await page.waitForTimeout(400);
}

async function offsetOf(row: Locator): Promise<number> {
  return row.locator(".list-row-content").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
}

interface TimeLine {
  order: string[];
  bomb: string | null;
  label: string | null;
  wraps: boolean;
  fits: boolean;
}

async function timeLine(row: Locator): Promise<TimeLine> {
  return row.locator(".list-row-time").evaluate((el) => {
    const kids = [...el.children] as HTMLElement[];
    const content = el.closest(".list-row-content")!;
    const marks = content.querySelector(".list-row-marks")?.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const bomb = el.querySelector<HTMLElement>(".list-row-bomb");
    return {
      order: kids.map((k) => (k.classList.contains("list-row-age") ? "age" : k.querySelector("svg") ? "bomb" : "?")),
      bomb: bomb?.textContent ?? null,
      label: bomb?.getAttribute("aria-label") ?? null,
      wraps: rect.height > 20,
      fits: rect.right <= (marks ? marks.left : content.getBoundingClientRect().right) + 0.5,
    };
  });
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.ROWBOMB_SHOTS;
  const scheme = process.env.ROWBOMB_SCHEME === "light" ? "light" : "dark";
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 700 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.clock.install({ time: new Date() });
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    await newQuKi(page, "plain one");
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await newQuKi(page, "bomb one");
    await setSelfDestruct(page, "1h");

    const list = await showList(page);
    const plain = list.locator(".list-row", { hasText: "plain one" });
    const bombRow = list.locator(".list-row", { hasText: "bomb one" });

    const withBomb = await timeLine(bombRow);
    assert(withBomb.order.join(",") === "age,bomb", `age then bomb, got ${withBomb.order}`);
    assert(/^(59m \d\ds|1h 0m)$/.test(withBomb.bomb ?? ""), `the bomb shows the strip's compact time, got "${withBomb.bomb}"`);
    assert(/^Self-destructs in /.test(withBomb.label ?? ""), `accessible name, got "${withBomb.label}"`);
    assert((await bombRow.locator(".list-row-bomb").getAttribute("role")) === "timer", "role timer");
    const without = await timeLine(plain);
    assert(without.order.join(",") === "age" && without.bomb === null, "a row without a self-destruct shows only the age");
    assert((await bombRow.locator(".list-row-mark[data-mark=self-destruct]").count()) === 0, "no bomb among the right-hand marks");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-list.png` });
    console.log(`${tag} PASS: age, then bomb and time; none without a self-destruct; none among the marks`);

    const handle = await bombRow.locator(".list-row-bomb").elementHandle();
    await page.clock.runFor(5000);
    const after = (await timeLine(bombRow)).bomb;
    assert(withBomb.bomb !== after, `the time must tick, stayed "${after}"`);
    assert(await handle!.evaluate((el) => el.isConnected), "ticking must not re-render the row");
    const colour = await bombRow.locator(".list-row-bomb").evaluate((el) => getComputedStyle(el).color);
    const ageColour = await bombRow.locator(".list-row-age").evaluate((el) => getComputedStyle(el).color);
    assert(colour === ageColour, "the bomb is muted like the age");
    console.log(`${tag} PASS: the time ticks in place`);

    await swipeOpen(page, bombRow);
    const offset = await offsetOf(bombRow);
    assert(offset < -50, `the tray must open on a row with a bomb, offset ${offset}`);
    await page.clock.runFor(3000);
    assert((await offsetOf(bombRow)) === offset, "ticking leaves an open tray alone");
    console.log(`${tag} PASS: the swipe tray works on a row with a bomb`);

    await page.mouse.click(5, 650);
    await page.waitForTimeout(350);
    await trayAction(page, list.locator(".list-row", { hasText: "bomb one" }), "dog-ear");
    await trayAction(page, list.locator(".list-row", { hasText: "bomb one" }), "pin");
    await trayAction(page, list.locator(".list-row", { hasText: "bomb one" }), "lock");
    const marked = list.locator(".list-row", { hasText: "bomb one" });
    const ids = await marked.locator(".list-row-mark").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.mark));
    assert(ids.join(",") === "dog-ear,pin,lock", `dog-ear, pin, lock stay on the right, got ${ids}`);
    const narrow = await timeLine(marked);
    assert(narrow.order.join(",") === "age,bomb" && !narrow.wraps && narrow.fits, `at 360px the line stays on one line before the marks: ${JSON.stringify(narrow)}`);
    await page.clock.runFor(2000);
    const later = await timeLine(marked);
    assert(!later.wraps && later.fits, "still one line after a tick");
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-list-marks.png` });
    console.log(`${tag} PASS: dog-ear, pin and lock stay; the line does not wrap at 360px`);

    await list.locator(".search-input").fill("bomb");
    await page.waitForTimeout(400);
    const hit = list.locator(".list-row", { hasText: "bomb one" });
    assert((await hit.locator(".list-row-bomb").count()) === 1, "search results keep the bomb");
    const t0 = (await timeLine(hit)).bomb;
    await page.clock.runFor(5000);
    assert((await timeLine(hit)).bomb !== t0, "search results tick");
    await list.locator(".search-input").fill("");
    await page.waitForTimeout(400);
    console.log(`${tag} PASS: search results show and tick the bomb`);

    await page.clock.fastForward("01:01:00");
    await page.waitForFunction(() => document.querySelectorAll("#view-list .list-row").length === 1, null, { timeout: 5000 });
    console.log(`${tag} PASS: an expiry with the list open still removes the row`);

    await list.locator(".settings-btn").click();
    await page.locator("#view-settings:not([hidden])").waitFor();
    await page.locator("#view-settings .codex-mode-toggle").check();
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(500);
    await backToEditor(page);
    await page.click("#btn-new-quki");
    await page.waitForTimeout(300);
    await newQuKi(page, "codex bomb");
    await setSelfDestruct(page, "1h");
    await showList(page);
    const codex = await timeLine(list.locator(".list-row", { hasText: "codex bomb" }));
    assert(codex.order.join(",") === "age,bomb" && !codex.wraps, "Codex mode keeps the bomb after the age");
    console.log(`${tag} PASS: Codex mode shows the bomb after the age`);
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
