import { describe, expect, it } from "vitest";
import { type Extension, EditorState, RangeSet } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { buildDecorations, blockRevealField } from "./decorations";
import { plainTextMode, setPlainTextMode } from "./plainTextMode";
import { editModeField } from "./editModeField";

interface Deco {
  from: number;
  to: number;
  widget: string | null;
  cls: string | null;
  style: string | null;
  checked: boolean | null;
  label: string | undefined;
  url: string | undefined;
}

// `editMode` left undefined omits the field entirely, matching every
// pre-existing call site here: buildDecorations then falls back to its own
// "unwired" default (true), so those callers keep exercising reveal driven
// purely by caret position, exactly as before editModeField existed.
function decorationsFor(doc: string, caret: number, plain = false, editMode?: boolean): Deco[] {
  const extensions: Extension[] = [markdown({ extensions: GFM }), plainTextMode];
  if (editMode !== undefined) {
    extensions.push(editModeField.init(() => editMode));
  }
  let state = EditorState.create({
    doc,
    selection: { anchor: caret },
    extensions,
  });
  if (plain) {
    state = state.update({ effects: setPlainTextMode.of(true) }).state;
  }
  const out: Deco[] = [];
  buildDecorations(state).between(0, doc.length, (from, to, value) => {
    const spec = value.spec as {
      widget?: { checked?: boolean; label?: string; url?: string; alt?: string; src?: string };
      class?: string;
      attributes?: { style?: string };
    };
    out.push({
      from,
      to,
      widget: spec.widget ? spec.widget.constructor.name : null,
      cls: spec.class ?? null,
      style: spec.attributes?.style ?? null,
      checked: spec.widget?.checked ?? null,
      label: spec.widget?.label ?? spec.widget?.alt,
      url: spec.widget?.url ?? spec.widget?.src,
    });
  });
  return out;
}

function widgets(decos: Deco[], name: string): Deco[] {
  return decos.filter((d) => d.widget === name);
}

describe("unordered list marker collapse", () => {
  it.each(["-", "*", "+"])(
    "given a %s item and the caret on another line, when decorated, then the marker collapses to a bullet",
    (bullet) => {
      const doc = `plain\n${bullet} apple`;
      const decos = decorationsFor(doc, 0);
      expect(widgets(decos, "BulletWidget")).toEqual([
        { from: 6, to: 8, widget: "BulletWidget", cls: null, style: null, checked: null },
      ]);
    },
  );

  it("given the caret at the start of the marker, when decorated, then the raw marker shows", () => {
    expect(widgets(decorationsFor("- apple", 0), "BulletWidget")).toEqual([]);
  });

  it("given the caret at the boundary just after the marker's space, when decorated, then the raw marker still shows", () => {
    expect(widgets(decorationsFor("- apple", 2), "BulletWidget")).toEqual([]);
  });

  it("given the caret one character past the marker, when decorated, then the marker is collapsed again", () => {
    expect(widgets(decorationsFor("- apple", 3), "BulletWidget")).toHaveLength(1);
  });

  it("given the caret at the end of the item's text, when decorated, then the marker stays collapsed", () => {
    expect(widgets(decorationsFor("- apple", 7), "BulletWidget")).toHaveLength(1);
  });

  it("given an indented item, when decorated, then its leading whitespace collapses together with the marker", () => {
    const doc = "- top\n\t- nested";
    const decos = widgets(decorationsFor(doc, doc.length), "BulletWidget");
    expect(decos.map((d) => [d.from, d.to])).toEqual([
      [0, 2],
      [6, 9],
    ]);
  });

  it("given the caret inside the indentation before the marker, when decorated, then the whole line reveals as raw source", () => {
    for (const caret of [6, 7]) {
      const decos = widgets(decorationsFor("- top\n  - nested", caret), "BulletWidget");
      expect(decos.map((d) => d.from)).toEqual([0]);
    }
  });

  it("given the caret one character past an indented marker's space, when decorated, then the indented marker collapses again", () => {
    const doc = "- top\n  - nested";
    expect(widgets(decorationsFor(doc, 10), "BulletWidget").map((d) => d.from)).toEqual([0]);
    expect(widgets(decorationsFor(doc, 11), "BulletWidget").map((d) => d.from)).toEqual([0, 6]);
  });
});

describe("ordered list marker collapse", () => {
  it("given 1. / 1. / 1. with the caret elsewhere, when decorated, then the markers collapse to numbers 1, 2, 3", () => {
    const doc = "1. a\n1. b\n1. c\n\nend";
    const decos = decorationsFor(doc, doc.length);
    expect(widgets(decos, "OrderedMarkerWidget")).toHaveLength(3);
    const numbers = decos
      .filter((d) => d.widget === "OrderedMarkerWidget")
      .map((d) => d.from);
    expect(numbers).toEqual([0, 5, 10]);
  });

  it("given the caret in the marker of the second item, when decorated, then only that item's raw marker shows", () => {
    const doc = "1. a\n1. b\n1. c";
    const decos = widgets(decorationsFor(doc, 6), "OrderedMarkerWidget");
    expect(decos.map((d) => d.from)).toEqual([0, 10]);
  });

  it("given an ordered item, when decorated, then the marker span covers digits, dot and space", () => {
    const decos = widgets(decorationsFor("x\n\n12. twelve", 0), "OrderedMarkerWidget");
    expect(decos.map((d) => [d.from, d.to])).toEqual([[3, 7]]);
  });
});

describe("plain-text mode", () => {
  it("given plain-text mode, when decorated, then there are no decorations at all", () => {
    const doc = "- a\n1. b\n\n- c";
    expect(decorationsFor(doc, 0, true)).toEqual([]);
    expect(decorationsFor(doc, doc.length, true)).toEqual([]);
  });
});

// Reading mode has no real cursor position at all (BEHAVIOR_SPEC.md §4), but
// main.ts's loadDocumentIntoEditor always resets the caret to { anchor: 0 }
// on load regardless - including for an existing QuKi opened straight into
// reading mode. Without editModeField gating it, that default position gets
// mistaken for the user genuinely editing there, so whatever sits at
// document position 0 (most commonly a first-line heading, but nothing
// about the bug is heading-specific) renders revealed even though nobody is
// actually positioned there.
describe("reveal requires a real edit-mode caret, not just wherever it defaults to", () => {
  it("given a first-line heading and edit mode off, when decorated, then the marker stays collapsed even with the caret sitting inside it", () => {
    const decos = decorationsFor("# test", 0, false, false);
    expect(hiddenRanges(decos)).toEqual([[0, 2]]);
    expect(byClass(decos, "cm-quki-heading cm-quki-heading-1")).toHaveLength(1);
  });

  it("given the same first-line heading and edit mode on, when decorated, then the caret at that same position reveals the marker as before", () => {
    const decos = decorationsFor("# test", 0, false, true);
    expect(hiddenRanges(decos)).toEqual([]);
  });

  it("given a first-line bold run and edit mode off, when decorated, then its marks stay collapsed - the bug is not heading-specific", () => {
    const decos = decorationsFor("**bold** rest", 0, false, false);
    expect(hiddenRanges(decos)).toEqual([[0, 2], [6, 8]]);
    expect(byClass(decos, "cm-quki-strong")).toHaveLength(1);
  });

  it("given a first-line bold run and edit mode on, when decorated, then the caret at that same position reveals its marks as before", () => {
    const decos = decorationsFor("**bold** rest", 0, false, true);
    expect(hiddenRanges(decos)).toEqual([]);
  });

  it("given a first-line list item and edit mode off, when decorated, then its marker still collapses to a widget", () => {
    const decos = decorationsFor("- apple", 0, false, false);
    expect(widgets(decos, "BulletWidget")).toHaveLength(1);
  });

  it("given edit mode off and the caret on the blank line between them, when decorated, then a checkbox and an image still render as their normal widgets", () => {
    const doc = "- [x] done\n\n![alt](img.png)";
    const decos = decorationsFor(doc, doc.indexOf("\n\n") + 1, false, false);
    expect(widgets(decos, "CheckboxWidget")).toHaveLength(1);
    expect(widgets(decos, "ImageWidget")).toHaveLength(1);
  });

  it("given no edit-mode field is wired in at all, when decorated, then reveal still follows the caret directly - unaffected pre-existing callers", () => {
    expect(hiddenRanges(decorationsFor("# test", 0))).toEqual([]);
  });
});

