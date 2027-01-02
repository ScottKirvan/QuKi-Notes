import { chromium, devices, type Page } from "playwright";

import { assert, clickFirstLine, serveDist } from "./serveDist.ts";

type WindowWithQukiView = typeof window & {
  qukiView: {
    state: { doc: { toString(): string; length: number } };
    dispatch(spec: unknown): void;
  };
};

const LONG =
  "this is a really long first checklist item that keeps going and going so that it has to wrap onto a second visual line on a phone. It has a second sentence too.";
const START = `- [ ] ${LONG}\n\n- [ ] item two`;
const EXPECTED = `- [ ] ${LONG}\n- [ ] \n\n- [ ] item two`;

const body = (page: Page): Promise<string> =>
  page.evaluate(() => (window as WindowWithQukiView).qukiView.state.doc.toString());

async function openWithCaretAfterFirstItem(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForSelector(".cm-content");
  await clickFirstLine(page);
  const head = `- [ ] ${LONG}`.length;
  await page.evaluate(
    ([text, pos]) => {
      const view = (window as WindowWithQukiView).qukiView;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: pos } });
    },
    [START, head] as const,
  );
  await page.waitForTimeout(200);
}

const { server, url } = await serveDist();
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(String(err)));

  await openWithCaretAfterFirstItem(page, url);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  let result = await body(page);
  assert(result === EXPECTED, `[e2e-enter-blank:key] Enter must add one new task line and no blank line, got ${JSON.stringify(result)}`);

  await openWithCaretAfterFirstItem(page, url);
  await page.evaluate(() => document.execCommand("insertParagraph"));
  await page.waitForTimeout(300);
  result = await body(page);
  assert(result === EXPECTED, `[e2e-enter-blank:insertParagraph] Enter from the DOM must add one new task line and no blank line, got ${JSON.stringify(result)}`);

  assert(errors.length === 0, `page errors: ${errors.join("; ")}`);
  await context.close();
  console.log("enterListNoBlankLine e2e passed");
} finally {
  await browser.close();
  server.close();
}
