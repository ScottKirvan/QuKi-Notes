import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { GFM } from "@lezer/markdown";
import { describe, expect, it } from "vitest";

import { IndentedListItems } from "./indentedListItems";
import {
  encodeDestination,
  escapeLinkText,
  findLinkAt,
  formatLink,
  linkEditSpec,
  linkInsertSpec,
  linkRemoveSpec,
  normaliseAddress,
} from "./linkEditing";

const extensions = [markdown({ extensions: [GFM, IndentedListItems] })];

function stateOf(doc: string, anchor = 0, head = anchor): EditorState {
  return EditorState.create({ doc, selection: { anchor, head }, extensions });
}

function links(doc: string): Array<{ text: string; url: string }> {
  const state = stateOf(doc);
  const found: Array<{ text: string; url: string }> = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== "Link") return;
      const target = findLinkAt(state, node.from + 1);
      if (target !== null) found.push({ text: target.text, url: target.address });
    },
  });
  return found;
}

/** Splits "a|b" into the text without the bar and the bar's offset. */
function caretIn(marked: string): { doc: string; at: number } {
  const at = marked.indexOf("|");
  return { doc: marked.slice(0, at) + marked.slice(at + 1), at };
}

function apply(state: EditorState, spec: ReturnType<typeof linkInsertSpec>): string {
  return state.update(spec!).state.doc.toString();
}

describe("escapeLinkText", () => {
  it("escapes brackets and backslashes", () => {
    expect(escapeLinkText("a [b] c\\d")).toBe("a \\[b\\] c\\\\d");
  });
  it("leaves emphasis marks alone, so typed emphasis still works", () => {
    expect(escapeLinkText("*a* _b_ `c`")).toBe("*a* _b_ `c`");
  });
  it("turns a line break into a space", () => {
    expect(escapeLinkText("a\n  b")).toBe("a b");
  });
});

describe("normaliseAddress", () => {
  it.each([
    ["example.com", "https://example.com"],
    ["www.example.com/a?b=1#c", "https://www.example.com/a?b=1#c"],
    ["example.com:8080/x", "https://example.com:8080/x"],
    ["  example.com  ", "https://example.com"],
    ["https://example.com", "https://example.com"],
    ["http://example.com", "http://example.com"],
    ["mailto:a@example.com", "mailto:a@example.com"],
    ["tel:+15551234", "tel:+15551234"],
    ["notes/today.md", "notes/today.md"],
    ["today.md", "today.md"],
    ["photo.png", "photo.png"],
    ["../up/one.md", "../up/one.md"],
    ["./here.md", "./here.md"],
    ["/abs/path", "/abs/path"],
    ["#heading", "#heading"],
    ["", ""],
    ["   ", ""],
  ])("%j becomes %j", (typed, expected) => {
    expect(normaliseAddress(typed)).toBe(expected);
  });
});

describe("encodeDestination", () => {
  it("leaves a plain address alone", () => {
    expect(encodeDestination("https://example.com/a_b?c=d&e=f#g")).toBe("https://example.com/a_b?c=d&e=f#g");
  });
  it("keeps balanced parentheses and encodes unbalanced ones", () => {
    expect(encodeDestination("https://x.org/a_(b)")).toBe("https://x.org/a_(b)");
    expect(encodeDestination("https://x.org/a)b")).toBe("https://x.org/a%29b");
    expect(encodeDestination("https://x.org/a(b")).toBe("https://x.org/a%28b");
    expect(encodeDestination(")a(")).toBe("%29a%28");
  });
  it("encodes spaces, angle brackets and backslashes", () => {
    expect(encodeDestination("my file <1>\\x")).toBe("my%20file%20%3C1%3E%5Cx");
  });
});