describe("image in a subfolder of media/", () => {
  it("given an image linked from media/photos/, when decorated, then its widget asks the resolver for that exact nested path", () => {
    const doc = "text\n\n![cat](media/photos/cat.png)";
    const state = EditorState.create({ doc, selection: { anchor: 0 }, extensions: [markdown({ extensions: GFM }), plainTextMode] });
    const sources: string[] = [];
    buildDecorations(state).between(0, doc.length, (_from, _to, value) => {
      const widget = (value.spec as { widget?: { src?: string } }).widget;
      if (widget?.src !== undefined) sources.push(widget.src);
    });
    expect(sources).toEqual(["media/photos/cat.png"]);
  });
});

function byClass(decos: Deco[], cls: string): Deco[] {
  return decos.filter((d) => d.cls === cls);
}

function hiddenRanges(decos: Deco[]): [number, number][] {
  return decos
    .filter((d) => d.widget === null && d.cls === null && d.from < d.to)
    .map((d) => [d.from, d.to]);
}

describe("blockquote marker collapse", () => {
  it("given a quote line and the caret elsewhere, when decorated, then the marker is hidden", () => {
    const decos = decorationsFor("plain\n\n> quoted", 0);
    expect(hiddenRanges(decos)).toEqual([[7, 9]]);
  });

  it("given the caret in the marker, when decorated, then the raw marker shows and the line has no quote bar", () => {
    const decos = decorationsFor("> quoted", 0);
    expect(hiddenRanges(decos)).toEqual([]);
    expect(byClass(decos, "cm-quki-quote")).toEqual([]);
  });

  it("given the caret at the boundary just after the marker's space, when decorated, then the raw marker still shows", () => {
    expect(hiddenRanges(decorationsFor("> quoted", 2))).toEqual([]);
  });

  it("given the caret one character into the content, when decorated, then the marker is hidden again", () => {
    expect(hiddenRanges(decorationsFor("> quoted", 3))).toEqual([[0, 2]]);
  });

  it("given a collapsed quote line, when decorated, then the content is muted and the line carries the quote bar", () => {
    const decos = decorationsFor("plain\n\n> quoted", 0);
    expect(byClass(decos, "cm-quki-quote-text")).toEqual([
      expect.objectContaining({ from: 9, to: 15 }),
    ]);
    const bar = byClass(decos, "cm-quki-quote");
    expect(bar).toHaveLength(1);
    expect(bar[0].from).toBe(7);
  });

  it("given the caret in the marker, when decorated, then the content stays muted", () => {
    const decos = decorationsFor("> quoted", 1);
    expect(byClass(decos, "cm-quki-quote-text")).toEqual([
      expect.objectContaining({ from: 2, to: 8 }),
    ]);
  });

  it("given a bare > line with no content, when decorated, then the marker hides and no content style is added", () => {
    const decos = decorationsFor("plain\n\n>", 0);
    expect(hiddenRanges(decos)).toEqual([[7, 8]]);
    expect(byClass(decos, "cm-quki-quote-text")).toEqual([]);
  });

  it("given a quote spanning several lines, when the caret is in one, then only that line's marker shows", () => {
    const decos = decorationsFor("> a\n> b\n> c", 5);
    expect(hiddenRanges(decos)).toEqual([
      [0, 2],
      [8, 10],
    ]);
    expect(byClass(decos, "cm-quki-quote").map((d) => d.from)).toEqual([0, 8]);
  });

  it("given a nested quote, when collapsed, then one bar per level is drawn and the whole marker hides", () => {
    const decos = decorationsFor("plain\n\n> > deep", 0);
    expect(hiddenRanges(decos)).toEqual([[7, 11]]);
    const [bar] = byClass(decos, "cm-quki-quote");
    expect(bar.style).toContain("padding-left:2em");
    expect(bar.style?.match(/linear-gradient/g)).toHaveLength(2);
  });

  it("given a single-level quote, when collapsed, then the bar is one gradient and the content is indented 1em", () => {
    const [bar] = byClass(decorationsFor("plain\n\n> q", 0), "cm-quki-quote");
    expect(bar.style).toContain("padding-left:1em");
    expect(bar.style?.match(/linear-gradient/g)).toHaveLength(1);
  });

  it("given a lazy continuation line, when decorated, then that line is not styled as a quote", () => {
    const decos = decorationsFor("> a\nlazy", 8);
    expect(byClass(decos, "cm-quki-quote-text").every((d) => d.to <= 3)).toBe(true);
  });

  it("given plain-text mode, when decorated, then quote lines get no decorations", () => {
    expect(decorationsFor("> a\n> > b", 0, true)).toEqual([]);
  });
});

