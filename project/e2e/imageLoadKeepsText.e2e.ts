import { chromium, type Browser, type Page } from "playwright";

import { assert, serveDist } from "./serveDist.ts";

const IMAGE_URL = "https://fake.quki-notes.test/late.svg";
const TALL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="240"><rect width="300" height="240" fill="#888"/></svg>';

type QukiWindow = typeof window & { qukiView: import("@codemirror/view").EditorView };

function quKiWithImageAtTop(): string {
  const lines = ["# Top", "", `![late picture](${IMAGE_URL})`, ""];
  for (let n = 1; n <= 120; n += 1) lines.push(`line ${n}`, "");
  return lines.join("\n");
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.waitForTimeout(200);
}

async function lineOffset(page: Page, lineNumber: number): Promise<number> {
  return page.evaluate((n) => {
    const view = (window as QukiWindow).qukiView;
    const coords = view.coordsAtPos(view.state.doc.line(n).from, 1);
    if (!coords) throw new Error(`line ${n} is not on screen`);
    return coords.top - view.scrollDOM.getBoundingClientRect().top;
  }, lineNumber);
}

async function scrollLineToTop(page: Page, lineNumber: number): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.evaluate((n) => {
      const view = (window as QukiWindow).qukiView;
      const from = view.state.doc.line(n).from;
      const coords = view.coordsAtPos(from, 1);
      if (coords) view.scrollDOM.scrollTop += coords.top - view.scrollDOM.getBoundingClientRect().top;
      else view.scrollDOM.scrollTop = view.lineBlockAt(from).top;
    }, lineNumber);
    await settle(page);
  }
}

/**
 * Given a QuKi read with the text below a web picture at the top of the
 * screen, when the picture (above, off screen) finishes loading only then,
 * the text stays where the user is reading it instead of being pushed down
 * by the picture's height.
 */
async function aLateImageAboveKeepsTheTextInPlace(browser: Browser, url: string, editing: boolean): Promise<void> {
  const tag = `[e2e-image-load:${editing ? "editing" : "reading"}]`;
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let requested = false;
  await page.route(IMAGE_URL, async (route) => {
    requested = true;
    await released;
    await route.fulfill({ status: 200, contentType: "image/svg+xml", body: TALL_SVG });
  });
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await page.click(".cm-content");

  const text = quKiWithImageAtTop();
  const lines = text.split("\n");
  const anchorLine = lines.indexOf("line 2") + 1;
  const caretLine = lines.indexOf("line 5") + 1;
  await page.evaluate(
    ({ doc, caretLine }) => {
      const view = (window as QukiWindow).qukiView;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
      view.dispatch({ selection: { anchor: view.state.doc.line(caretLine).to } });
    },
    { doc: text, caretLine },
  );
  if (!editing) {
    await page.evaluate(() => (window as QukiWindow).qukiView.contentDOM.blur());
    await page.locator(".formatting-toolbar").waitFor({ state: "hidden" });
  }
  await page.waitForFunction(() => document.querySelector(".cm-quki-image") !== null);
  await scrollLineToTop(page, anchorLine);
  assert(requested, `${tag} precondition: the picture was requested`);
  assert(
    await page.evaluate(() => !document.querySelector<HTMLImageElement>(".cm-quki-image")!.complete),
    `${tag} precondition: the picture has not loaded yet`,
  );
  const before = await lineOffset(page, anchorLine);
  assert(Math.abs(before) <= 2, `${tag} precondition: line ${anchorLine} is at the top, got ${before.toFixed(1)}px`);

  release();
  await page.waitForFunction(() => {
    const img = document.querySelector<HTMLImageElement>(".cm-quki-image");
    return img !== null && img.complete && img.naturalHeight > 0;
  });
  await settle(page);
  const after = await lineOffset(page, anchorLine);
  assert(
    Math.abs(after - before) <= 2,
    `${tag} the picture above loading moved line ${anchorLine} from ${before.toFixed(1)}px to ${after.toFixed(1)}px below the top bar`,
  );
  assert(pageErrors.length === 0, `${tag} page errors: ${pageErrors.join("; ")}`);
  console.log(`${tag} PASS: a picture above that loads late leaves the text being read where it was`);
  await context.close();
}

async function main(): Promise<void> {
  const { server, url } = await serveDist();
  console.log(`[e2e-image-load] serving dist/ at ${url}`);
  const browser = await chromium.launch();
  try {
    await aLateImageAboveKeepsTheTextInPlace(browser, url, false);
    await aLateImageAboveKeepsTheTextInPlace(browser, url, true);
    console.log("[e2e-image-load] ALL SCENARIOS PASSED");
  } finally {
    await browser.close();
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error("[e2e-image-load] FAILED:", err);
    process.exit(1);
  });
