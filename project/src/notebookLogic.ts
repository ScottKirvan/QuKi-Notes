import { MAIN_NOTEBOOK_ID, type NotebookInfo } from "quki-core";

/** What a notebook is called in menus and on a long-press: its name, else its folder, else "Main folder". Never on its tab. */
export function notebookTitle(notebook: Pick<NotebookInfo, "id" | "name">): string {
  if (notebook.name !== null) return notebook.name;
  return notebook.id === MAIN_NOTEBOOK_ID ? "Main folder" : notebook.id;
}

/**
 * Black or white, whichever reads better on a notebook's colour (WCAG relative
 * luminance), so a filled tab is legible in both themes. Null for a colour
 * that is not `#rgb` or `#rrggbb`, where the caller keeps the theme's text.
 */
export function readableTextOn(colour: string): "#000000" | "#ffffff" | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
  if (!match) return null;
  const hex = match[1]!.length === 3 ? [...match[1]!].map((c) => c + c).join("") : match[1]!;
  const [r, g, b] = [0, 2, 4].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

/** The positions to store after a tab moves one place left or right; empty when it is already at that end. */
export function positionsAfterMove(notebooks: readonly NotebookInfo[], notebookId: string, direction: "left" | "right"): Map<string, number> {
  const from = notebooks.findIndex((b) => b.id === notebookId);
  const to = direction === "left" ? from - 1 : from + 1;
  const result = new Map<string, number>();
  if (from < 0 || to < 0 || to >= notebooks.length) return result;
  const order = notebooks.map((b) => b.id);
  [order[from], order[to]] = [order[to]!, order[from]!];
  order.forEach((id, index) => {
    if (notebooks.find((b) => b.id === id)!.position !== index) result.set(id, index);
  });
  return result;
}

/** The tabs only appear once there is more than one notebook (BEHAVIOR_SPEC.md section 7); the "+" tab is there whenever Codex mode is on. */
export function tabBarShows(codexOn: boolean, notebookCount: number): { notebookTabs: boolean; plusTab: boolean } {
  return { notebookTabs: codexOn && notebookCount > 1, plusTab: codexOn };
}

/** A folder name for an imported folder that no entry of the main folder already uses (compared without case). */
export function uniqueFolderName(wanted: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(wanted.toLowerCase())) return wanted;
  for (let n = 2; ; n++) {
    const candidate = `${wanted} ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}
