import { chromium, type Locator, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

const tag = "[e2e-properties-style]";

async function openProperties(page: Page): Promise<Locator> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=properties]");
  const dialog = page.locator(".properties-dialog");
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

interface Look {
  radius: string;
  border: string;
  background: string;
  color: string;
  height: number;
}

function look(locator: Locator): Promise<Look> {
  return locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      radius: s.borderTopLeftRadius,
      border: `${s.borderTopWidth} ${s.borderTopStyle}`,
      background: s.backgroundColor,
      color: s.color,
      height: el.getBoundingClientRect().height,
    };
  });
}

async function runScheme(scheme: "dark" | "light", url: string, shots: string | undefined): Promise<void> {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector(".cm-content");

    await clickFirstLine(page);
    await page.keyboard.type("styled properties");
    await page.waitForTimeout(2500);

    await page.click("#btn-quki-list");
    await page.locator("#view-list .list-row, #view-list .empty-state").first().waitFor();
    await page.locator("#view-list .settings-btn").click();
    await page.locator("#view-settings .codex-mode-toggle").check();
    await page.locator("#view-settings .back-btn").click();
    await page.waitForTimeout(500);
    await page.click("#view-list .back-btn");
    await page.waitForSelector("#view-editor:not([hidden])");

    let dialog = await openProperties(page);
    await dialog.locator(".properties-dog-ear-toggle").click();
    await dialog.locator(".properties-pin-toggle").click();
    await dialog.locator('.properties-self-destruct-choice[data-choice="1h"]').click();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    await dialog.locator(".properties-close").click();
    dialog = await openProperties(page);

    for (const section of ["dog-ear", "lock", "pin", "self-destruct", "notebook", "details"]) {
      assert((await dialog.locator(`[data-section="${section}"]`).count()) === 1, `${scheme}: Properties must show the ${section} section`);
    }

    const close = await look(dialog.locator(".properties-close"));
    const buttons = dialog.locator(
      ".properties-lock-toggle, .properties-dog-ear-toggle, .properties-pin-toggle, .properties-self-destruct-choice, .properties-self-destruct-set, .properties-notebook-move, .properties-notebook-copy",
    );
    const count = await buttons.count();
    assert(count >= 7, `${scheme}: expected every section button, found ${count}`);
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const cls = await button.getAttribute("class");
      const l = await look(button);
      assert(l.radius === close.radius && l.border === close.border, `${scheme}: ${cls} must have the same shape as the dialog's Close button, got ${l.radius} ${l.border}`);
      assert(l.background === close.background && l.color === close.color, `${scheme}: ${cls} must use the dialog button colours, got ${l.background} on ${l.color}`);
      assert(l.height >= 36, `${scheme}: ${cls} must be a real touch target, got ${l.height}px`);
    }

    const noScroll = await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth);
    assert(noScroll, `${scheme}: Properties must not scroll sideways at phone width`);
    const fits = await dialog.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight && el.getBoundingClientRect().top >= 0);
    assert(fits, `${scheme}: Properties must fit the screen height or scroll inside itself`);
    const dividers = await dialog.locator(".properties-section + .properties-section").first().evaluate((el) => getComputedStyle(el).borderTopWidth);
    assert(dividers !== "0px", `${scheme}: sections must be separated by a rule`);

    const expected: Record<string, string> = { "dog-ear": "Dog-ear", lock: "Lock", pin: "Pin", "self-destruct": "Self-destruct", notebook: "Notebook" };
    for (const [section, title] of Object.entries(expected)) {
      const heading = dialog.locator(`[data-section="${section}"] .properties-section-title`);
      assert((await heading.innerText()) === title, `${scheme}: ${section} heading text must stay "${title}"`);
      const info = await heading.evaluate((h) => {
        const icon = h.querySelector("svg");
        const text = h.querySelector("span");
        if (!icon || !text) return null;
        const i = icon.getBoundingClientRect();
        const t = text.getBoundingClientRect();
        return {
          iconFirst: h.firstElementChild === icon,
          hidden: icon.getAttribute("aria-hidden"),
          left: i.right <= t.left,
          centred: Math.abs(i.top + i.height / 2 - (t.top + t.height / 2)) <= 2,
          size: i.width,
          color: getComputedStyle(icon).color === getComputedStyle(text).color,
        };
      });
      assert(info !== null, `${scheme}: ${section} title must have an icon and a text span`);
      assert(info.iconFirst && info.left, `${scheme}: ${section} icon must sit left of its title`);
      assert(info.hidden === "true", `${scheme}: ${section} icon must be aria-hidden`);
      assert(info.centred, `${scheme}: ${section} icon must be vertically centred on the title`);
      assert(info.size >= 16 && info.size <= 20, `${scheme}: ${section} icon size ${info.size}`);
      assert(info.color, `${scheme}: ${section} icon colour must follow the title colour`);
    }
    assert((await dialog.getAttribute("aria-labelledby")) === "properties-title", `${scheme}: dialog must stay labelled by its title`);
    assert((await page.locator("#properties-title").innerText()) === "Properties", `${scheme}: dialog title text must not change`);
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 780 });
      const ok = await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= window.innerWidth);
      assert(ok, `${scheme}: Properties must not overflow sideways at ${width}px`);
    }

    if (shots) await page.screenshot({ path: `${shots}/${scheme}-properties-360.png` });
    console.log(`${tag} PASS (${scheme}): every Properties section is styled like the app's other dialogs`);
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  try {
    const shots = process.env.PROPERTIES_SHOTS;
    await runScheme("dark", url, shots);
    await runScheme("light", url, shots);
  } finally {
    server.close();
  }
}

main().catch((error) => {
  console.error(`${tag} FAIL:`, error);
  process.exit(1);
});
