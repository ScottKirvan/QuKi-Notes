import { MAIN_BOOK_ID, type BookInfo } from "quki-core";

/** What a book is called in menus and on a long-press: its name, else its folder, else "Main folder". Never on its tab. */
export function bookTitle(book: Pick<BookInfo, "id" | "name">): string {
  if (book.name !== null) return book.name;
  return book.id === MAIN_BOOK_ID ? "Main folder" : book.id;
}

/**
 * Black or white, whichever reads better on a book's colour (WCAG relative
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
export function positionsAfterMove(books: readonly BookInfo[], bookId: string, direction: "left" | "right"): Map<string, number> {
  const from = books.findIndex((b) => b.id === bookId);
  const to = direction === "left" ? from - 1 : from + 1;
  const result = new Map<string, number>();
  if (from < 0 || to < 0 || to >= books.length) return result;
  const order = books.map((b) => b.id);
  [order[from], order[to]] = [order[to]!, order[from]!];
  order.forEach((id, index) => {
    if (books.find((b) => b.id === id)!.position !== index) result.set(id, index);
  });
  return result;
}

/** The tabs only appear once there is more than one book (BEHAVIOR_SPEC.md section 7); the "+" tab is there whenever Codex mode is on. */
export function tabBarShows(codexOn: boolean, bookCount: number): { bookTabs: boolean; plusTab: boolean } {
  return { bookTabs: codexOn && bookCount > 1, plusTab: codexOn };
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
