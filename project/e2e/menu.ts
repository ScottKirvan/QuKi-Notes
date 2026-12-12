import type { Page } from "playwright";

/** Opens the editor's More (...) menu and presses one of its entries (properties, settings, delete). */
export async function clickMenuEntry(page: Page, entry: "insert" | "find" | "properties" | "settings" | "delete"): Promise<void> {
  await page.click("#btn-more");
  await page.click(`.quki-menu [data-entry=${entry}]`);
}

/** Whether a More (...) menu entry is disabled right now; the menu is closed again afterwards. */
export async function menuEntryDisabled(page: Page, entry: "insert" | "find" | "properties" | "settings" | "delete"): Promise<boolean> {
  await page.click("#btn-more");
  const item = page.locator(`.quki-menu [data-entry=${entry}]`);
  const disabled = await item.isDisabled();
  await page.keyboard.press("Escape");
  await page.locator(".quki-menu").waitFor({ state: "detached" });
  return disabled;
}

/** Polls until a More (...) menu entry is enabled; the menu is closed between polls. */
export async function waitMenuEntryEnabled(page: Page, entry: "insert" | "find" | "properties" | "settings" | "delete", timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (await menuEntryDisabled(page, entry)) {
    if (Date.now() > deadline) throw new Error(`the ${entry} menu entry never became enabled`);
    await page.waitForTimeout(100);
  }
}
