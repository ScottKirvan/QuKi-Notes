# Capturing QuKis

## The editor

The QuKi editor is the first thing you see when you open the app, and it's always home. Open, type, done. That's the whole capture workflow.

The editor's top bar holds <i-lucide-file-stack /> **QuKis**, the <i-custom-markdown-mark /> <i-lucide-code-xml /> **Mode** toggle, <i-lucide-plus /> **New QuKi**, <i-lucide-circle-help /> **Help**, <i-lucide-send /> **Send** and <i-lucide-ellipsis /> **More**. Tap <i-lucide-plus /> **New QuKi** to start another new QuKi.

At the top right of the page itself is a dotted crease you can tap to dog-ear the QuKi, and swiping sideways across the editor flips between QuKis. See [Dog-ears & Flipping](/user-guide/dog-ears).

### The More menu

Tap <i-lucide-ellipsis /> **More** at the far right of the editor's top bar to open an icon-only menu:

| Icon | Action |
| --- | --- |
| <i-lucide-square-arrow-left-enter /> **Insert** | Opens a small icon-only panel for putting something in at the caret: <i-lucide-image-plus /> **Photo**, <i-lucide-calendar-clock /> **Timestamp** (date and time, like `2026-12-12 14:05`), <i-lucide-calendar-days /> **Date** (like `2026-12-12`) and <i-lucide-link /> **Link**. See [Insert](#insert). Greyed out on a [locked](/user-guide/properties#lock) QuKi. |
| <i-lucide-search /> **Find** | Opens the find bar to look for text in this QuKi. See [Find in a QuKi](#find-in-a-quki). Works on a [locked](/user-guide/properties#lock) QuKi too. |
| <i-lucide-sliders-horizontal /> **Properties** | Opens the QuKi's settings: dog-ear, pin, lock, self-destruct, notebook (with Codex mode on), and created and last-changed times. Greyed out until the QuKi has been saved at least once. See [Properties, Lock & Self-destruct](/user-guide/properties). |
| <i-lucide-settings /> **Settings** | Opens [Settings](/user-guide/settings). |
| <i-lucide-trash-2 /> **Delete** (red, below a separator) | Moves the QuKi to Trash, placed last below a separator so a stray tap doesn't hit it. Greyed out until the QuKi has been saved at least once, and greyed out when the QuKi is locked. |

Settings and Delete sit inside this menu rather than directly on the top bar. Tap outside the menu or press **Escape** (or Android **Back**) to close it.

### Insert

Open <i-lucide-ellipsis /> **More**, then <i-lucide-square-arrow-left-enter /> **Insert**, and pick what to put in. It goes in where the caret is and replaces any selected text, just as typing would. One Undo takes it back out.

- <i-lucide-image-plus /> **Photo** opens your device's chooser for images (on Android, usually with the camera and your gallery). The photo is stored and linked exactly like a pasted image, with no extra permission. It is stored as it is, not shrunk, so a large photo makes a large file. PNG, JPEG, GIF and WebP photos are supported.
- <i-lucide-calendar-clock /> **Timestamp** types the local date and time, like `2026-12-12 14:05`.
- <i-lucide-calendar-days /> **Date** types the local date, like `2026-12-12`.
- <i-lucide-link /> **Link** asks for the **Link text** and the **Web address**, then puts a link in. Select some words first and they become the link text. An address such as `example.com` gets `https://` in front; `mailto:`, `tel:`, `http://`, `https://` and paths such as `notes/today.md` are kept as you typed them. **OK** stays greyed out until there is an address, and if you leave the text empty the address is used as the text. Cancel, **Escape** or Android **Back** closes the box without inserting.

  With the caret inside a link the entry becomes <i-lucide-link /> **Edit link**: the box shows the link's text and address, **OK** changes them, and **Remove link** keeps the text and drops the link. Links written as `[text][name]` or `<https://…>`, and plain web addresses, cannot be edited this way; Link then adds a new link at the caret.

If you were typing, the keyboard comes back after the insert. If you were only reading, the QuKi stays in reading mode and the insert goes in at the place the caret was last. Tap outside the panel, press **Escape** or Android **Back** to close it without inserting.

### Find in a QuKi

To jump to a web address, a name or a paragraph in a long QuKi (an article you shared in, say), open <i-lucide-ellipsis /> **More**, then <i-lucide-search /> **Find**, or press **Ctrl+F** (**Cmd+F** on a Mac). A find bar opens under the top bar with the cursor in its field. It works while reading as much as while writing, in rendered and plain-text mode, and on a [locked](/user-guide/properties#lock) QuKi. Select a word on one line first and it is filled in for you.

- As you type, every match is highlighted and the first one from where the caret is becomes the current match, shown in a stronger colour and scrolled into view. The count reads like **3 of 12**, or **No matches**.
- **Enter** (or the down chevron) goes to the next match, **Shift+Enter** (or the up chevron) to the previous. Past the last match it wraps to the first.
- **Aa** switches **Match case** on. It is off by default, so `art` also finds `Art`.
- It looks for the exact letters you type, not patterns, and not across a line break.
- A match inside text the QuKi hides when it is rendered (the address of a link, the `**` around a bold word, an image's file name) is found too: while it is the current match, that part is shown as plain markdown so you can see it, then hidden again when you move on.
- Searching never changes the QuKi, its caret or its last-changed time. **Escape**, the close button or Android **Back** closes the bar; if you were typing, you are back in the editor with the keyboard up.

### Text size

Small text and small targets are hard to hit with a thumb. **Pinch the text with two fingers** to make it bigger or smaller: it follows your fingers, and when you let go it settles on the nearest of the six sizes (**Teeny**, **Small**, **Normal**, **Large**, **Extra large**, **Huge**) and tells you which, for example *Text size: Large*. That size is the same **Text size** setting as in [Settings](/user-guide/settings#appearance), so it stays the next time you open the app. Pinching all the way in or out stops at Teeny or Huge.

The pinch works in the QuKi editor only. It doesn't select anything, start editing or bring up the keyboard, and a second finger landing during a swipe to another QuKi cancels the swipe.

On a computer, hold **Ctrl** and turn the mouse wheel (or pinch on a trackpad), or press **Ctrl+Plus** and **Ctrl+Minus** to step through the sizes and **Ctrl+0** to go back to Normal. See [Keyboard Shortcuts](/user-guide/keyboard-shortcuts).

### Spell check

Misspelled words are underlined using your device's own spellchecker (your keyboard's on Android, Windows' on Windows, your browser's on the web), so the language and any words you've added to its dictionary carry over. On Linux the app uses its own built-in spellchecker in your system language. On Android, your keyboard's autocorrect and automatic capitals work the same as in any other app, and tapping an underlined word shows its suggestions; you stay in editing, and the keyboard comes back when the suggestions close. On Windows and Linux, right-click an underlined word to pick a suggestion or add the word to the dictionary. Text inside `inline code` and code blocks is never underlined.

### Coming back after being away

If QuKi Notes has been out of sight for 2 minutes or more (you switched to another app, went to the home screen, or minimized the window), coming back starts a new, blank QuKi, ready to type. The QuKi you were on was saved when you left. On Android, press **Back** to return to it, or find it in the QuKi list.

Leaving QuKi Notes open and on screen never does this, however long it sits. Neither does coming back from **Send**'s share sheet, or sharing text into QuKi Notes from another app (that opens the shared text instead).

Change the time, or turn it off, with **New QuKi after being away** in [Settings](/user-guide/settings#notes).

## Tags

Type `#` and a word, like `#work` or `#trip-2026`, and it is drawn as a tag. **Tap it, in reading or editing mode, and the QuKi list opens with that tag in the search box**, showing the QuKis that mention it. Back returns to your QuKi. Your text is saved first.

A tag is just text: nothing is stored, and there is no tag list or tag settings. You can type, edit or delete it like any other word. The search finds it the way it finds any text, so `#work` also finds `#workshop`.

- A tag starts with `#` at the start of a line or after a space or an opening mark, and has letters from any language, digits, `_` or `-`. A trailing `-`, `_` or sentence punctuation is not part of it.
- Something like `abc#def`, a web address's `#section`, text in code or in a link, and a heading's `# ` are not tags.
- A number such as `#2026` is plain text unless you turn on **Treat numbers like #2026 as tags** in [Settings → Notes](/user-guide/settings#notes).
- While the cursor is inside a tag, a tap on that tag just moves the cursor, so you can edit it.
- [Plain-text mode](#plain-text-mode) shows tags as plain text.

## Auto-save

QuKis auto save as you type.  No need to manually save them, pick filesystem locations, or create names for them.
### When a save fails

If a QuKi's file was changed or deleted by another program since QuKi Notes last saved it, QuKi Notes won't overwrite it automatically. A banner appears at the top of the screen, above the app bar, on whichever screen you're on (the editor, the QuKi list, Settings or Trash) — a save can fail in the background after you've left the editor, such as the save made when you open the QuKi list:

> Could not save — it changed elsewhere. Your latest edits have not been written to disk.

It says "it was deleted elsewhere" if the file is gone. Tap **Overwrite** to save what's on screen over the other version (or recreate the file), or copy your text somewhere safe first. A similar banner appears if a save fails for any other reason, such as a full disk or a folder that's no longer reachable, and the same place shows other errors, such as a QuKi that could not be opened from the list.

## Reading and editing

The editor has two states:

- **Editing**: the cursor is in the text (on Android, the keyboard is up). The formatting toolbar sits at the bottom, and the element under the cursor shows its raw markdown so you can edit it character by character.
- **Reading**: the cursor isn't in the text (on Android, the keyboard is down). Everything is rendered, and the toolbar is hidden.

A new QuKi opens in editing mode. A QuKi you open from the QuKi list opens in reading mode; tap into the text to start editing right where you tapped. A [locked](/user-guide/properties#lock) QuKi stays read-only, with no cursor, keyboard or toolbar.

QuKi Notes remembers where you left the cursor in each QuKi (clamped to the end if the text was shortened outside the app). When you reopen a QuKi, its cursor starts where it was left — ready there when you flip to it in editing mode, or placed wherever you tap when you tap a line from reading mode.

Tap anywhere below your text to start typing right there: QuKi Notes adds blank lines down to where you tapped, so you can jot something mid-page without touching what's already written. If you don't type anything, those blank lines aren't saved.

::: info
On Android, editing mode follows the on-screen keyboard. If you type with a hardware keyboard, the on-screen keyboard may never appear, and the toolbar and raw-markdown reveal with it.
:::

### How the rendered view works 

While you're editing, headings look like headings, links show their label, images appear inline and checkboxes look like checkboxes, except for the element your cursor is in. That element shows its markdown source. Move the cursor away and it renders again.

- **Inline formatting** (bold, italic, strikethrough, code, links) reveals as a whole unit. If formatting is nested, such as a bold phrase with italics inside, the outermost element reveals all at once.
- **The cursor right after the closing marker still counts as inside.** Type `**bold**` and stop, and the asterisks stay visible. Type one more character and they disappear.
- **Headings, list bullets, numbers, checkboxes and quote markers** reveal only the marker itself, when the cursor is right at it. Elsewhere on the line, the marker stays rendered. A new, empty list item shows its bullet, number or checkbox straight away, ready for you to type.
- **Images, horizontal rules, tables and fenced code blocks** reveal completely whenever the cursor is anywhere inside them.
- **An alert's title line** (`> [!NOTE]` and the like) shows its markdown whenever the cursor is anywhere on that line.
- **If you select text**, what reveals follows where the selection *started*, not where you dragged to.

Tapping a rendered link opens it. To edit a link, move into it with the arrow keys. A revealed link is plain text and doesn't open.

### Plain-text mode

The **Mode** button switches the whole QuKi to plain text: every character of markdown shown, in a monospace font, nothing rendered and code not coloured. Use it for bulk edits, for pasting raw markdown, or to see the markdown behind what you're reading. Tap it again to go back to the rendered view.

It works the same while you're editing or reading. While editing, the keyboard stays up. While reading (on Android, with the keyboard down), you stay reading: the keyboard doesn't come up. Either way, the text you were looking at stays where it was on screen.

The button's icon shows which view you're in, whether you're editing or reading:

| Icon                                          | Meaning         |
| --------------------------------------------- | --------------- |
| <i-custom-markdown-mark /> Markdown logo (M↓) | Rendered view   |
| <i-lucide-code-xml /> Code brackets           | Plain-text mode |

QuKi Notes remembers your choice: if you leave it in plain-text mode, it starts in plain-text mode next time.

### Status strip

A thin strip at the bottom of the editor, just above the formatting toolbar (or at the bottom edge while you're reading), shows up to three things, left to right. Each appears only when it applies, and the strip is hidden when none does. Taps and gestures pass through it.

- **Title**: the QuKi's first line, like the [QuKi list](/user-guide/qukis-list) shows it, while that first line has scrolled off the top of the screen. It goes when you scroll back up.
- <i-lucide-bomb /> **Time left**: the time until the QuKi [self-destructs](/user-guide/properties#self-destruct), for example `59m 57s`, `2h 5m` or `1d 3h`. It counts down while you watch.
- **Word and character count**: see below.

### Word and character count

Turn on **Word and character count** in [Settings](/user-guide/settings#appearance) to see how long the QuKi is, for example `42 words · 260 characters`. It sits at the right of the [status strip](#status-strip). It updates as you type, and stays clear of the line you're typing on.

The count is of the text as **Send** delivers it, so it matches what a character-limited app (such as Bluesky's 300 or Mastodon's 500) will see:

- **Characters** include spaces, line breaks and markdown symbols such as `**` and `- `. An emoji or an accented letter counts as one.
- **Words** don't include markdown symbols on their own: `- [ ] buy milk` is two words, and `**bold**` is one.

## Formatting toolbar

While you're editing, a toolbar sits at the bottom of the editor:

| Button                                       | Action                                                                                                                                                                                                                                                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <i-lucide-undo-2 /> **Undo**                 | Takes back your last change, whether you typed it or made it with a toolbar button. Greyed out when there's nothing to undo.                                                                                                                                                                         |
| <i-lucide-redo-2 /> **Redo**                 | Puts back a change you just undid. Greyed out when there's nothing to redo. Typing something new after an undo clears what Redo can bring back.                                                                                                                                                     |
| <i-lucide-bold /> **Bold**                   | Wraps the selection in `**`. With no selection, inserts `****` with the cursor in the middle.                                                                                                                                                                                                       |
| <i-lucide-italic /> **Italic**               | Same, with `_`                                                                                                                                                                                                                                                                                      |
| <i-lucide-strikethrough /> **Strikethrough** | Same, with `~~`                                                                                                                                                                                                                                                                                     |
| <i-lucide-code /> **Inline code**            | Same, with a backtick                                                                                                                                                                                                                                                                               |
| <i-lucide-heading-1 /> **Heading**           | Cycles the line through normal → `#` → `##` → `###` → normal. The icon shows what the *next* press gives you: <i-lucide-heading-1 /> H1, <i-lucide-heading-2 /> H2, <i-lucide-heading-3 /> H3, or <i-custom-normal-text /> for normal text. A line already at `####` or deeper goes back to normal. |
| <i-lucide-list /> **Unordered list**         | Adds `- `, or removes it if the line already has it. On a numbered or task line, swaps that marker for `- `.                                                                                                                                                                                        |
| <i-lucide-list-ordered /> **Ordered list**   | Same, with `1. `                                                                                                                                                                                                                                                                                    |
| <i-lucide-list-checks /> **Task list**       | Same, with `- [ ] `                                                                                                                                                                                                                                                                                 |
| <i-lucide-indent-increase /> **Indent**      | Indents the line. See below.                                                                                                                                                                                                                                                                        |
| <i-lucide-indent-decrease /> **Dedent**      | Removes one level of indentation                                                                                                                                                                                                                                                                    |

Undo only reaches back within the QuKi you're editing. Opening another QuKi, starting a new one, or relaunching the app starts with nothing to undo.

With several lines selected, the heading button sets every line to the same level, taking its cue from the first line.

::: info
With several lines selected, the list buttons toggle each line on its own, so a mix of list and non-list lines stays mixed, just flipped. The list buttons also don't recognise `+ ` bullets; they add a `- ` in front instead of converting it.
:::

### Indenting

**Tab** and the **Indent** button indent the current line (or every selected line). **Shift+Tab** and **Dedent** remove a level. It works like this:

- **List, numbered and task items** move a level deeper or shallower. The checkbox state is kept.
- **Plain paragraphs** get a leading tab added or removed.
- **Horizontal rules** are left alone.
- **Headings, quotes and image lines**: Indent inserts a tab at the cursor instead of indenting the line. Dedent does nothing.

### Lists and quotes continue on Enter 

Press **Enter** at the end of a list item, task item or quote line, and the next line starts with the same marker at the same indentation. Press Enter on an item that has nothing after its marker to end the list. On an indented item, that Enter moves the empty item out one level instead; press Enter again to keep going until the list ends. **Backspace** deletes one character at a time, markers included: with the caret just after `- [ ] `, each press removes one more character of the marker.

## Supported markdown

| Markdown                              | Renders as                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------- |
| `# Heading` through `###### Heading`  | Headings H1–H6 (the `#` needs a space after it)                                             |
| `**bold**` or `__bold__`              | Bold                                                                                        |
| `_italic_` or `*italic*`              | Italic. `*` also works inside a word (`foo*bar*baz`); `_` doesn't.                          |
| `~~strikethrough~~`                   | Strikethrough                                                                               |
| `` `code` ``                          | Inline code                                                                                 |
| `- item`, `* item`, `+ item`          | Bullet list                                                                                 |
| `1. item`                             | Numbered list, renumbered from the first item's number: `1. 1. 1.` shows as 1, 2, 3         |
| `- [ ] task` / `- [x] task`           | Checkbox. Checked items are struck through.                                                 |
| `[label](url)`                        | Link showing its label                                                                      |
| `https://…`, `www.…`, email addresses | Clickable link                                                                              |
| `![alt](media/picture.png)`           | Image, shown inline                                                                         |
| `> text`                              | Blockquote with a bar on the left; `>>` nests deeper                                        |
| `> [!NOTE]` on a quote's first line   | GitHub-style alert: a coloured bar and an icon with a title. Also `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`, in any case. Put the alert's text on the quote lines below the marker. |
| `---`                                 | Horizontal rule                                                                             |
| GFM pipe tables (`\| a \| b \|`)      | A table, with bold, italic, code and links inside cells                                     |
| ` ``` ` fenced code blocks            | A monospace block with a shaded background and the fence lines hidden, coloured by language |

**Code colours.** Name the language after the opening fence, as in ` ```js ` or ` ```python `, and keywords, strings, numbers and comments in the block show in their own colours. Common short names work too: `js`, `ts`, `py`, `sh`, `json`, `yml`, `html`, `css`, `md` and more. A block with no language, or one QuKi Notes doesn't know (`text`, say), stays plain monospace. The colours stay while the cursor is in the block and its fences show. In plain-text mode code is not coloured. In the web app a language is downloaded the first time a block uses it, so that first time needs a connection; until then the block shows plain.

Lists, task lists and quotes nest by indentation, and wrapped lines stay indented under their item. An indented item is a list item wherever it is, including on a QuKi's first line or right under a paragraph. Nested numbered lists count independently of their parent.

**What isn't rendered:**

- Backslash escapes: `\*not italic\*` shows the backslashes.
- HTML is shown as literal text.
- A list inside a blockquote shows its raw markers.
- In a code block inside a blockquote, the lines between the fences show their `>` markers as part of the code.

## Images

**Pasting an image** (PNG, JPEG, GIF or WebP) from the clipboard saves it as a new file in a `media` folder inside your QuKi folder, and inserts a link to it at the cursor, such as `![](media/3f2a….png)`. The link is an ordinary relative path, so other markdown apps that open the same folder show the image too. If the clipboard holds both an image and text, the image wins.

Images linked with a relative path (like `media/…`) are read from your QuKi folder. Images from the web (`https://…`) are downloaded when the QuKi is shown. Many image hosts don't allow apps to download their images this way, and those show as a broken image.

Deleting a QuKi from Trash also deletes images that no other QuKi, active or trashed, still links to.

## Pasting from a web page

Copy part of a web page (or a document, or an email) and paste it into a QuKi, and it arrives as markdown that keeps its structure: bulleted and numbered lists (nested lists are indented one tab per level), task checkboxes, headings, **bold**, _italic_, ~~strikethrough~~, code, quotes, links and tables. Pictures on the page become image links to the picture on the web; they aren't downloaded.

Scripts, styles and other page clutter are left out. Links that aren't web or email addresses keep their text only.

Plain text, and markdown copied from another editor, paste exactly as they are.

To paste without the formatting, press **Ctrl+Shift+V** (**Cmd+Shift+V** on a Mac).

## Pasting a link over text

Select some text and paste a web address, and QuKi Notes turns the selection into a link: `[your text](https://…)`.

## Task checkboxes 

Tap a rendered checkbox to tick or untick it. Your cursor and scroll position don't move. On a [locked](/user-guide/properties#lock) QuKi, checkboxes work only when **Checkboxes still work while locked** is ticked in **Properties**.

## Deleting a QuKi

Tap <i-lucide-ellipsis /> **More** at the far right of the top bar, then tap the red <i-lucide-trash-2 /> **Delete** icon at the bottom of the menu (below the separator). There's no confirmation. The QuKi moves to Trash, you'll see `"QuKi moved to Trash."`, and the editor starts a new, blank QuKi. Delete is disabled on a new, unsaved QuKi and on a [locked](/user-guide/properties#lock) QuKi. You can restore a deleted QuKi from Trash (see [QuKi List → Trash](/user-guide/qukis-list#trash)).

## Android: share text into QuKi Notes

In any app with a share button, share text and choose **QuKi Notes**. The text is saved straight away as a new QuKi and opens in the editor, whether QuKi Notes was already running or not. Only text can be shared in; shared images and files aren't accepted.