describe("formatLink through the editor's parser", () => {
  it.each([
    ["plain", "https://example.com"],
    ["a [b] c", "https://example.com/x"],
    ["back\\slash", "https://example.com"],
    ["ends with backslash\\", "https://example.com"],
    ["x", "https://example.com/a b c"],
    ["x", "https://example.com/a)b"],
    ["x", "https://example.com/a(b"],
    ["x", "https://en.wikipedia.org/wiki/Foo_(bar)"],
    ["x", "https://example.com/a\\)b"],
    ["x", "a b.md"],
    ["x", "mailto:me@example.com"],
  ])("%j to %j parses as exactly one link with the same text and address", (text, address) => {
    const doc = formatLink(text, address)!;
    const found = links(doc);
    expect(found).toHaveLength(1);
    expect(found[0]!.text).toBe(text);
    expect(found[0]!.url).toBe(encodeDestination(normaliseAddress(address)));
    const state = stateOf(doc);
    const link = findLinkAt(state, 1)!;
    expect(link.from).toBe(0);
    expect(link.to).toBe(doc.length);
  });

  it("returns null for an empty address", () => {
    expect(formatLink("text", "")).toBeNull();
    expect(formatLink("text", "   ")).toBeNull();
  });
  it("uses the address as the text when the text is empty", () => {
    expect(formatLink("", "example.com")).toBe("[https://example\\.com](https://example.com)".replace("\\.", "."));
    expect(formatLink("  ", "mailto:a@b.co")).toBe("[mailto:a@b.co](mailto:a@b.co)");
  });
  it("adds https to a bare domain", () => {
    expect(formatLink("Site", "example.com")).toBe("[Site](https://example.com)");
  });
  it("is followed by more text without swallowing it", () => {
    const doc = `${formatLink("a", "https://x.org/a)b")} and (more) text`;
    const found = links(doc);
    expect(found).toHaveLength(1);
    expect(doc.endsWith(" and (more) text")).toBe(true);
  });
});

describe("findLinkAt", () => {
  it("finds an inline link from the caret inside its text or address", () => {
    const { doc, at } = caretIn("see [te|xt](https://x.org) now");
    const link = findLinkAt(stateOf(doc, at))!;
    expect(link.text).toBe("text");
    expect(link.address).toBe("https://x.org");
    expect(doc.slice(link.from, link.to)).toBe("[text](https://x.org)");
    const inAddress = caretIn("see [text](https://x|.org) now");
    expect(findLinkAt(stateOf(inAddress.doc, inAddress.at))!.address).toBe("https://x.org");
  });

  it("is not a link when the caret is at either edge", () => {
    const before = caretIn("a |[t](u) b");
    const after = caretIn("a [t](u)| b");
    expect(findLinkAt(stateOf(before.doc, before.at))).toBeNull();
    expect(findLinkAt(stateOf(after.doc, after.at))).toBeNull();
  });

  it("finds a link in a list item and a heading", () => {
    const item = caretIn("- one [t|](u)");
    expect(findLinkAt(stateOf(item.doc, item.at))!.text).toBe("t");
    const heading = caretIn("## [t|](u)");
    expect(findLinkAt(stateOf(heading.doc, heading.at))!.address).toBe("u");
  });

  it("reads the visible text of a label with emphasis, code and escapes", () => {
    const { doc, at } = caretIn("[a **b|old** `c` \\[d\\]](u)");
    expect(findLinkAt(stateOf(doc, at))!.text).toBe("a bold c [d]");
  });

  it("finds a link when the caret is inside emphasis inside the label", () => {
    const { doc, at } = caretIn("[**bo|ld**](u)");
    expect(findLinkAt(stateOf(doc, at))!.text).toBe("bold");
  });

  it("finds a link inside emphasis", () => {
    const { doc, at } = caretIn("**see [t|](u)**");
    expect(findLinkAt(stateOf(doc, at))!.address).toBe("u");
  });

  it("reads an address in angle brackets or with escapes", () => {
    const angled = caretIn("[t|](<a b> \"title\")");
    expect(findLinkAt(stateOf(angled.doc, angled.at))!.address).toBe("a b");
    const escaped = caretIn("[t|](a\\)b)");
    expect(findLinkAt(stateOf(escaped.doc, escaped.at))!.address).toBe("a)b");
  });

  it("finds a selection that sits inside one link but not one that leaves it", () => {
    const doc = "x [text](u) y";
    expect(findLinkAt(stateOf(doc, 3, 7))).not.toBeNull();
    expect(findLinkAt(stateOf(doc, 0, 5))).toBeNull();
  });

  it("does not offer a reference-style link, a shortcut reference, an autolink, a bare URL or an image", () => {
    const cases = [
      "[te|xt][ref]\n\n[ref]: https://x.org",
      "[te|xt]\n\n[text]: https://x.org",
      "<https://x|.org>",
      "see https://x|.org now",
      "![al|t](pic.png)",
    ];
    for (const marked of cases) {
      const { doc, at } = caretIn(marked);
      expect(findLinkAt(stateOf(doc, at)), marked).toBeNull();
    }
  });

  it("does not offer a link inside a code span or a fenced block", () => {
    for (const marked of ["`[t|](u)`", "```\n[t|](u)\n```"]) {
      const { doc, at } = caretIn(marked);
      expect(findLinkAt(stateOf(doc, at)), marked).toBeNull();
    }
  });

  it("finds an empty-address link", () => {
    const { doc, at } = caretIn("[t|]()");
    expect(findLinkAt(stateOf(doc, at))!.address).toBe("");
  });
});

