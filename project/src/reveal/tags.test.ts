import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
import { numbersAreTags, setNumbersAreTags, tagRanges } from "./tags";

function tagsIn(doc: string, numbers = false): string[] {
  const state = EditorState.create({ doc, extensions: [markdown({ extensions: GFM }), numbersAreTags.init(() => numbers)] });
  ensureSyntaxTree(state, doc.length, 5000);
  return tagRanges(state).map((t) => t.tag);
}

describe("tags in the editor's markdown", () => {
  it("finds a tag at line start without a space, mid-line, after punctuation and in emphasis", () => {
    expect(tagsIn("#start")).toEqual(["#start"]);
    expect(tagsIn("first line\n#second line")).toEqual(["#second"]);
    expect(tagsIn("some #mid text")).toEqual(["#mid"]);
    expect(tagsIn("(#paren), \"#quoted\" and **#bold** and _#it_")).toEqual(["#paren", "#quoted", "#bold"]);
  });

  it("finds tags in headings, quotes, list items and task items, but not the heading marker", () => {
    expect(tagsIn("# Title #one")).toEqual(["#one"]);
    expect(tagsIn("# Title")).toEqual([]);
    expect(tagsIn("## #two")).toEqual(["#two"]);
    expect(tagsIn("> quoted #q\n- item #i\n- [ ] task #t")).toEqual(["#q", "#i", "#t"]);
  });

  it("returns the document offsets of the tag", () => {
    const state = EditorState.create({ doc: "ab\ncd #ef", extensions: [markdown({ extensions: GFM })] });
    expect(tagRanges(state)).toEqual([{ from: 6, to: 9, tag: "#ef" }]);
  });

  it("is not a tag next to a word, in a URL fragment, in a bare URL or in an autolink", () => {
    expect(tagsIn("abc#def")).toEqual([]);
    expect(tagsIn("see https://example.com/page#frag now")).toEqual([]);
    expect(tagsIn("see www.example.com/#frag now")).toEqual([]);
    expect(tagsIn("<https://example.com/page#frag>")).toEqual([]);
  });

  it("is not a tag in code spans, fenced code or indented code", () => {
    expect(tagsIn("`#code` and #real")).toEqual(["#real"]);
    expect(tagsIn("``a `#x` b``")).toEqual([]);
    expect(tagsIn("```\n#fenced\n```")).toEqual([]);
    expect(tagsIn("```js\n#fenced\n```\n#after")).toEqual(["#after"]);
    expect(tagsIn("text\n\n    #indented\n\n#after")).toEqual(["#after"]);
  });

  it("is not a tag in a link's text or destination, or in an image", () => {
    expect(tagsIn("[about #work](https://example.com)")).toEqual([]);
    expect(tagsIn("[page](https://example.com/a#frag)")).toEqual([]);
    expect(tagsIn("[page](#section)")).toEqual([]);
    expect(tagsIn("![alt #x](media/a.png) and #y")).toEqual(["#y"]);
    expect(tagsIn("[ref]: https://example.com/#a\n#b")).toEqual(["#b"]);
  });

  it("is not a tag in HTML or an HTML comment", () => {
    expect(tagsIn("<div id=\"#x\">hi</div>")).toEqual([]);
    expect(tagsIn("<!-- #hidden -->\n#shown")).toEqual(["#shown"]);
  });

  it("is not a tag when escaped, a number, or empty of letters", () => {
    expect(tagsIn(String.fromCharCode(92) + "#escaped")).toEqual([]);
    expect(tagsIn("#1 and #2024 and #12-3")).toEqual([]);
  });

  it("takes Unicode letters and leaves trailing punctuation off", () => {
    expect(tagsIn("#café, #日本語. and #end-")).toEqual(["#café", "#日本語", "#end"]);
  });

  it("finds tags in table cells", () => {
    expect(tagsIn("| a | b |\n| - | - |\n| #x | y |")).toEqual(["#x"]);
  });
});

describe("the numbers-as-tags setting", () => {
  it("is off by default: a number is plain text", () => {
    expect(tagsIn("in #2026 and #1")).toEqual([]);
  });

  it("when on, a number is a tag, with the same context rules", () => {
    expect(tagsIn("in #2026 and #1", true)).toEqual(["#2026", "#1"]);
    expect(tagsIn("`#2026` [a](#2026) https://x.com/#2026 abc#2026 # 2026", true)).toEqual([]);
    expect(tagsIn("#2026 at line start" + String.fromCharCode(10) + "#7", true)).toEqual(["#2026", "#7"]);
  });

  it("changes live through its effect", () => {
    let state = EditorState.create({ doc: "see #2026", extensions: [markdown({ extensions: GFM }), numbersAreTags] });
    expect(tagRanges(state)).toEqual([]);
    state = state.update({ effects: setNumbersAreTags.of(true) }).state;
    expect(tagRanges(state).map((t) => t.tag)).toEqual(["#2026"]);
    state = state.update({ effects: setNumbersAreTags.of(false) }).state;
    expect(tagRanges(state)).toEqual([]);
  });
});