describe("task checkbox collapse", () => {
  it("given an unchecked task and the caret elsewhere, when decorated, then the marker collapses to an unchecked checkbox", () => {
    const [box] = widgets(decorationsFor("plain\n- [ ] milk", 0), "CheckboxWidget");
    expect(box).toEqual(expect.objectContaining({ from: 6, to: 12, checked: false }));
  });

  it.each(["x", "X"])("given a - [%s] task, when decorated, then the checkbox is checked", (mark) => {
    const [box] = widgets(decorationsFor(`plain\n- [${mark}] milk`, 0), "CheckboxWidget");
    expect(box.checked).toBe(true);
  });

  it("given a task, when decorated, then no bullet is drawn for it", () => {
    const decos = decorationsFor("plain\n- [ ] milk", 0);
    expect(widgets(decos, "BulletWidget")).toEqual([]);
  });

  it("given the caret inside the marker, when decorated, then the raw marker shows and no checkbox is drawn", () => {
    expect(widgets(decorationsFor("- [ ] milk", 3), "CheckboxWidget")).toEqual([]);
  });

  it("given the caret at the boundary just after the marker's space, when decorated, then the raw marker still shows", () => {
    expect(widgets(decorationsFor("- [ ] milk", 6), "CheckboxWidget")).toEqual([]);
  });

  it("given the caret one character into the text, when decorated, then the checkbox is collapsed again", () => {
    expect(widgets(decorationsFor("- [ ] milk", 7), "CheckboxWidget")).toHaveLength(1);
  });

  it("given a nested task, when decorated, then its leading whitespace collapses together with the checkbox", () => {
    const doc = "- top\n\t- [ ] sub";
    const [box] = widgets(decorationsFor(doc, doc.length), "CheckboxWidget");
    expect([box.from, box.to]).toEqual([6, 13]);
  });

  it("given a checked task, when decorated, then its content is struck through", () => {
    const decos = decorationsFor("plain\n- [x] milk", 0);
    expect(byClass(decos, "cm-quki-checked-text")).toEqual([
      expect.objectContaining({ from: 12, to: 16 }),
    ]);
  });

  it("given a checked task with the caret in its marker, when decorated, then the content stays struck through", () => {
    const decos = decorationsFor("- [x] milk", 1);
    expect(byClass(decos, "cm-quki-checked-text")).toEqual([
      expect.objectContaining({ from: 6, to: 10 }),
    ]);
  });

  it("given an unchecked task, when decorated, then its content is not struck through", () => {
    expect(byClass(decorationsFor("plain\n- [ ] milk", 0), "cm-quki-checked-text")).toEqual([]);
  });

  it("given a checked task with no content, when decorated, then there is nothing to strike through", () => {
    expect(byClass(decorationsFor("plain\n- [x] ", 0), "cm-quki-checked-text")).toEqual([]);
  });

  it("given * [ ] text, when decorated, then it is a bullet, not a checkbox", () => {
    const decos = decorationsFor("plain\n* [ ] milk", 0);
    expect(widgets(decos, "CheckboxWidget")).toEqual([]);
    expect(widgets(decos, "BulletWidget")).toHaveLength(1);
  });

  it("given plain-text mode, when decorated, then tasks get no decorations", () => {
    expect(decorationsFor("- [x] a\n- [ ] b", 0, true)).toEqual([]);
  });
});

function listLines(decos: Deco[]): Deco[] {
  return byClass(decos, "cm-quki-list-line");
}

// Content starts at CodeMirror's 6px line inset + 1em per depth level + the
// 1.5em marker gutter; the first row is pulled back left by that gutter.
// contentX is where the content starts at the 16px text size.
function listStyle(contentX: number): string {
  return `padding-left:calc(6px + ${(contentX - 6) / 16}em);text-indent:-1.5em`;
}

describe("list item layout indentation", () => {
  it.each([
    ["bullet", "- a"],
    ["ordered", "1. a"],
    ["task", "- [ ] a"],
  ])("given a %s item at depth 0, when collapsed, then its line hangs its wrapped rows under the content", (_kind, item) => {
    const decos = listLines(decorationsFor(`plain\n\n${item}`, 0));
    expect(decos).toEqual([expect.objectContaining({ from: 7, style: listStyle(30) })]);
  });

  it.each([
    ["a tab", "\t", 46],
    ["two spaces", "  ", 46],
    ["four spaces", "    ", 62],
    ["three spaces", "   ", 46],
    ["one space", " ", 30],
  ])("given an item indented with %s under a parent, when collapsed, then its content starts at the depth's indentation", (_name, ws, contentX) => {
    const doc = `- top\n${ws}- nested`;
    const decos = listLines(decorationsFor(doc, 0)).filter((d) => d.from === 6);
    expect(decos).toEqual([expect.objectContaining({ style: listStyle(contentX) })]);
  });

  it("given a nested ordered item and a nested task, when collapsed, then each is indented to its own depth", () => {
    const doc = "1. top\n\t1. sub\n- [ ] t\n\t\t- [x] deep";
    const contentXByLine = new Map(listLines(decorationsFor(doc, doc.length)).map((d) => [d.from, d.style]));
    expect(contentXByLine.get(0)).toBe(listStyle(30));
    expect(contentXByLine.get(7)).toBe(listStyle(46));
    expect(contentXByLine.get(15)).toBe(listStyle(30));
  });

  it("given a collapsed indented item, when decorated, then its leading whitespace is hidden by the same replacement that draws the marker", () => {
    const doc = "- top\n\t- nested";
    const hidden = decorationsFor(doc, doc.length).filter((d) => d.from === 6);
    expect(hidden.map((d) => [d.from, d.to, d.widget])).toEqual(
      expect.arrayContaining([[6, 9, "BulletWidget"]]),
    );
    expect(hiddenRanges(decorationsFor(doc, doc.length))).toEqual([]);
  });

  it("given the caret in an indented item's marker span, when decorated, then that line shows raw source with no layout indentation", () => {
    const doc = "- top\n  - nested\n  - other";
    const decos = decorationsFor(doc, 7);
    expect(widgets(decos, "BulletWidget").map((d) => d.from)).toEqual([0, 17]);
    expect(listLines(decos).map((d) => d.from)).toEqual([0, 17]);
  });

  it("given a revealed line between two lines at the same depth, when decorated, then the neighbours keep their indentation", () => {
    const doc = "- a\n  - b\n  - c\n  - d";
    const decos = decorationsFor(doc, doc.indexOf("- c") + 1);
    const lines = listLines(decos);
    expect(lines.map((d) => [d.from, d.style])).toEqual([
      [0, listStyle(30)],
      [4, listStyle(46)],
      [16, listStyle(46)],
    ]);
  });

  it("given a revealed task, when decorated, then its raw source shows and no checkbox or layout indentation is drawn", () => {
    const doc = "- top\n\t- [ ] sub";
    const decos = decorationsFor(doc, 8);
    expect(widgets(decos, "CheckboxWidget")).toEqual([]);
    expect(listLines(decos).map((d) => d.from)).toEqual([0]);
  });

  it("given non-list lines beside a list item, when decorated, then none of them receives the marker gutter", () => {
    const doc = "# head\n- a\nplain\n> quote";
    const decos = decorationsFor(doc, doc.length);
    expect(listLines(decos).map((d) => d.from)).toEqual([7]);
  });

  it("given a quote line beside a list item, when decorated, then the quote keeps its own indentation and gets no list layout", () => {
    const doc = "- a\n\n> q";
    const decos = decorationsFor(doc, doc.length);
    expect(listLines(decos).map((d) => d.from)).toEqual([0]);
    const [bar] = byClass(decos, "cm-quki-quote");
    expect(bar.from).toBe(5);
    expect(bar.style).toContain("padding-left:1em");
    expect(bar.style).not.toContain("text-indent");
  });

  it("given a list item quoted or nested inside a quote, when decorated, then it stays raw text with no list layout", () => {
    const decos = decorationsFor("> - a\n> > - b", 0);
    expect(listLines(decos)).toEqual([]);
  });

  it("given plain-text mode, when decorated, then no line receives layout indentation", () => {
    expect(listLines(decorationsFor("- a\n\t- b", 0, true))).toEqual([]);
  });
});

