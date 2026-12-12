import { chromium, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";
import { menuEntryDisabled } from "./menu.ts";

type QukiWindow = typeof window & {
  qukiView: {
    state: { doc: { toString(): string; length: number }; selection: { main: { from: number; to: number } } };
    contentDOM: HTMLElement;
    dispatch(spec: unknown): void;
  };
  qukiSystemBack: () => Promise<void>;
};

const PAST_UNDO_GROUPING_MS = 700;

const body = (page: Page): Promise<string> => page.evaluate(() => (window as QukiWindow).qukiView.state.doc.toString());
const editorHasFocus = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement === (window as QukiWindow).qukiView.contentDOM);
const select = (page: Page, from: number, to: number = from): Promise<void> =>
  page.evaluate(([a, b]) => (window as QukiWindow).qukiView.dispatch({ selection: { anchor: a, head: b } }), [from, to] as const);
const dialog = (page: Page) => page.locator(".link-dialog");

async function openLinkDialog(page: Page): Promise<void> {
  await page.click("#btn-more");
  await page.click(".quki-menu [data-entry=insert]");
  await page.locator(".quki-menu[aria-label=Insert]").waitFor();
  await page.click(".quki-menu [data-entry=link]");
  await dialog(page).waitFor();
}

async function setText(page: Page, doc: string): Promise<void> {
  await page.evaluate(
    (text) => {
      const view = (window as QukiWindow).qukiView;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    },
    doc,
  );
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  const browser = await chromium.launch();
  const shots = process.env.LINK_SHOTS;
  const scheme = process.env.LINK_SCHEME === "light" ? "light" : "dark";
  const tag = "[e2e-insert-link]";
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: scheme });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    await page.goto(url);
    await page.waitForSelector(".cm-content");
    await page.waitForFunction(() => typeof (window as QukiWindow).qukiSystemBack === "function");

    // --- Insert with no selection: dialog shape, keyboard type, focus, OK disabled until an address ---
    await clickFirstLine(page);
    await page.keyboard.type("ab");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await openLinkDialog(page);
    assert((await dialog(page).locator("h2").textContent()) === "Link", `${tag} title is Link`);
    assert((await dialog(page).locator(".link-address-input").getAttribute("inputmode")) === "url", `${tag} the address field asks for the URL keyboard`);
    assert(
      (await page.evaluate(() => document.activeElement?.classList.contains("link-text-input"))) === true,
      `${tag} with no text yet, Link text is focused first`,
    );
    assert(await page.locator(".link-ok").isDisabled(), `${tag} OK is disabled while the address is empty`);
    assert((await page.locator(".link-remove").isVisible()) === false, `${tag} no Remove link when inserting`);
    const frame = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector(".link-dialog")!);
      const properties = getComputedStyle(document.documentElement);
      return { width: style.borderTopWidth, style: style.borderTopStyle, colour: style.borderTopColor, modal: properties.getPropertyValue("--modal-border-color").trim() };
    });
    assert(frame.width === "1px" && frame.style === "solid" && frame.colour !== "rgba(0, 0, 0, 0)", `${tag} the link dialog, like every confirm-dialog, has a 1px border: ${JSON.stringify(frame)}`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-link-dialog.png` });
    await page.fill(".link-text-input", "My [site]");
    await page.fill(".link-address-input", "example.com/a b");
    assert(await page.locator(".link-ok").isEnabled(), `${tag} OK enabled once there is an address`);
    await page.click(".link-ok");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "a[My \\[site\\]](https://example.com/a%20b)b", `${tag} link inserted at the caret, got ${await body(page)}`);
    assert(await editorHasFocus(page), `${tag} the editor has focus again after OK`);
    console.log(`${tag} PASS: Link dialog inserts an escaped, normalised link at the caret and returns focus`);

    // --- It renders as a link ---
    await page.evaluate(() => (window as QukiWindow).qukiView.contentDOM.blur());
    const rendered = page.locator(".cm-quki-link[href=\"https://example.com/a%20b\"]");
    await rendered.waitFor();
    assert((await rendered.getAttribute("href")) === "https://example.com/a%20b", `${tag} rendered link points at the address`);
    console.log(`${tag} PASS: the inserted link renders as a link`);

    // --- Undo is one step ---
    await clickFirstLine(page);
    await page.keyboard.press("Control+z");
    assert((await body(page)) === "ab", `${tag} one undo removes the whole link, got ${await body(page)}`);
    await page.keyboard.press("Control+y");
    assert((await body(page)) === "a[My \\[site\\]](https://example.com/a%20b)b", `${tag} redo brings it back`);
    console.log(`${tag} PASS: insert is one undo step`);

    // --- Selection becomes the text; Cancel, Escape, Back insert nothing ---
    await setText(page, "say hello now");
    await select(page, 4, 9);
    await openLinkDialog(page);
    assert((await page.inputValue(".link-text-input")) === "hello", `${tag} the selection prefills the text`);
    assert(
      (await page.evaluate(() => document.activeElement?.classList.contains("link-address-input"))) === true,
      `${tag} with text prefilled, the address is focused`,
    );
    await page.click(".link-cancel");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "say hello now", `${tag} Cancel inserts nothing`);
    await select(page, 4, 9);
    await openLinkDialog(page);
    await page.keyboard.press("Escape");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "say hello now", `${tag} Escape is Cancel`);
    await select(page, 4, 9);
    await openLinkDialog(page);
    await page.evaluate(() => (window as QukiWindow).qukiSystemBack());
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "say hello now", `${tag} Android Back is Cancel`);
    assert(await page.locator("#view-editor").isVisible(), `${tag} Back closes only the dialog`);
    console.log(`${tag} PASS: Cancel, Escape and Back close the dialog and insert nothing`);

    await select(page, 4, 9);
    await openLinkDialog(page);
    await page.fill(".link-address-input", "mailto:a@b.co");
    await page.keyboard.press("Enter");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "say [hello](mailto:a@b.co) now", `${tag} the selection becomes the link text; mailto is left as typed, got ${await body(page)}`);
    console.log(`${tag} PASS: a selection becomes the link text; Enter accepts`);

    // --- Empty text falls back to the address ---
    await setText(page, "x");
    await select(page, 1);
    await openLinkDialog(page);
    await page.fill(".link-address-input", "https://x.org");
    await page.click(".link-ok");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "x[https://x.org](https://x.org)", `${tag} empty text uses the address, got ${await body(page)}`);

    // --- Edit link ---
    await setText(page, "go [**bold** text](https://x.org \"T\") on");
    await select(page, 8);
    await page.click("#btn-more");
    await page.click(".quki-menu [data-entry=insert]");
    assert((await page.locator(".quki-menu [data-entry=link]").getAttribute("aria-label")) === "Edit link", `${tag} the entry is Edit link inside a link`);
    await page.click(".quki-menu [data-entry=link]");
    await dialog(page).waitFor();
    assert((await dialog(page).locator("h2").textContent()) === "Edit link", `${tag} dialog title is Edit link`);
    assert((await page.inputValue(".link-text-input")) === "bold text", `${tag} text prefilled`);
    assert((await page.inputValue(".link-address-input")) === "https://x.org", `${tag} address prefilled`);
    assert(await page.locator(".link-remove").isVisible(), `${tag} Remove link is offered`);
    if (shots) await page.screenshot({ path: `${shots}/${scheme}-edit-link-dialog.png` });
    await page.fill(".link-address-input", "y.org");
    await page.click(".link-ok");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "go [**bold** text](https://y.org \"T\") on", `${tag} editing the address keeps the label and title, got ${await body(page)}`);
    await select(page, 8);
    await openLinkDialog(page);
    await page.fill(".link-text-input", "plain");
    await page.click(".link-ok");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "go [plain](https://y.org \"T\") on", `${tag} editing the text, got ${await body(page)}`);
    console.log(`${tag} PASS: Edit link prefills, and changes only what was changed`);

    // --- Remove link ---
    await select(page, 6);
    await openLinkDialog(page);
    await page.click(".link-remove");
    await dialog(page).waitFor({ state: "detached" });
    assert((await body(page)) === "go plain on", `${tag} Remove link keeps the text, got ${await body(page)}`);
    await page.keyboard.press("Control+z");
    assert((await body(page)) === "go [plain](https://y.org \"T\") on", `${tag} Remove is one undo step, got ${await body(page)}`);
    console.log(`${tag} PASS: Remove link keeps the text and is one undo step`);

    // --- Auto-save ---
    await page.waitForTimeout(PAST_UNDO_GROUPING_MS + 2000);
    await page.reload();
    await page.waitForSelector(".cm-content");
    await page.click("#btn-quki-list");
    const row = page.locator("#view-list .list-row", { hasText: "go" }).first();
    await row.waitFor();
    console.log(`${tag} PASS: the link edit was saved like any edit`);

    // --- Locked QuKi ---
    await row.locator(".list-row-content").click({ position: { x: 150, y: 20 } });
    await page.waitForSelector("#view-editor:not([hidden])");
    assert((await body(page)).includes("https://y.org"), `${tag} the saved QuKi has the link`);
    await page.click("#btn-more");
    await page.click(".quki-menu [data-entry=properties]");
    const props = page.locator(".properties-dialog");
    await props.waitFor({ state: "visible" });
    await props.locator(".properties-lock-toggle").click();
    await page.waitForTimeout(300);
    await props.locator(".properties-close").click();
    assert(await menuEntryDisabled(page, "insert"), `${tag} Insert (and so Link) is disabled on a locked QuKi`);
    console.log(`${tag} PASS: Link is unavailable on a locked QuKi`);

    assert(pageErrors.length === 0, `${tag} page errors: ${pageErrors.join("; ")}`);
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