describe("linkInsertSpec", () => {
  it("inserts at the caret and leaves the caret after the link", () => {
    const state = stateOf("ab", 1);
    const next = state.update(linkInsertSpec(state, "t", "example.com")!).state;
    expect(next.doc.toString()).toBe("a[t](https://example.com)b");
    expect(next.selection.main.head).toBe(1 + "[t](https://example.com)".length);
  });
  it("replaces a selection", () => {
    expect(apply(stateOf("say hello now", 4, 9), linkInsertSpec(stateOf("say hello now", 4, 9), "hello", "x.org"))).toBe(
      "say [hello](https://x.org) now",
    );
  });
  it("inserts nothing for an empty address", () => {
    expect(linkInsertSpec(stateOf("ab", 1), "t", "")).toBeNull();
  });
});

describe("linkEditSpec and linkRemoveSpec", () => {
  const doc = "go [**bold** text](https://x.org \"Title\") on";
  const state = stateOf(doc, 8);
  const target = findLinkAt(state, 8)!;

  it("changes only the address and keeps the label's emphasis and the title", () => {
    const next = apply(state, linkEditSpec(state, target, target.text, "y.org/a b"));
    expect(next).toBe("go [**bold** text](https://y.org/a%20b \"Title\") on");
  });
  it("changes only the text and keeps the address", () => {
    const next = apply(state, linkEditSpec(state, target, "new [x]", target.address));
    expect(next).toBe("go [new \\[x\\]](https://x.org \"Title\") on");
  });
  it("falls back to the address when the text is cleared", () => {
    const next = apply(state, linkEditSpec(state, target, "", target.address));
    expect(next).toBe("go [https://x.org](https://x.org \"Title\") on");
  });
  it("changes nothing when nothing changed", () => {
    expect(state.update(linkEditSpec(state, target, target.text, target.address)!).changes.empty).toBe(true);
  });
  it("refuses an empty address", () => {
    expect(linkEditSpec(state, target, "t", "  ")).toBeNull();
  });
  it("removes the markup and keeps the text as written", () => {
    expect(apply(state, linkRemoveSpec(state, target))).toBe("go **bold** text on");
  });
  it("after an edit the result is still one link", () => {
    const next = apply(state, linkEditSpec(state, target, "a ] b", "https://z.org/(x"));
    expect(links(next)).toEqual([{ text: "a ] b", url: "https://z.org/%28x" }]);
  });
});