describe("an empty list item with the caret after its marker", () => {
  it.each([
    ["bullet", "- top\n\t- ", "BulletWidget"],
    ["task", "- [ ] top\n\t- [ ] ", "CheckboxWidget"],
    ["ordered", "1. top\n\t2. ", "OrderedMarkerWidget"],
  ])("given a new empty indented %s item, when decorated, then it is drawn collapsed at its depth's indentation", (_kind, doc, widget) => {
    const decos = decorationsFor(doc, doc.length);
    const lineFrom = doc.lastIndexOf("\n") + 1;
    expect(widgets(decos, widget).map((d) => [d.from, d.to])).toContainEqual([lineFrom, doc.length]);
    expect(listLines(decos).filter((d) => d.from === lineFrom)).toEqual([
      expect.objectContaining({ style: listStyle(46) }),
    ]);
    expect(hangLines(decos)).not.toContain(lineFrom);
  });

  it("given a new empty item at depth 0, when decorated, then it is drawn collapsed too", () => {
    const doc = "- a\n- ";
    expect(widgets(decorationsFor(doc, doc.length), "BulletWidget").map((d) => d.from)).toEqual([0, 4]);
  });

  it("given the caret at the start of an empty item, when decorated, then its raw marker shows", () => {
    const doc = "- top\n\t- ";
    const decos = decorationsFor(doc, 6);
    expect(widgets(decos, "BulletWidget").map((d) => d.from)).toEqual([0]);
  });

  it("given the caret inside an empty task's marker, when decorated, then its raw marker shows", () => {
    const doc = "- [ ] ";
    expect(widgets(decorationsFor(doc, 3), "CheckboxWidget")).toEqual([]);
  });
});

function hangLines(decos: Deco[]): number[] {
  return byClass(decos, "cm-quki-hang").map((d) => d.from);
}

describe("raw list-style lines hang their wrapped rows", () => {
  it("given the caret in a top-level item's marker, when decorated, then the raw line is marked to hang and is not also given the collapsed layout", () => {
    const doc = "- a\n- b";
    const decos = decorationsFor(doc, 1);
    expect(hangLines(decos)).toEqual([0]);
    expect(listLines(decos).map((d) => d.from)).toEqual([4]);
  });

  it.each([
    ["nested bullet", "- top\n\t- nested", 8, 6],
    ["ordered", "1. a\n2. b", 1, 0],
    ["two-digit ordered", "10. a\n\nx", 1, 0],
    ["task", "- [ ] a\n- b", 1, 0],
  ])("given the caret in a revealed %s item's marker, when decorated, then that line is marked to hang", (_name, doc, caret, lineFrom) => {
    expect(hangLines(decorationsFor(doc, caret))).toContain(lineFrom);
  });

  it("given a line that looks like a list item but the parser did not make one, when decorated, then it is marked to hang", () => {
    const doc = "- blah\n        - jdjd djdid\n- x";
    const decos = decorationsFor(doc, doc.length);
    expect(hangLines(decos)).toEqual([7]);
    expect(listLines(decos).map((d) => d.from)).toEqual([0, doc.indexOf("- x")]);
  });

  it("given collapsed items, when decorated, then none is marked to hang", () => {
    const doc = "plain\n- a\n\t- b\n1. c\n- [ ] d";
    expect(hangLines(decorationsFor(doc, 0))).toEqual([]);
  });

  it("given a line whose text only resembles a marker, when decorated, then it is not marked to hang", () => {
    const doc = "-x\n1.x\ntext - more\n> - q\n# - h";
    expect(hangLines(decorationsFor(doc, 0))).toEqual([]);
  });

  it("given a collapsed horizontal rule that looks like a bullet run, when decorated, then it is not marked to hang", () => {
    const doc = "text\n\n- - -\n\nmore";
    expect(hangLines(decorationsFor(doc, 0))).toEqual([]);
  });

  it("given plain-text mode, when decorated, then no line is marked to hang", () => {
    expect(hangLines(decorationsFor("- a\n        - b\n1. c", 0, true))).toEqual([]);
  });

  it("given a marked line, then the mark carries no inline style of its own (the measured offset is applied at layout time)", () => {
    const [deco] = byClass(decorationsFor("- a", 1), "cm-quki-hang");
    expect(deco.style).toBeNull();
  });
});

describe("bare autolinks", () => {
  it("given a bare http(s) URL and the caret elsewhere, when decorated, then it becomes a link widget with the matched text as its href", () => {
    const doc = "plain\nvisit http://example.com now";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.from).toBe(12);
    expect(link.to).toBe(30);
    expect(link.label).toBe("http://example.com");
    expect(link.url).toBe("http://example.com");
  });

  it("given a bare https URL, when decorated, then the href is unchanged from the matched text", () => {
    const doc = "plain\nvisit https://example.com now";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.url).toBe("https://example.com");
  });

  it("given a bare www. URL, when decorated, then http:// is prepended to the href but not the label", () => {
    const doc = "plain\nvisit www.example.com now";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.label).toBe("www.example.com");
    expect(link.url).toBe("http://www.example.com");
  });

  it("given a bare email address, when decorated, then mailto: is prepended to the href but not the label", () => {
    const doc = "plain\nemail me foo@bar.com please";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.label).toBe("foo@bar.com");
    expect(link.url).toBe("mailto:foo@bar.com");
  });

  it("given a mailto: autolink, when decorated, then its href is used as-is with no double prefix", () => {
    const doc = "plain\nmailto:foo@bar.com";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.url).toBe("mailto:foo@bar.com");
  });

  it("given an xmpp: autolink, when decorated, then its href is used as-is with no double prefix", () => {
    const doc = "plain\nxmpp:foo@bar.com";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.url).toBe("xmpp:foo@bar.com");
  });

  it("given the caret inside the autolink, when decorated, then it stays plain editable text with no widget", () => {
    const doc = "visit http://example.com now";
    const inside = doc.indexOf("example");
    expect(widgets(decorationsFor(doc, inside), "LinkWidget")).toEqual([]);
  });

  it("given the caret one character outside the autolink's span on either side, when decorated, then the widget is drawn", () => {
    const doc = "visit http://example.com now";
    const start = doc.indexOf("http://");
    const end = start + "http://example.com".length;
    expect(widgets(decorationsFor(doc, start - 1), "LinkWidget")).toHaveLength(1);
    expect(widgets(decorationsFor(doc, end + 1), "LinkWidget")).toHaveLength(1);
  });

  it("given a bracketed link whose label contains what looks like a bare URL, when decorated, then only the outer Link widget is drawn, not a second nested one", () => {
    const doc = "plain\n[see https://example.com here](http://target.com)";
    const decos = decorationsFor(doc, 0);
    expect(widgets(decos, "LinkWidget")).toHaveLength(1);
    const [link] = widgets(decos, "LinkWidget");
    expect(link.label).toBe("see https://example.com here");
  });
});

describe("link destination with a URL in the label (issue #440)", () => {
  it("given a link whose label contains a bare URL, when decorated, then the href is the link's own destination", () => {
    const doc = "plain\n[see http://example.com for more](https://real.example.org)";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.label).toBe("see http://example.com for more");
    expect(link.url).toBe("https://real.example.org");
  });

  it("given a link whose label contains a bare email address, when decorated, then the href is the link's own destination", () => {
    const doc = "plain\n[mail foo@bar.com](https://real.example.org)";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.url).toBe("https://real.example.org");
  });

  it("given a link on a heading line whose label contains a bare URL, when decorated, then the href is the link's own destination", () => {
    const doc = "plain\n# [see www.example.com](https://real.example.org)";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.url).toBe("https://real.example.org");
  });

  it("given an image whose alt text contains a bare URL, when decorated, then its source is the image's own destination", () => {
    const doc = "plain\n![from http://example.com](https://real.example.org/p.png)";
    const [image] = widgets(decorationsFor(doc, 0), "ImageWidget");
    expect(image.label).toBe("from http://example.com");
    expect(image.url).toBe("https://real.example.org/p.png");
  });

  it("given an angle-bracket autolink, when decorated, then the href is its URL", () => {
    const doc = "plain\n<https://auto.example.org>";
    const [link] = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(link.url).toBe("https://auto.example.org");
  });

  it("given a reference-style link with no destination of its own, when decorated, then a URL in its label is not used as the href", () => {
    const doc = "plain\n[see http://example.com][ref]\n\n[ref]: https://real.example.org";
    const links = widgets(decorationsFor(doc, 0), "LinkWidget");
    expect(links.map((l) => l.url)).not.toContain("http://example.com");
  });
});

describe("inline code under a selection", () => {
  const doc = "ab `code span` cd\nend";
  const chipStart = doc.indexOf("code span");
  const chipEnd = chipStart + "code span".length;

  function marks(anchor: number, head: number, cls: string): Array<[number, number]> {
    const state = EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [markdown({ extensions: GFM }), plainTextMode],
    });
    const out: Array<[number, number]> = [];
    buildDecorations(state).between(0, doc.length, (from, to, value) => {
      const classes = ((value.spec as { class?: string }).class ?? "").split(" ");
      if (classes.includes(cls)) out.push([from, to]);
    });
    return out;
  }

  it("given a selection running across a collapsed code span, when decorated, then the whole span text is marked selected", () => {
    expect(marks(0, doc.length, "cm-quki-code-selected")).toEqual([[chipStart, chipEnd]]);
  });

  it("given a selection anchored outside a collapsed code span and ending inside it, when decorated, then only the covered part is marked selected", () => {
    expect(marks(0, chipStart + 3, "cm-quki-code-selected")).toEqual([[chipStart, chipStart + 3]]);
    expect(marks(doc.length, chipStart + 5, "cm-quki-code-selected")).toEqual([[chipStart + 5, chipEnd]]);
  });

  it("given a backwards selection across the span, when decorated, then the span text is marked selected", () => {
    expect(marks(doc.length, 0, "cm-quki-code-selected")).toEqual([[chipStart, chipEnd]]);
  });

  it("given a selection that only touches the backticks, when decorated, then nothing inside the span is marked selected", () => {
    expect(marks(0, chipStart, "cm-quki-code-selected")).toEqual([]);
  });

  it("given a selection anchored inside the span, when decorated, then the span is revealed as raw source and nothing is marked selected", () => {
    expect(marks(chipStart + 3, doc.length, "cm-quki-code")).toEqual([]);
    expect(marks(chipStart + 3, doc.length, "cm-quki-code-selected")).toEqual([]);
  });

  it("given no selected range, when decorated, then nothing is marked selected", () => {
    expect(marks(doc.length, doc.length, "cm-quki-code-selected")).toEqual([]);
  });

  it("given a selection reaching a span's edges, when decorated, then only the edges it reaches are flagged", () => {
    expect(marks(0, doc.length, "cm-quki-code-selected-start")).toEqual([[chipStart, chipEnd]]);
    expect(marks(0, doc.length, "cm-quki-code-selected-end")).toEqual([[chipStart, chipEnd]]);
    expect(marks(0, chipStart + 3, "cm-quki-code-selected-start")).toEqual([[chipStart, chipStart + 3]]);
    expect(marks(0, chipStart + 3, "cm-quki-code-selected-end")).toEqual([]);
    expect(marks(doc.length, chipStart + 5, "cm-quki-code-selected-start")).toEqual([]);
    expect(marks(doc.length, chipStart + 5, "cm-quki-code-selected-end")).toEqual([[chipStart + 5, chipEnd]]);
  });

  it("given a selection across the span, when decorated, then the span keeps its own code mark", () => {
    expect(marks(0, doc.length, "cm-quki-code")).toEqual([[chipStart, chipEnd]]);
  });
});

describe("GFM table collapse", () => {
  const doc = "plain\n\n| A | B |\n|---|---|\n| 1 | 2 |";
  const tableStart = doc.indexOf("| A");
  const tableEnd = doc.length;

  it("given a table and the caret elsewhere, when decorated, then it collapses to one table widget spanning the whole table", () => {
    const decos = widgets(decorationsFor(doc, 0), "TableWidget");
    expect(decos).toEqual([expect.objectContaining({ from: tableStart, to: tableEnd })]);
  });

  it("given the caret at the very start of the table, when decorated, then it reveals as raw source", () => {
    expect(widgets(decorationsFor(doc, tableStart), "TableWidget")).toEqual([]);
  });

  it("given the caret inside a body cell, when decorated, then the whole table reveals, not just that cell", () => {
    const insideCell = doc.indexOf("| 1 | 2 |") + 2;
    expect(widgets(decorationsFor(doc, insideCell), "TableWidget")).toEqual([]);
  });

  it("given the caret one character past the table's last character, when decorated, then it still reveals (rule 2's inclusive end)", () => {
    expect(widgets(decorationsFor(doc, tableEnd), "TableWidget")).toEqual([]);
  });

  it("given the caret one character past that boundary, when decorated, then the table is collapsed again", () => {
    // A blank line, not just a newline, before "end": GFM's table leaf parser
    // otherwise absorbs an immediately-following non-blank line as another
    // row (verified directly against @lezer/markdown's Table extension),
    // which would move the table's own end past this test's boundary.
    const beyond = `${doc}\n\nend`;
    expect(widgets(decorationsFor(beyond, tableEnd + 1), "TableWidget")).toHaveLength(1);
  });

  it("given a selection anchored outside the table with its head inside it, when decorated, then the table stays collapsed (rule 5: anchor, not head)", () => {
    const state = EditorState.create({
      doc,
      selection: { anchor: 0, head: tableStart + 5 },
      extensions: [markdown({ extensions: GFM }), plainTextMode],
    });
    const found: string[] = [];
    buildDecorations(state).between(0, doc.length, (_from, _to, value) => {
      const widget = (value.spec as { widget?: { constructor: { name: string } } }).widget;
      if (widget) found.push(widget.constructor.name);
    });
    expect(found).toContain("TableWidget");
  });

  it("given a selection anchored inside the table with its head outside it, when decorated, then the table reveals raw (rule 5: anchor, not head)", () => {
    const state = EditorState.create({
      doc,
      selection: { anchor: tableStart + 5, head: doc.length },
      extensions: [markdown({ extensions: GFM }), plainTextMode],
    });
    const found: string[] = [];
    buildDecorations(state).between(0, doc.length, (_from, _to, value) => {
      const widget = (value.spec as { widget?: { constructor: { name: string } } }).widget;
      if (widget) found.push(widget.constructor.name);
    });
    expect(found).not.toContain("TableWidget");
  });

  it("given plain-text mode, when decorated, then the table gets no widget at all", () => {
    expect(widgets(decorationsFor(doc, 0, true), "TableWidget")).toEqual([]);
  });
});

// @lezer/markdown's GFM Table extension absorbs an immediately-following
// non-blank line as a bogus extra row (see tableModel.ts's comment); a table
// right before ordinary paragraph text, with no blank line between them, is
// an ordinary case and must not corrupt or hide that paragraph.
describe("a table immediately followed by non-table text (no blank line)", () => {
  const doc = "plain\n\n| A | B |\n|---|---|\n| 1 | 2 |\nAfter.\nMore text after.";
  const tableStart = doc.indexOf("| A");
  const lastRowEnd = doc.indexOf("| 1 | 2 |") + "| 1 | 2 |".length;

  it("given the caret elsewhere, when decorated, then the table widget covers only the real table, not the following text", () => {
    const [tableWidget] = widgets(decorationsFor(doc, 0), "TableWidget");
    expect(tableWidget).toEqual(expect.objectContaining({ from: tableStart, to: lastRowEnd }));
  });

  it("given the caret elsewhere, when decorated, then nothing replaces or hides the following paragraph text", () => {
    const decos = decorationsFor(doc, 0);
    const touchingTail = decos.filter((d) => d.to > lastRowEnd);
    expect(touchingTail).toEqual([]);
  });

  it("given the caret inside the following paragraph, when decorated, then the table still collapses normally - that text was never part of it", () => {
    const insideAfter = doc.indexOf("After.") + 2;
    expect(widgets(decorationsFor(doc, insideAfter), "TableWidget")).toHaveLength(1);
  });
});

describe("backslash escape collapse", () => {
  it("given an escaped asterisk and the caret elsewhere, when decorated, then only the backslash is hidden", () => {
    const doc = "plain\n\\*not italic\\*";
    const decos = decorationsFor(doc, 0);
    expect(hiddenRanges(decos)).toEqual([
      [6, 7],
      [18, 19],
    ]);
  });

  it("given an escaped asterisk, when decorated, then no italic styling is applied", () => {
    const doc = "\\*not italic\\*";
    const decos = decorationsFor(doc, 0);
    expect(byClass(decos, "cm-quki-em")).toEqual([]);
    expect(byClass(decos, "cm-quki-strong")).toEqual([]);
  });

  it("given the caret on the backslash itself, when decorated, then the raw backslash shows", () => {
    const doc = "\\*x";
    expect(hiddenRanges(decorationsFor(doc, 0))).toEqual([]);
  });

  it("given the caret right after the escaped character, when decorated, then the raw backslash still shows (whole 2-char span reveals)", () => {
    const doc = "\\*x";
    expect(hiddenRanges(decorationsFor(doc, 2))).toEqual([]);
  });

  it("given the caret one character past the escape, when decorated, then the backslash hides again", () => {
    const doc = "\\*x";
    expect(hiddenRanges(decorationsFor(doc, 3))).toEqual([[0, 1]]);
  });

  it("given a backslash before a letter, when decorated, then nothing is hidden - it is not an escape", () => {
    const doc = "\\a text";
    expect(hiddenRanges(decorationsFor(doc, doc.length))).toEqual([]);
  });

  it("given an escape nested inside bold, when the caret is elsewhere, then both the bold marks and the escape's backslash are hidden", () => {
    const doc = "plain\n\n**bold \\* text**";
    const decos = decorationsFor(doc, 0);
    const boldStart = doc.indexOf("**");
    const boldEnd = doc.lastIndexOf("**");
    const backslash = doc.indexOf("\\");
    expect(hiddenRanges(decos)).toEqual(
      expect.arrayContaining([[boldStart, boldStart + 2], [boldEnd, boldEnd + 2], [backslash, backslash + 1]]),
    );
  });

  it("given an escape nested inside bold, when the caret sits inside the bold span, then the whole span reveals raw, backslash included", () => {
    const doc = "**bold \\* text**";
    const decos = decorationsFor(doc, doc.indexOf("bold"));
    expect(hiddenRanges(decos)).toEqual([]);
  });

  it("given plain-text mode, when decorated, then an escape gets no decoration at all", () => {
    expect(decorationsFor("\\*x", 0, true)).toEqual([]);
  });

  it.each(["\\# foo", "\\- item", "\\> quote"])(
    "given %j and the caret elsewhere, when decorated, then only the backslash is hidden - no heading, bullet or quote rendering",
    (doc) => {
      const decos = decorationsFor(`plain\n${doc}`, 0);
      expect(decos).toEqual([{ from: 6, to: 7, widget: null, cls: null, style: null, checked: null, label: undefined, url: undefined }]);
    },
  );

  it("given \\1. item and the caret elsewhere, when decorated, then nothing is decorated - a backslash before a digit is literal and the line is no numbered item", () => {
    expect(decorationsFor("plain\n\\1. item", 0)).toEqual([]);
  });

  it.each([
    ["\\*foo*", "cm-quki-em"],
    ["\\_foo_", "cm-quki-em"],
    ["\\_foo\\_", "cm-quki-em"],
    ["\\`code\\`", "cm-quki-code"],
    ["\\~~strike\\~~", "cm-quki-strike"],
  ])("given %j and the caret elsewhere, when decorated, then no %s styling is applied", (doc, cls) => {
    expect(byClass(decorationsFor(`plain\n${doc}`, 0), cls)).toEqual([]);
  });

  it("given \\**foo** and the caret elsewhere, when decorated, then no bold styling is applied", () => {
    expect(byClass(decorationsFor("plain\n\\**foo**", 0), "cm-quki-strong")).toEqual([]);
  });

  it("given an escaped link opener and the caret elsewhere, when decorated, then no link widget is drawn", () => {
    expect(widgets(decorationsFor("plain\n\\[link](page.md)", 0), "LinkWidget")).toEqual([]);
  });

  it.each(["—", "¿"])(
    "given a backslash before the non-ASCII punctuation character %j and the caret elsewhere, when decorated, then nothing is hidden",
    (ch) => {
      expect(hiddenRanges(decorationsFor(`plain\n\\${ch}x`, 0))).toEqual([]);
    },
  );
});

describe("fenced code block collapse", () => {
  it("given a fenced block and the caret elsewhere, when decorated, then both fence lines' marker text is hidden (their newlines untouched)", () => {
    const doc = "plain\n\n```\ncode\n```";
    const decos = decorationsFor(doc, 0);
    expect(hiddenRanges(decos)).toEqual([
      [7, 10],
      [16, 19],
    ]);
  });

  it("given the same block, when decorated, then every line of the block - fence lines included - carries the codeblock background class", () => {
    const doc = "plain\n\n```\ncode\n```";
    const decos = decorationsFor(doc, 0);
    expect(byClass(decos, "cm-quki-codeblock-line").map((d) => d.from)).toEqual([7, 11, 16]);
  });

  it("given the caret inside the opening fence, when decorated, then the whole block reveals as raw source", () => {
    const doc = "```\ncode\n```";
    const decos = decorationsFor(doc, 1);
    expect(hiddenRanges(decos)).toEqual([]);
    expect(byClass(decos, "cm-quki-codeblock-line")).toEqual([]);
  });

  it("given the caret inside the content (not just the fence), when decorated, then the whole block still reveals - rule 4's whole-element reveal, not rule 3's marker-only reveal", () => {
    const doc = "```\ncode\n```";
    const decos = decorationsFor(doc, doc.indexOf("code") + 2);
    expect(hiddenRanges(decos)).toEqual([]);
  });

  it("given the caret one past the closing fence, when decorated, then it still reveals - the inclusive end boundary rule", () => {
    const doc = "```\ncode\n```";
    const decos = decorationsFor(doc, doc.length);
    expect(hiddenRanges(decos)).toEqual([]);
  });

  it("given the caret one character past that boundary, when decorated, then the block collapses again", () => {
    const doc = "```\ncode\n```\nafter";
    const decos = decorationsFor(doc, doc.length);
    expect(hiddenRanges(decos)).toEqual([
      [0, 3],
      [9, 12],
    ]);
  });

  it("given content that looks like markdown, when decorated, then it is never parsed as markdown", () => {
    const doc = "plain\n\n```\n**bold** # heading [link](x)\n```";
    const decos = decorationsFor(doc, 0);
    expect(byClass(decos, "cm-quki-strong")).toEqual([]);
    expect(widgets(decos, "LinkWidget")).toEqual([]);
    expect(decos.some((d) => d.cls?.startsWith("cm-quki-heading"))).toBe(false);
  });

  it("given an empty fenced block, when decorated, then both fence lines are hidden and each still carries the background, with no interior content line", () => {
    const doc = "plain\n\n```\n```";
    const decos = decorationsFor(doc, 0);
    expect(hiddenRanges(decos)).toEqual([
      [7, 10],
      [11, 14],
    ]);
    expect(byClass(decos, "cm-quki-codeblock-line").map((d) => d.from)).toEqual([7, 11]);
  });

  it("given a tilde-fenced block, when decorated, then it collapses the same way", () => {
    const doc = "plain\n\n~~~\ncode\n~~~";
    const decos = decorationsFor(doc, 0);
    expect(hiddenRanges(decos)).toEqual([
      [7, 10],
      [16, 19],
    ]);
  });

  it("given a code line that looks like a list marker, when decorated, then it does not get the raw-list hanging-indent treatment", () => {
    const doc = "plain\n\n```\n- item\n```";
    const decos = decorationsFor(doc, 0);
    expect(byClass(decos, "cm-quki-codeblock-line").map((d) => d.from)).toEqual([7, 11, 18]);
    expect(byClass(decos, "cm-quki-hang").some((d) => d.from === 11)).toBe(false);
  });

  it("given plain-text mode, when decorated, then a fenced block gets no decorations at all", () => {
    const doc = "plain\n\n```\ncode\n```";
    expect(decorationsFor(doc, 0, true)).toEqual([]);
  });
});

describe("a fenced code block inside a blockquote", () => {
  // Caret placed in the final line's content, safely outside every line's
  // own marker span, so none of the five blockquote lines here reveal.
  const doc = "> quote\n> ```\n> code\n> ```\n> more quote";
  const caret = doc.length;

  it("given a fenced block inside a blockquote and the caret elsewhere, when decorated, then every line - fences and content - still carries the quote bar", () => {
    const decos = decorationsFor(doc, caret);
    const bars = byClass(decos, "cm-quki-quote");
    expect(bars.map((d) => d.from)).toEqual([0, 8, 14, 21, 27]);
  });

  it("given that same block, when decorated, then the codeblock background is still applied to its own lines", () => {
    const decos = decorationsFor(doc, caret);
    expect(byClass(decos, "cm-quki-codeblock-line").map((d) => d.from)).toEqual([8, 14, 21]);
  });

  it("given that same block, when decorated, then each line's own > marker span is hidden, not shown as literal text", () => {
    const decos = decorationsFor(doc, caret);
    expect(hiddenRanges(decos)).toEqual(
      expect.arrayContaining([
        [0, 2],
        [8, 10],
        [14, 16],
        [21, 23],
        [27, 29],
      ]),
    );
  });

  it("given content that looks like markdown inside the quoted fence, when decorated, then it is still never parsed as markdown", () => {
    const plainDoc = "> ```\n> **not bold**\n> ```";
    const decos = decorationsFor(plainDoc, 0);
    expect(byClass(decos, "cm-quki-strong")).toEqual([]);
  });

  it("given the caret inside the quoted fenced block's content, when decorated, then the whole block reveals as raw source and carries no codeblock background", () => {
    const insideDoc = "> ```\n> code\n> ```";
    const decos = decorationsFor(insideDoc, insideDoc.indexOf("code"));
    expect(byClass(decos, "cm-quki-codeblock-line")).toEqual([]);
  });
});


describe("fenced code block under a selection", () => {
  const doc = "plain\n\n```\ncode\n```";
  const contentFrom = doc.indexOf("code");
  const contentTo = contentFrom + "code".length;

  it("given a selection anchored outside the block and running through the content, when decorated, then the covered content is marked selected - compensating for the opaque codeblock background hiding the real selection layer", () => {
    const state = EditorState.create({
      doc,
      selection: { anchor: 0, head: doc.length },
      extensions: [markdown({ extensions: GFM }), plainTextMode],
    });
    const out: Array<[number, number]> = [];
    buildDecorations(state).between(0, doc.length, (from, to, value) => {
      if ((value.spec as { class?: string }).class === "cm-quki-code-selected") out.push([from, to]);
    });
    expect(out).toEqual([[contentFrom, contentTo]]);
  });

  it("given a selection ending partway through the content, when decorated, then only the covered part is marked selected", () => {
    const state = EditorState.create({
      doc,
      selection: { anchor: 0, head: contentFrom + 2 },
      extensions: [markdown({ extensions: GFM }), plainTextMode],
    });
    const out: Array<[number, number]> = [];
    buildDecorations(state).between(0, doc.length, (from, to, value) => {
      if ((value.spec as { class?: string }).class === "cm-quki-code-selected") out.push([from, to]);
    });
    expect(out).toEqual([[contentFrom, contentFrom + 2]]);
  });

  it("given the selection anchored inside the block, when decorated, then the block is revealed and nothing is marked selected", () => {
    const state = EditorState.create({
      doc,
      selection: { anchor: contentFrom + 1, head: doc.length },
      extensions: [markdown({ extensions: GFM }), plainTextMode],
    });
    const out: Array<[number, number]> = [];
    buildDecorations(state).between(0, doc.length, (from, to, value) => {
      if ((value.spec as { class?: string }).class === "cm-quki-code-selected") out.push([from, to]);
    });
    expect(out).toEqual([]);
  });
});

function hasTableNode(state: EditorState): boolean {
  let found = false;
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Table") found = true;
    },
  });
  return found;
}

describe("reveal after the background parser catches up", () => {
  // @codemirror/language only parses the first ~3000 characters of a freshly
  // created document synchronously; anything past that is finished later,
  // off a requestIdleCallback, by the language package's own parseWorker.
  // That worker's completion is delivered to the view as a transaction that
  // touches neither the doc, the selection nor either mode field - so
  // revealInputsChanged (shared by blockRevealField and revealPlugin) must
  // itself notice the syntax tree changed, or content past the initial parse
  // boundary stays rendered against the stale tree the field was seeded
  // with until something unrelated (a caret move, a mode toggle) happens to
  // force a recompute. This is what reached Scott as fenced code blocks
  // rendering as raw markdown on a freshly opened QuKi.
  it("given a table recognised only once the parser finishes, when the tree completes, then the block field recomputes and reveals it", () => {
    const padding = "x".repeat(3500) + "\n\n";
    const table = "| a | b |\n| - | - |\n| 1 | 2 |";
    const doc = padding + table;
    const tableStart = padding.length;

    let state = EditorState.create({
      doc,
      extensions: [markdown({ extensions: GFM }), plainTextMode, blockRevealField],
    });

    expect(hasTableNode(state)).toBe(false);
    const before: Array<[number, number]> = [];
    state.field(blockRevealField).between(0, doc.length, (from, to) => {
      before.push([from, to]);
    });
    expect(before).toEqual([]);

    ensureSyntaxTree(state, doc.length, 5000);
    state = state.update({}).state;

    expect(hasTableNode(state)).toBe(true);
    const after: Array<[number, number]> = [];
    state.field(blockRevealField).between(0, doc.length, (from, to) => {
      after.push([from, to]);
    });
    expect(after).toEqual([[tableStart, doc.length]]);
  });
});

describe("GitHub callouts", () => {
  const doc = "plain\n\n> [!WARNING]\n> Careful *now*";

  it("given a callout and the caret elsewhere, when decorated, then the marker line becomes the title widget", () => {
    expect(widgets(decorationsFor(doc, 0), "CalloutTitleWidget")).toEqual([
      expect.objectContaining({ from: 7, to: 19 }),
    ]);
  });

  it("given a collapsed callout, when decorated, then every line carries a bar in the callout's colour", () => {
    const bars = byClass(decorationsFor(doc, 0), "cm-quki-quote cm-quki-callout");
    expect(bars.map((d) => d.from)).toEqual([7, 20]);
    for (const bar of bars) {
      expect(bar.style).toContain("rgb(var(--callout-warning))");
      expect(bar.style).not.toContain("--blockquote-border-color");
    }
  });

  it("given a collapsed callout, when decorated, then the body text is not muted like a quote's", () => {
    expect(byClass(decorationsFor(doc, 0), "cm-quki-quote-text")).toEqual([]);
  });

  it("given a callout, when decorated, then emphasis in its body still renders", () => {
    expect(byClass(decorationsFor(doc, 0), "cm-quki-em")).toHaveLength(1);
  });

  it.each([7, 12, 19])("given the caret at %i on the marker line, when decorated, then that line shows raw", (caret) => {
    const decos = decorationsFor(doc, caret);
    expect(widgets(decos, "CalloutTitleWidget")).toEqual([]);
    expect(byClass(decos, "cm-quki-quote cm-quki-callout").map((d) => d.from)).toEqual([20]);
    expect(widgets(decos, "LinkWidget")).toEqual([]);
  });

  it("given the caret in the body, when decorated, then the title stays rendered", () => {
    expect(widgets(decorationsFor(doc, 30), "CalloutTitleWidget")).toHaveLength(1);
  });

  it("given a nested quote inside a callout, when collapsed, then only the outer bar takes the callout's colour", () => {
    const [, nested] = byClass(decorationsFor("plain\n\n> [!TIP]\n> > deep", 0), "cm-quki-quote cm-quki-callout");
    expect(nested.style).toContain("rgb(var(--callout-tip))");
    expect(nested.style).toContain("var(--blockquote-border-color)");
  });

  it.each([
    ["NOTE", "--callout-default"],
    ["tip", "--callout-tip"],
    ["Important", "--callout-important"],
    ["WARNING", "--callout-warning"],
    ["caution", "--callout-error"],
  ])("given a [!%s] callout, when decorated, then its bar uses %s", (type, variable) => {
    const [bar] = byClass(decorationsFor(`plain\n\n> [!${type}]\n> x`, 0), "cm-quki-quote cm-quki-callout");
    expect(bar.style).toContain(`rgb(var(${variable}))`);
  });

  it("given an unknown type, when decorated, then it stays an ordinary quote", () => {
    const decos = decorationsFor("plain\n\n> [!FOO]\n> x", 0);
    expect(widgets(decos, "CalloutTitleWidget")).toEqual([]);
    expect(byClass(decos, "cm-quki-quote cm-quki-callout")).toEqual([]);
    expect(byClass(decos, "cm-quki-quote")).toHaveLength(2);
  });

  it("given a marker line with no body, when decorated, then it still renders as a title", () => {
    expect(widgets(decorationsFor("plain\n\n> [!NOTE]", 0), "CalloutTitleWidget")).toHaveLength(1);
  });

  it("given plain-text mode, when decorated, then a callout gets no decorations", () => {
    expect(decorationsFor(doc, 0, true)).toEqual([]);
  });
});

// RangeSet.spans is the walk CodeMirror's view builds the line DOM from: the
// `active` marks it hands a point are the mark elements its widget is drawn in.
function marksAroundWidgets(doc: string, caret: number, widgetName: string): string[][] {
  const state = EditorState.create({ doc, selection: { anchor: caret }, extensions: [markdown({ extensions: GFM }), plainTextMode] });
  const found: string[][] = [];
  RangeSet.spans([buildDecorations(state)], 0, doc.length, {
    span() {},
    point(_from, _to, value, active) {
      const widget = (value.spec as { widget?: object }).widget;
      if (widget?.constructor.name !== widgetName) return;
      found.push(active.map((mark) => (mark.spec as { class?: string }).class ?? ""));
    },
  });
  return found;
}

describe("a link drawn inside a heading (issue #567)", () => {
  it.each([
    ["a link ending the heading", "# Start [end](https://example.com)\n\nlast"],
    ["a link that is the whole heading", "# [only](https://example.com)\n\nlast"],
    ["a bare URL heading", "## https://example.com\n\nlast"],
    ["a link mid-heading", "### Start [mid](https://example.com) end\n\nlast"],
    ["a link starting the heading", "###### [start](https://example.com) end\n\nlast"],
  ])("given %s and the caret elsewhere, when the line is drawn, then the link widget sits inside the heading mark", (_name, doc) => {
    const level = doc.indexOf(" ");
    expect(marksAroundWidgets(doc, doc.length, "LinkWidget")).toEqual([[`cm-quki-heading cm-quki-heading-${level}`]]);
  });

  it("given an image ending the heading and the caret elsewhere, when the line is drawn, then the image widget sits inside the heading mark", () => {
    const doc = "# Pic ![alt](https://example.com/p.png)\n\nlast";
    expect(marksAroundWidgets(doc, doc.length, "ImageWidget")).toEqual([["cm-quki-heading cm-quki-heading-1"]]);
  });

  it("given a link outside a heading, when the line is drawn, then the link widget sits in no mark", () => {
    const doc = "see [x](https://example.com)\n\nlast";
    expect(marksAroundWidgets(doc, doc.length, "LinkWidget")).toEqual([[]]);
  });
});

describe("a heading marker with no text after it", () => {
  const marks = ["#", "##", "###", "####", "#####", "######"];
  const docs = (m: string): Array<[string, string]> => [
    ["mid-document", `plain\n${m}\nnext`],
    ["at the end of the document", `plain\n${m}`],
    ["followed by text", `${m} text\nnext`],
    ["alone", m],
  ];

  function replaceCrossesBreak(doc: string, caret: number): boolean {
    return decorationsFor(doc, caret).some(
      (d) => d.widget === null && d.cls === null && d.style === null &&
        (d.to > doc.length || doc.slice(d.from, d.to).includes("\n")),
    );
  }

  for (const m of marks) {
    for (const [name, doc] of docs(m)) {
      it(`given ${m} ${name}, when the caret is elsewhere, then no replaced range runs past the heading or over a line break`, () => {
        expect(replaceCrossesBreak(doc, doc.length)).toBe(false);
        expect(replaceCrossesBreak(doc, 0)).toBe(false);
      });
    }
  }
});
