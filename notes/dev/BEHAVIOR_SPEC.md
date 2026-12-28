# QuKi Notes — Behavior Specification

**Source:** the Flutter application at v0.24.1, read from code and from its test suite. Every behavior below was traced to an implementation or to a test asserting it — not to documentation or comments. Where the code's comments disagreed with the code, the code is what's recorded.

**On the tests:** the suite is the most reliable record of *intent* in the project, because a test states what someone decided should happen rather than what happened to be written. Many rules below exist only there. If a question arises that this document doesn't answer, the tests are the next place to look, ahead of any prose.

**Purpose:** this describes what QuKi Notes *does*, so the rewrite can reproduce it without reading the Flutter source. It does not describe how the Flutter version achieves it, except where that detail is the requirement.

**Vocabulary:** *QuKi Notes* is the application. A *QuKi* is what it captures. The app has two pages — the **QuKi editor** and the **QuKi list** — plus three subordinate screens: Settings, Trash, and the storage-location setup.

---

## 1. Startup sequence

In order, before the UI exists:

1. On Windows and Linux only — initialise the window manager and **restore the saved window bounds**. This happens before the first frame, so the window never appears at a default size and then jump.
2. Load preferences and resolve the app's private documents directory. App storage lives in a `qukis` subfolder of it.
3. Construct the storage-location service, then run an upgrade check: if no location was ever chosen but the private directory already contains QuKis, silently adopt app storage rather than showing the setup screen to an existing user.
4. Start the app with the storage-location service injected.

---

## 2. Navigation model

The **editor is the permanent root screen**. It never shows a back button, and no second editor screen is ever pushed: switching QuKis loads the new one into the same editor. This is about what's on screen only — the QuKis the user moves through are remembered as a session history for Android's system Back (§2a), without a screen per QuKi.

A single piece of app state holds the id of the QuKi currently loaded in the editor. `null` means a blank, unsaved QuKi. The QuKi list sets that id and pops back; the editor observes it and loads accordingly.

From the editor, the QuKi list slides in **from the left** and Settings slides in **from the right** — matching the side each control sits on. Settings opened from the QuKi list uses a plain push instead.

---

## 2a. Android system Back

Android's system Back (the edge-swipe gesture or a Back button), received through Capacitor's App plugin `backButton` event, walks back through where the user has been. It is the only trigger: there is no in-app swipe for it, and desktop and web have no equivalent.

1. **Dialogs first.** If a dialog is open (Help, any confirmation), Back closes it as Cancel and does nothing else.
2. **Stops.** Every QuKi the user opens from the QuKi list or starts (New, or share-in, which starts one), and the QuKi list screen. Back from a fresh blank QuKi returns to the QuKi the user was in before it. Flipping (§4 "Dog-ear and flipping") adds no stops: Back goes to the stop the user was on before the flipping began.
3. **Blank QuKis are stops.** Every blank QuKi is a stop, even if the user never typed into it: the one the app launches with (and the one Settings → Change location starts) and any started with New or by coming back after being away (§4). Back returns to one as a fresh blank QuKi, through the same safe path as New (flush auto-save first and stay put if that fails), without adding a stop. A blank QuKi the user types into gets an id from its first save and is then a stop like any other QuKi.
4. **Never stops on Settings or Trash.** Back from either returns to wherever the user was before them (from Trash, past Settings too), and going back never lands on either.
5. **Deleted QuKis are skipped.** A QuKi in the history that has since been trashed or has gone from the folder is passed over. Whether it still exists is asked of the store at the moment of going back; the history is never a record of what exists (STORAGE_CONTRACT.md rules 2 and 6).
6. **Scroll position.** Returning to a QuKi restores its scroll position as it was when the user left it.
7. **Exit.** Back past the first stop of the session exits the app.

The history lives in memory for the session only and is never persisted. A new QuKi's place in it follows the id its first save assigns. Every switch to a QuKi goes through the same path as opening one from the list: flush auto-save first and stay put if that fails, then load the text (which also clears undo).

Choices made for cases the rules above don't settle — each `[Proposed — unconfirmed]`:

- `[Proposed — unconfirmed]` A QuKi reopened by Back opens in reading mode (keyboard down), the same as opening it from the list.
- `[Proposed — unconfirmed]` A blank QuKi returned to by Back opens ready for typing (keyboard up), as New and launch open one.
- `[Proposed — unconfirmed]` New pressed while the editor already shows an untyped blank QuKi changes nothing on screen, so it adds no stop (otherwise Back would appear to do nothing). New pressed from the QuKi list does add one, since the screen changes.
- `[Proposed — unconfirmed]` Deleting the open QuKi from the editor starts a blank QuKi, which becomes a new stop; the deleted one is then skipped by rule 5. Deleting it from the list leaves the list where it is; the list's own back arrow then returns to that blank QuKi.
- `[Proposed — unconfirmed]` The list's own back arrow (to the editor) counts as going back: the list is no longer a stop.
- `[Proposed — unconfirmed]` A stop for the QuKi or screen being left is skipped too, so Back never appears to do nothing (e.g. QuKi B, a deleted QuKi, then B again; or a blank QuKi when leaving a blank QuKi).
- `[Proposed — unconfirmed]` Back on the first-launch storage-setup screen exits the app, as Android does by default. On the setup screen reached from Settings → Change location (or the unreachable-folder screen at launch), Back is its back arrow. On the all-files permission screen, Back is its back arrow (to the storage choice).
- `[Proposed — unconfirmed]` Settings → Change location starts the history over, as a launch would: the earlier stops belong to the old folder.
- `[Proposed — unconfirmed]` Exiting flushes auto-save first, and if that fails the app stays open with the same message as a blocked switch.

---

## 3. First launch and storage location

On launch, if no storage location has ever been chosen, the setup screen appears instead of the editor. Two preferences record the outcome: the chosen absolute path, and a flag marking that a choice was made. The flag's absence is what defines "first launch."

**The setup screen** reads:

> **Where should QuKis be saved?**
> Choose once. You can change this later in Settings.

and offers two cards:

| Card | Behavior |
|---|---|
| **Filesystem storage** | **Android:** if all-files access is already granted, resolve a fixed path under the external documents directory, create it, and continue. If not, send the user to the system permission screen and **resume the flow when the app comes back to the foreground** — the permission grant returns no result, so app lifecycle is the only signal. **Desktop:** a native directory picker; cancelling leaves the user on this screen. |
| **Use app storage** | *"QuKis are kept private to this app. They will be removed if you uninstall."* Uses a `qukis` subfolder of the app's private documents directory. |

Note the two options produce differently-shaped locations: app storage is a `qukis` subfolder, filesystem storage is a named folder the user can see. Choosing either **replaces** the setup screen with the editor rather than stacking on top of it.

The same screen is reachable later from **Settings → Change location**, in a mode that allows cancelling. Returning from it refreshes the QuKi list.

 On Windows and Linux, the folder picker above and Settings → Export's **Save As** dialog start in the folder last used in either of them, remembered across launches, falling back to the system's default when that folder no longer exists. (The system dialogs no longer remember it themselves, so the app does.) Export's Save As still suggests its file name, inside that folder.

---

## 4. The QuKi editor

The root screen. A blank canvas on launch.

### Welcome

A **new, blank QuKi** shows a welcome in the top area of the editor, over the empty page: the app icon, a greeting for the time of day, one random tip, and under them the most recent QuKis. It is a decoration, not text: it is never part of the QuKi, never saved, and never changes what a tap or a key does. It has no sponsor message and sends nothing anywhere.

- **When it shows.** Whenever a blank, unsaved QuKi is put on screen: at launch, after New, after coming back after being away (§4), when Back returns to a blank QuKi (§2a), after Settings → Change location, and after deleting the open QuKi from the editor. Opening an existing QuKi, or text shared in (§8), never shows it.
- **When it goes.** On the first tap or click anywhere, the first keystroke, or the first edit, it fades out, and it stays gone until the next blank QuKi. Emptying a QuKi by hand does not bring it back. Loading a saved QuKi removes it.
- **It never blocks a tap.** The welcome takes no taps itself: a tap on it reaches the editor exactly as it would on the empty page, so the same tap dismisses the welcome, puts the caret where it landed and brings up the keyboard. A key pressed is typed as usual. The only parts that take taps are the recent rows.
- **The recent list.** Up to three QuKis, newest first by modified time, each a row with its list preview (§5) and its relative time (§9). Tapping a row opens that QuKi, as from the QuKi list. With no QuKis saved, the list is absent. The rows are read when the welcome appears and join it once read. The icon, greeting and tip are hidden from assistive technology; the rows are a navigation region labelled "Recent QuKis".
- **Motion.** The welcome fades out; with the system's reduced-motion setting on, it disappears at once.

 The details below were the implementing agent's choices.

- Three recent QuKis; a fade of 200 ms; the icon at 40px, the tip in 0.8em italic in the muted colour, at most 300px wide, the recent rows at most 320px wide.
- Any key, a modifier alone included, dismisses it.
- The greeting is picked at random from four lines for the hour when the welcome appears: **morning** (05:00–11:59) "Good morning.", "Morning. What's on your mind?", "A fresh QuKi for a fresh day.", "Rise and shine."; **afternoon** (12:00–16:59) "Good afternoon.", "Afternoon. What's on your mind?", "Got a thought? Write it down.", "Quick, before it slips away."; **evening** (17:00–21:59) "Good evening.", "Evening. What's on your mind?", "Winding down? Capture the day.", "Anything worth keeping from today?"; **night** (22:00–04:59) "Still up?", "Night thoughts welcome.", "Get it out of your head and onto the page.", "Write it down, then sleep on it."
- The tip is one of twelve, each of which must stay true of the app (change or drop a tip when its behaviour changes):
  1. Swipe a QuKi left in the list to move it to Trash.
  2. Press Enter at the end of a list item to continue the list.
  3. Tap below your text to start a line right there.
  4. Send shares your QuKi with another app, or copies it on desktop.
  5. The mode toggle switches between rendered and plain text.
  6. Paste a copied web page and it turns into Markdown.
  7. Paste an image to add it to your QuKi.
  8. Tap a checkbox to tick it. Start a line with - [ ] to make one.
  9. QuKis save themselves a couple of seconds after you stop typing.
  10. After a couple of minutes away, a fresh QuKi is waiting. Change it in Settings.
  11. Deleted QuKis stay in Trash for 30 days. Find it in Settings.
  12. Start a quote with > [!NOTE] to get a callout.

### App bar

Leading: a **QuKis** button opening the list. **Disabled when no QuKis exist.**

Actions, in this order:

1. **Mode toggle** — switches the whole QuKi between rendered and plain-text, in edit mode and reading mode alike, and never changes which of the two the user is in: in edit mode it never takes focus from the editor (on Android the keyboard stays up); in reading mode (on Android, keyboard down) it doesn't focus the editor or bring the keyboard up, so the user can see what they're reading in the other form. The switch doesn't scroll: the text the user was looking at stays where it was on screen. [Proposed — unconfirmed: the text that stays put is the first line starting at or below the top of the visible area; in edit mode, the caret's line when it's on screen.] Its label names the mode a tap switches to. It is a two-state toggle: its icon shows the current format — a markdown mark when rendered, a code icon in plain-text mode — in reading and edit mode alike, and `aria-pressed` is true in plain-text mode. Reading vs. edit mode is not shown on this button. The choice persists across launches.
2. **New QuKi**
3. **Help** — opens the help/about dialog
4. **Send**
5. **More (…)** — the QuKi's menu, which opens as a menu. Every item in it is an icon with no visible words (each has an accessible name and a 44px touch target), in this order: **Insert** (§4), **Find** (§4), **Properties** (§4), **Settings**, then a separator, then **Delete** last. (Scott's decision, 2026-12-11.) Settings and Delete used to be buttons on the bar; they moved here so the bar holds only what the user reaches for while writing. More items will be added.
   - **Delete** is disabled until the QuKi has been saved at least once, and for a locked QuKi. It sits last, below a separator, away from the other entries, so a mistaken tap can't land on it. **Preserve that ordering.**
   - **Insert** opens a second small icon-only panel (§4, Insert); it is disabled for a locked QuKi.
   - **Find** opens the find bar (§4, Find in page); it works on a locked QuKi.
   - The list's tray More (…) (§5) opens the same menu with Properties only: the tray already has Delete, and Settings is not a per-QuKi action.

### Editing surface

Fills the screen above the toolbar. Text renders at the size chosen in Settings → Text size (Normal is 16px) with 1.4 line height; content is inset 12px on three sides and, at the bottom, 36px plus two lines, so the last line can sit two lines above the toolbar.

**Two fingers pinching the editing surface change the text size.** `[Proposed — unconfirmed]` The text scales live under the fingers, and the line the fingers started on stays under them (the view scrolls to keep it there, and follows the fingers if they travel). On release the size snaps to the nearest of the six Text size steps (§7) and that step is saved as the Text size setting, exactly as if it had been chosen in Settings; a toast names it (*"Text size: Large"*). The size is held between Teeny and Huge however far the fingers go. A pinch only works on the QuKi editor page (not the list or Settings), starts no selection, edit or flip, and moves neither the caret nor the keyboard: a second finger landing during a flip cancels it, and two fingers never start one. The editor's `touch-action` is `pan-y` (no browser pinch-zoom), so the page itself is not zoomed there. On a keyboard, Ctrl+wheel (which is also how a trackpad pinch arrives) does the same, and Ctrl+Plus, Ctrl+Minus and Ctrl+0 (reset to Normal) step through the sizes while the editor is showing. The size follows the fingers directly (no animation), and the snap is instant.

**While editing, the caret keeps two lines of text between itself and the formatting toolbar.** Whenever the editor scrolls the caret into view — typing, Enter, moving the caret, a tap on a line, a tap below the text — it stops at least two lines (the editor's own line height) above the toolbar, not against it. When the editor shrinks while editing (on Android, the keyboard rising after the tap that started editing), the caret is scrolled back into view with the same clearance, never left under the keyboard.

**A tap on a line while reading starts editing exactly there, without moving the view.** The cursor goes where the tap landed and the text stays where it was; only then, if the toolbar or the keyboard would cover the cursor, does the view scroll just enough to keep the two-line clearance. Starting to edit never scrolls to where the cursor was before the tap (a QuKi opened from the list has its cursor at its saved position, or at the start when it has none, and the tap then moves it to the tapped spot), and the editor shrinking never scrolls to a cursor that was off screen. [Proposed — unconfirmed: "off screen" as the test for which cursor a shrink may scroll to.]

**A tap below the last line starts a line where the tap landed**, in reading or edit mode: blank lines are added down to that height and the caret goes to the start of the last one, so the user can write mid-page without hunting for the end of the text (the manifesto's velocity). The text above is untouched. Trailing blank lines with nothing typed after them are padding, not content: they are never saved or sent, so tapping a blank QuKi and typing nothing creates no QuKi. Once anything is typed after them they are part of the QuKi.

**The editor is spellchecked like an ordinary text field**, in rendered and plain-text mode alike, by the platform's own spellchecker (the device keyboard's on Android, the OS's or Electron's on desktop, the browser's on the web). On Android the keyboard capitalises the start of a sentence and autocorrects as the user has set it up to. Inline code and fenced code blocks are never spellchecked, whether collapsed or revealed. [Proposed — unconfirmed: the code exclusion, autocorrect on, and sentence capitalisation.] On Windows and Linux, right-clicking a misspelled word offers the spellchecker's suggestions and "Add to dictionary"; right-clicking anywhere else shows no menu, as before. [Proposed — unconfirmed]

The editor reports three events: content changed (which notifies auto-save), a link tapped, and a checkbox tapped.

### Coming back after being away

When the app has been **in the background — not visible — for 2 minutes**, coming back starts a new, blank QuKi, exactly as **New** does: the QuKi that was open is flushed first through the same safe path (if that fails, nothing changes and the save problem shows), the blank QuKi takes focus, and it is a new Back stop (§2a), so Back returns to the QuKi that was left, or to the QuKi list if that is where the user was. If the app stays open and visible but untouched, **no** new QuKi is created, however long it sits. Only time hidden counts, measured from the moment it was hidden to the moment it is visible again (page visibility on every platform, plus the native pause/resume lifecycle on Android), never a timer running in the background.

It does not trigger on launch, when coming back from Send's share sheet, or when text is shared in (share-in opens its own new QuKi, §8).

- `[Proposed — unconfirmed]` A Settings choice, **New QuKi after being away**: Off, 2 (default), 5, 15 or 30 minutes. The issue's choice of action (new QuKi or QuKi list) is not offered: Scott's decision names the new QuKi only.
- `[Proposed — unconfirmed]` "Coming back from Send's share sheet" is recognised as the app being hidden within 10 seconds of Send.
- `[Proposed — unconfirmed]` Time away during Settings → Change location (Android's all-files permission screen) does not count.
- `[Proposed — unconfirmed]` Leaving through a tapped link (the browser opens) counts like any other time away.

### Status strip

One thin strip at the bottom of the editor carries up to three slots, left to right: the **title**, the **bomb and time left**, and the **word count**. Each slot shows only when it applies, and the strip shows whenever at least one slot applies; with none, there is no strip. It sits **just above the formatting toolbar** while the toolbar shows, and at the editor's bottom edge in reading mode (where the hidden toolbar was), including with the Android keyboard up or down. It must never cover the caret or the line being typed: it sits inside the two-line caret clearance above the toolbar. Each slot is a small pill, background `--background-primary-alt`, text `--text-muted`, readable on top of text. Taps and the flip and pinch gestures pass through the strip. It works in rendered and plain-text mode, with the find bar open, on a locked QuKi and with Codex mode on.

- `[Proposed — unconfirmed]` **Title (left):** the QuKi's title, shown only while its top line is scrolled off screen. The title is what the QuKi list shows as the preview (§5): the first line that is not blank, leading `#` heading markers removed. It is cut with an ellipsis so the strip stays on one line, however long the title is or however narrow the screen. The top line counts as scrolled off when its bottom edge is more than **4 px above the top of the visible editor**, so it does not flicker at the edge. The title follows scrolling and edits and goes when the top line comes back. An empty QuKi has no title.
- **Bomb and time left (middle):** only when the QuKi has a self-destruct time (§4 "Self-destruct"): the bomb icon and the time left in the compact form (`59m 57s`, `2h 5m`, `1d 3h`), with no words. The slot's accessible name is the full sentence (*"Self-destructs in 59m 57s"*) and it is a `timer` for screen readers. It updates every second. `[Proposed — unconfirmed]` Once the time has passed it reads `now` until the QuKi goes to Trash.
- **Word count (right):** the optional word and character count below, controlled by its own setting. The setting controls only this slot, not the strip.

### Word and character count

An optional user setting, the **word count slot** of the status strip: the QuKi's word and character count, small, on a darkened background with light text in dark mode and the matching inverse in light mode, both from theme variables. It updates live as the text changes.

- `[Proposed — unconfirmed]` Off by default (the issue describes it as always present; Scott's decision made it optional, and off keeps the blank-canvas launch unchanged).
- `[Proposed — unconfirmed]` It also shows in reading mode, at the editor's bottom edge where the hidden toolbar was (the strip's placement above): the count matters most when deciding whether to Send, which is usually done from reading mode.
- `[Proposed — unconfirmed]` It counts the text Send delivers (trailing tap-padding excluded). **Characters** count everything, markdown markers, spaces and line breaks included, as user-perceived characters (an emoji or a letter with a combining accent is one), which is how character-limited destinations count. **Words** are whitespace-separated runs containing a letter or digit, after removing a line's leading block markers (`#`, `-`/`*`/`+`, `- [ ]`, `1.`/`1)`, `>`), so a lone marker is not a word and `**bold**` or `[label](url)` is one. Text without spaces between words (Chinese, Japanese, Thai) counts each run as one word.
- `[Proposed — unconfirmed]` Format: `N words · N characters`, singular for one. Background `--background-primary-alt`, text `--text-muted`.

### Modes

**Reading vs. edit mode is derived from editor focus** — nothing else. When the editor has focus the formatting toolbar is shown; when it doesn't, the toolbar is hidden. The mode toggle's icon doesn't show reading vs. edit mode (§4).

Opening a QuKi sets focus accordingly: **a new, blank QuKi takes focus** (edit mode), **an existing QuKi does not** (reading mode).

> **This is the defect that motivated the rewrite.** The app has no keyboard-visibility signal; it uses focus as a proxy for one. On Android the user can dismiss the keyboard without clearing focus, so the toolbar stays on screen with no keyboard under it, and the mode is wrong. The rewrite must drive this from a real keyboard-visibility signal, not from focus.

**A popup that hides the keyboard doesn't end editing.** On Android, tapping a misspelled word opens the spelling suggestions; the keyboard may close while they're open, but the formatting toolbar stays and the text stays as it was. When the suggestions close (one picked or dismissed) and the editor still has focus, the keyboard comes back. Dismissing the keyboard with Back or its own button still ends edit mode; switching apps or locking the screen with the keyboard up ends it too, and coming back doesn't bring the keyboard up. [Proposed — unconfirmed: the same holds for any other window of the app that takes focus while it stays visible, such as the keyboard picker, and a keyboard hide within 1 second of such a window opening or closing counts as the popup's.]

**Plain-text mode** is a separate, persisted toggle, orthogonal to reading/edit: it switches the entire QuKi to a raw text surface for bulk edits and raw pasting.

### Checkbox tap

Tapping a rendered checkbox toggles it in place. The marker is located by skipping any leading indentation, then reading six characters: `- [ ] ` becomes `- [x] `, and `- [x] ` or `- [X] ` becomes `- [ ] `. Anything else is ignored.

The toggle **preserves the cursor and does not scroll** — the tap didn't move the selection, so the view must not jump.

### Link tap

Opens the URL in the platform's default browser. Malformed URLs and missing handlers fail silently.

### Tags

A `#tag` typed in a QuKi's text is a link to a search. It is plain text: nothing is stored, no tag list or tag management exists, and the QuKi's text, auto-save, caret memory and sidecar are untouched by it (the manifesto's "no tags" holds: nothing is organised, the QuKi list's search is what is reached).

- **Drawn.** In rendered mode a tag is drawn in the accent colour of a link (`--tag-color`, a theme variable with a default in both theme blocks, as `--link-color`), by a decoration over the text; the document is not changed and no markers are hidden. It is not underlined. In plain-text mode nothing is drawn, as for every other element (§12): `[Proposed — unconfirmed]` a tag there is raw text and a tap on it only places the caret.
- **Tapped.** A tap on a tag does what a tap on a rendered link does: it acts in reading mode and in edit mode alike, the press does not move the caret or start editing, and it works on a locked QuKi. It saves first, through the same path as the QuKis button (the open QuKi is flushed; if that fails, nothing changes and the save problem shows), then opens the QuKi list with the search box filled with the tag as written (for example `#Work`) and the ordinary search run (§5 "Search"). The list's scope is the list's own (with Codex mode on, the open notebook). Back from the list returns to the QuKi, as after the QuKis button. `[Proposed — unconfirmed]` Where a tap on a link does not follow it, a tap on a tag does not open the list: a link whose caret is inside shows its source and is plain text, so a tag with the caret inside it, in edit mode, is plain text (the tap places the caret); a tap while text is selected only collapses the selection; and a press with Shift, Ctrl, Cmd or Alt held, or with a button other than the primary one, is ordinary text handling. A press that is dragged or long-pressed (text selection, its handles) does not open the list: the list opens on the click that follows a press, within a few pixels and about a second and a half. On desktop a click does what a tap does.
- **What a tag is.** `[Proposed — unconfirmed]` A `#` immediately followed by one or more letters (any Unicode letter or combining mark), digits, `_` or `-`, with these limits. The `#` is at the start of the line or follows white space or one of `( [ { " ' “ ‘ « * ~ | , ; : ! ? — –`; any other character before it (a letter, digit or `_`, as in `abc#def`; `/`, `=`, `&`, `#` or `\` as in a URL's `#fragment`, `&#39;`, `##tag` or `\#tag`) means it is not a tag. A trailing `-` or `_` is not part of the tag (`#work-` is `#work`), and neither is the sentence punctuation after it (`#work.` is `#work`, `#work's` is `#work`). It must contain at least one letter or `_` (`#1`, `#2024-01` are not tags); the setting below turns that off for digits. A `#` run that is `#` + space is a heading marker, not a tag; `#tag` at the start of a line with no space is a tag (the parser reads that line as a paragraph, not a heading).
- **Where.** Not in inline code, fenced or indented code blocks, a link's text or destination, an autolink or bare URL, a reference definition, an image's text or path, HTML or an HTML comment. Tags in headings, quotes, list and task items, emphasis and table cells (in a rendered table too) are tags.
- **Numbers.** `[Proposed — unconfirmed]` Settings → Notes has a switch, **Treat numbers like #2026 as tags**, off by default (§7). Off: `#2026` and `#1` are plain text. On: a `#` followed only by digits (and the other tag characters) is a tag too, with every other rule unchanged. The switch applies at once, with no reload, and is kept on the device with the other device settings.
- **Search.** A tag is found by the ordinary search (§5): its text is matched as a case-insensitive substring like any other text, so `#work` also finds `#workshop` and `#work` written inside other text. Core, the CLI and the MCP server need no tag handling.

### Auto-save

- **2 seconds** after the last change, debounced
- **every 30 seconds**, regardless
- **on app lifecycle** — inactive, paused, or detached
- **before** switching QuKis, opening the list, deleting, and sending

A save is skipped when the body is **empty** or **unchanged since the last write**. The empty-body rule is deliberate: it prevents a stray select-all-delete from destroying a QuKi, and it is what makes the delete flow safe (see below).

The QuKi's **file is created by its first save**, not when the editor opens.

A failed save (STORAGE_CONTRACT.md rule 18), and the other errors that share its banner, is shown **on whichever screen is active** — the editor, the QuKi list, Settings or Trash — since a save can fail in the background after the editor is left (the flush on opening the list). [Proposed — unconfirmed] The banner sits at the top of the window, above every screen's app bar, and pushes the screen down rather than covering any of its controls.

### Delete

**No confirmation** — matching the list's Delete action (§5 "The swipe tray"). Disabled for a locked QuKi (§4 "Lock").

The editor is cleared and the save target reset **before** the file operation begins, not after. This is load-bearing: the debounce and periodic timers run independently and could otherwise fire mid-delete and write the still-displayed body back under the same id, recreating the file that was just moved to trash. Clearing the body first makes any such write a no-op, because empty bodies are never saved.

Afterwards the editor lands on a blank new QuKi, and a snackbar reads **"QuKi moved to Trash."** for 1.5 seconds.

### Where the caret opens

 The caret position is saved with the QuKi (`caret`, STORAGE_CONTRACT.md rule 24) one second after the cursor last moved, and at once whenever the app leaves the QuKi: opening the QuKi list, opening another QuKi or flipping to one, New, Back, Delete, the app being hidden or paused, and quitting. Only the sidecar is written, never the QuKi's file, so moving the cursor never changes the list order. Opening a QuKi, from the list or by flipping, puts the caret at its saved position, clamped to the text's length; with no saved position it goes to the start. This holds in reading mode too, where the keyboard stays down and the caret is not shown until editing starts; a tap on a line then moves the caret to the tapped spot as usual, and the tap-below-the-text behaviour is unchanged. Flipping to a QuKi already visited in this session restores the caret and scroll position it had when it was left (§4 "Dog-ear and flipping").

### Dog-ear and flipping

A **dog-ear** (`dogEaredAt`, rule 24) is a mark that keeps a finger in a QuKi. A dog-eared QuKi shows a small icon, next to the lock icon where both apply. Any number of QuKis can be dog-eared, and a dog-ear never expires.

 The editing surface shows a folded corner at its top right. Tapping it dog-ears the QuKi; tapping it again unfolds it. (The app bar is full and its ordering has to stay.) The list's tray (§5) has the same action.

**Flipping.** A horizontal swipe in the editor loads another QuKi into the same editor, as switching QuKis always does (§2): no new screen.
- The **flip set** is the dog-eared QuKis, in the order they were dog-eared, oldest first. With none dog-eared, it is the QuKi list in its own order (§5).
- Flipping flushes auto-save first and stays put if that fails (the same safe path as New, §2a).
- Each QuKi flipped away from keeps its caret and selection while the app is open and gets them back when flipped to, so a line can be copied from one page and pasted into another.
- It keeps its scroll position too, and if its text changed meanwhile (edited from the list or the CLI) the remembered caret is moved with the edit instead of staying at the old offset. A QuKi not yet visited in this session opens at its saved caret (§4 "Where the caret opens") and, with none saved, at its start; nothing carries over from the page just left.
- **The page slides under the finger.** Once a horizontal drag is clearly under way the page moves with the finger and the next or previous QuKi's text comes in beside it, so there is no blank wait; releasing past about a fifth of the screen, or with a quick flick, completes the flip, and a shorter release snaps back. At either end the page resists and snaps back. With reduced motion on, the page does not follow the finger and the swap is instant.
- When the open QuKi is not in the flip set (a blank QuKi, or one that is not dog-eared while others are), a swipe in either direction enters the set at its first QuKi. The welcome screen over a blank QuKi is part of the blank QuKi: a swipe that starts anywhere on it flips the same way (a tap on its recent list still opens that QuKi, and a swipe that starts there does not).
- A swipe to the left goes to the next QuKi in the set, to the right the previous one. At either end nothing happens: the set doesn't wrap.
- A swipe never flips while text is selected or a selection handle is being dragged. Flipping keeps the mode (edit or reading) the user is in.
- **Unfold all** is an action in the QuKi list's app bar while any QuKi is dog-eared.

### Lock

A **lock** (`lockedAt`, rule 26) makes a QuKi really read-only through the app: it opens in reading mode, can't be put into edit mode, can't be changed by paste, toolbar or shortcuts, and can't be deleted (Delete here and the tray's Delete are disabled). A locked QuKi shows a lock icon in the editor and in its list row. Each locked QuKi has its own setting for whether checkbox taps still work (`lockAllowsChecks`).

Lock, Unlock and the checkbox setting are in the QuKi's Properties (§4), and Lock and Unlock are in the list's tray (§5).

### Self-destruct

A QuKi can be given a **self-destruct time** (`expiresAt`, rule 27). While it is open, the time left shows in the editor's **status strip** (§4 "Status strip"), beside a **bomb icon**. When the time passes, the QuKi goes to Trash like any delete (§6), never removed outright. **A self-destruct time beats a lock** (Scott's decision, 2026-12-10): the lock stops the user's delete, not the timer, so a locked QuKi still goes to Trash when its time passes, including one open in the editor. The check runs at app launch, on resume, when the list loads, on a timer while the app is open, and at the start of every CLI command and MCP tool call (rule 27). Nothing runs while the app is closed: an expired QuKi stays in the folder until the next check. It also runs while the QuKi is open: the QuKi moves to Trash, the editor resets to a blank new QuKi as Delete does, and the snackbar reads *"QuKi moved to Trash."*

The self-destruct time is set as a **duration**, in the QuKi's Properties (§4): the app turns it into an exact time (`expiresAt`) and the countdown counts down to it. (Scott's decision to try this, 2026-12-10.) The choices are 1 hour, 1 day and 1 week, plus a number of hours or days of the user's own, and **Never** to cancel one.

### Properties

Each QuKi has **Properties**, where all of its per-QuKi settings are visible and can be changed: **Dog-ear**, **Pin**, **Lock** and its checkbox setting, and **Self-destruct** (the duration, and the time remaining). (Scott's decision, 2026-12-10.) With Codex mode on it also shows the QuKi's notebook, with Move to notebook and Copy to notebook. It also shows when the QuKi was created and when it last changed. The list's More (…) opens the same Properties (§5).

It is an entry in the QuKi menu, More (…), in the editor's app bar and in the list's tray.

### Send

In order:

| Condition | Result |
|---|---|
| Body empty | *"Nothing to send — write something first."* (2s) |
| No destination available | *"No transports enabled."* (2s) |
| Exactly one destination | Fires immediately, no picker |
| Two or more | A picker sheet |

Content is flushed to disk before sending. On unexpected failure: *"Send failed — unexpected error."* (4s) with a **Retry** action. On completion, the destination's own message, or *"Sent!"* / *"Send failed."* — 2 seconds on success, 4 on failure, with Retry offered when the failure is retryable.

**In practice only one destination exists.** The registry contains exactly one entry — the system share sheet. There is no clipboard destination in the code. So the picker sheet can never appear, the two-or-more branch is unreachable, and the "no destination" branch only fires during the brief window before preferences finish loading. Enable/disable state is persisted per destination and defaults to on, but **no screen exposes it** — Settings has no section for it.

The share sheet itself splits by platform: **Android** goes through a small native channel issuing a plain send intent, deliberately avoiding the cross-platform package's result-tracking chooser, which had confirmed cases of targets silently losing the shared content. **Windows and Linux** use the cross-platform package.

> The rewrite drops the abstraction entirely — it wraps a single implementation behind a picker that can't appear and settings with no UI. Send becomes one action: the system share sheet where one exists, clipboard on Linux. **Note that clipboard-on-Linux is new behavior**, not something being preserved; today Linux calls the same share path as Windows. The empty-body guard and the flush-before-send stay.

### List auto-continue

Pressing Enter at the end of a list item **continues the list**: after `- item` the next line begins `- `; after `- [ ] item` it begins `- [ ] `. Enter adds exactly one new line carrying the marker and never an extra blank line, even when the list has blank lines between its items (Scott's decision, 2026-12-27). Pressing Enter on an item that is empty apart from its marker **exits the list** instead, removing the marker. This holds wherever the empty item sits, including straight after other items: `- item`, Enter, Enter gives `- item` followed by an empty line, never a blank line inserted above a still-present `- `. The same goes for numbered items and tasks.

An empty **indented** item moves out one level instead of ending the list outright: Enter on the empty `\t- ` in `- a⏎\t- ` gives `- a⏎- `, and a further Enter on that empty item ends the list. *[Proposed — unconfirmed]* — one level per Enter mirrors Shift+Tab, and keeps the outer list going for the common case of finishing a sub-list and carrying on with the parent.

**Backspace deletes the underlying markdown one character at a time**, exactly as in ordinary text, never a whole marker at once. This holds for every list item (bullets `- `, `* `, `+ `; numbered items `1. `, `1) `; checkboxes `- [ ] `, `- [x] `), for quote markers (`> `, nested `> > `, and quotes inside or around lists), and at any indentation. With the caret just before `buy` in `- [ ] buy milk`, Backspace removes the space, then `]`, then `[`, and so on. In the rendered view each step shows what is now in the text: once `- [ ]buy milk` is no longer a task it shows as a bullet followed by the literal `[ ]`.

### Toolbar toggle semantics

The list buttons — unordered, ordered, task — **convert in place** rather than stacking markers. Pressing ordered on a line that is already an unordered item replaces the marker; pressing it on a line that is already ordered removes it. Every pairing converts: unordered ↔ ordered ↔ task, in both directions, and each removes its own type.

All of this works identically on **indented lines**. A marker added to an indented line goes after the leading whitespace, preserving depth.

Ordered markers are removed regardless of their number, including multi-digit ones.

The inline-format buttons — bold, italic, strikethrough, code — **wrap a selection** when there is one, and when there isn't they insert the delimiter pair and **place the caret between them**.

Heading adds its prefix when absent and removes it when present. Prefix operations act on the line containing the caret.

For a **multi-line selection**, if every touched line already carries the marker being applied, the operation removes it from all of them.

### Text selection

Selection resolves against **rendered** text, not source, so hidden delimiters never truncate a selection:

- A word next to emphasis delimiters selects the word only, not the delimiters.
- A word inside a rendered link selects **the whole link label**.
- A bare autolinked URL selects **the whole URL**; an email address selects the whole address.
- Double-tap selects a word. Long-press selects a word or the entity containing it.
- Dragging a selection handle is **character-level, not word-snapped**.

A floating toolbar offers cut, copy, paste and select-all. It is dismissed by the next tap and must not leak when the screen is disposed.

### Paste

When the clipboard carries HTML (copied from a web page, a word processor, a rendered markdown view), the paste is **converted to markdown** in the app's own style and inserted at the caret, replacing any selection: `-` bullets and `1.` numbered items nested **one tab per level**, `- [ ]` / `- [x]` task items, `#` headings, `**bold**`, `_italic_`, `~~strike~~`, `` `code` ``, fenced code blocks (with the language where the page names one), `>` quotes, `[text](url)` links, GFM tables and `![alt](url)` images linking to the web URL (not downloaded). The conversion uses Turndown with the app's own rules for lists, tasks, strikethrough, code and tables.

Scripts, styles, comments, forms and other non-content markup are dropped, never converted or run. [Proposed — unconfirmed] Only `http(s):` and `mailto:` links are kept as links (others keep their text); only `http(s):` images are kept (a `data:` image would put its whole encoding in the QuKi); a link whose text is its own URL becomes the bare URL; a table with no header row takes its first row as the header; a `<b style="font-weight:normal">` wrapper (Google Docs) is not bold.

The paste goes in **exactly as plain text**, as before, when:

- the clipboard has no HTML;
- the HTML adds nothing to the plain text — compared ignoring whitespace and markdown escapes, the conversion equals the plain text (markdown source copied from a code editor that wraps it in coloured spans, or plain paragraphs) [Proposed — unconfirmed: this comparison is the test for "HTML that is just a wrapper"];
- the clipboard carries an image (image paste wins, see STORAGE_CONTRACT.md rule 12);
- a URL is pasted over selected text (it becomes `[selection](url)`, see the user guide);
- the paste is made with **Ctrl+Shift+V** (Cmd+Shift+V on macOS). Where that shortcut fires no paste event of its own, the clipboard's text is read and inserted.

### Insert

Insert puts something into the QuKi at the caret. It lives in the More (…) menu (§4, App bar) rather than on the formatting toolbar, which is full. Choosing **Insert** closes the menu and opens a small panel beside More, of the same look as the menu: icon-only, an accessible name on each entry, 44px touch targets, closing on a press outside, Escape or Android Back, and moving between entries with the arrow keys. The entries, in order: **Photo**, **Timestamp**, **Date**, **Link**. More entries (others) are added to the panel's registry, not to the panel's code.

- **Photo** opens the system's file chooser for images (on Android, the system's own picker, which normally offers camera and gallery). The chosen file goes through the same path as a pasted image (STORAGE_CONTRACT.md rules 10 to 12): it is written into `media/` under a generated name (the open QuKi's notebook `media/` with Codex mode on) and an ordinary relative `![](media/<name>)` link is inserted at the caret. No permission is needed beyond what a pasted image needs: the chooser hands the app only the file the user picked. No crop, rotate or compression: the file's bytes are stored as they are, exactly as for a pasted image. A file that is not PNG, JPEG, GIF or WebP is refused with a toast rather than stored under a wrong extension.
- **Timestamp** inserts the local date and time as plain text; **Date** inserts the local date. `[Proposed — unconfirmed]` Formats: `2026-12-12 14:05` (24-hour, no seconds) and `2026-12-12`, in the device's local time zone.
- **Link** (**Edit link** when the caret is in a link it can edit) opens a small dialog in the app's dialog style, titled the same as the entry, with two fields, **Link text** and **Web address**, and **Cancel** and **OK**. Cancel, Escape, a tap outside and Android Back close it as Cancel and change nothing. The address field asks the keyboard for a URL keyboard (no autocapitalise, autocorrect or spellcheck). Focus starts in Link text, or in Web address when the text is already filled in. Enter in either field is OK. **OK stays disabled until the address has something in it.** On OK, `[text](address)` is written at the caret, replacing a selection; a selection is prefilled as the text. It is one undo step, autosaves, and needs no other change to how links render or open.
  - Writing the link: a `[`, `]` or `\` in the text is backslash-escaped (the backslash-escape rule in §12), so the text always ends the label where the user meant; a line break in the text becomes a space; empty text uses the address as the text. `[Proposed — unconfirmed]` Other markup characters in the text (`*`, `_`, backticks) are left alone, so emphasis typed in the text still works; escaping them would show the backslashes in the drawn link, which draws the label as written.
  - `[Proposed — unconfirmed]` The address: surrounding spaces are dropped; a bare domain such as `example.com` or `www.example.com/page` gets `https://` added (a bare domain is dotted hostname labels ending in 2 or more letters, with an optional port, path, query or fragment, and not ending in a common file extension such as `.md`, `.png` or `.pdf`, which stays a relative path); an address with a scheme (`mailto:`, `tel:`, `https://`, `http://`), a path (`notes/today.md`, `./a`, `../a`, `/a`), `#` or `?` is left as typed. Whitespace, control characters, `<`, `>` and backslashes in the address are percent-encoded (`%20` ...), and parentheses are percent-encoded when they are not balanced, so the link always parses as one link. Angle-bracket destinations (`<a b>`) are not written, because the editor opens a link from its destination's raw text.
  - **Edit link**: found with the editor's markdown syntax tree. The caret (or a selection) must lie inside an inline link `[text](address)` or `[text](address "title")`, not at its very edge (a caret before the `[` or after the `)` is outside it). The dialog is prefilled with the link's visible text (escapes resolved, emphasis and code marks dropped) and its address (angle brackets and escapes resolved). OK changes only the part the user changed: an unchanged text keeps the label exactly as written (emphasis included), an unchanged address keeps the destination as written, and a title is kept. A changed text is written as plain text. OK stays disabled if the address is emptied. **Remove link** replaces the whole link with its label as written, so the text stays and the link markup goes; it is one undo step. `[Proposed — unconfirmed]` Reference-style links (`[text][name]`, `[text]`), autolinks (`<https://…>`), bare web addresses, images, and anything in code are not editable here: Link adds a new link at the caret as it would anywhere else.
- An insert goes in at the caret and replaces a selection the way typing does, leaving the caret after the inserted text. The view moves only to keep the caret visible. Undo and redo treat one insert as one step. Auto-save saves it like any edit. Inserting into a blank QuKi (including the welcome screen's) starts it like typing does, with the usual first save.
- The panel is disabled for a locked QuKi.
- In edit mode, pressing More must not take focus from the editor, and after an insert the editor has focus again with the keyboard up (the menu itself still takes focus while it is open, as the More menu always has). `[Proposed — unconfirmed]` In reading mode, an insert goes in at the stored caret and the QuKi stays in reading mode (no focus, no keyboard); a tap enters edit mode at the tapped spot, which an insert has no equivalent of.

### Find in page

Find searches the open QuKi's text to locate something: a URL, a name or a paragraph in a long captured article. It is a navigation tool in reading mode as much as a writing tool in edit mode. Entry points: **Find** in the More (…) menu (§4, App bar), icon-only with an accessible name, placed right after Insert and above the separator, editor only (the list's tray menu does not have it); and the shortcut `Ctrl+F` (`Cmd+F` on macOS). It is not on the formatting toolbar, which is full.

- **The find bar** is a strip inside the QuKi editor screen, directly below the app bar, over the top of the text (not a dialog). It holds a text field, a count (`3 of 12`, or `No matches`; blank while the field is empty), **Previous match** and **Next match** buttons, a **Match case** toggle (`aria-pressed`, off by default) and **Close**. The buttons are icon-only with accessible names and do not take focus from the field (so Android's keyboard stays up). It opens with the field focused and its text selected; when the editor has a selection on a single line, that text is put in the field, otherwise (no selection, or a selection spanning lines) the field keeps what it had.
- **Keys in the field:** Enter goes to the next match, Shift+Enter to the previous, Escape closes. Wrapping past the last match goes to the first, and back from the first to the last. `Ctrl+F` with the bar open puts the cursor back in the field.
- **Android Back** closes the bar first (it counts as the topmost thing, like a dialog, §2a rule 1). Going to another screen (the list, Settings) or loading another QuKi (opening, flipping, New) closes it without returning focus.
- **Matching** runs on the QuKi's text, the markdown source the editor holds, as plain substrings: no regular expressions, no replace. Case-insensitive by default using JavaScript's Unicode case folding (`é` matches `É`); Match case makes it exact. An empty query matches nothing. A match never spans a line break (a query containing one finds nothing). `[Proposed — unconfirmed]` Matches do not overlap: `aa` in `aaa` is one match, as in other editors; adjacent matches (`ab` in `abab`) are both found. The bar follows the text if it changes while the bar is open.
- **Current match and highlighting.** Matching updates as the user types. The current match starts as the first one at or after the editor's caret (the start of the selection), wrapping to the first; while the user keeps typing, the same match stays current as long as it still matches. Every match in the drawn text is marked, and the current one distinctly, with marks over the text and never a line background (the selection layer sits behind the text), using the theme variables `--text-highlight-bg` (matches) and `--text-highlight-bg-active` (the current match, which also gets an outline in `--text-accent`). The current match is scrolled into view (centred when it was off screen; left alone when already visible).
- **Nothing is written.** Searching changes no text, no selection or caret, no undo history and no modification time, and triggers no auto-save. `[Proposed — unconfirmed]` The editor's caret does not move to the current match, so no caret mark is saved and the caret keeps meaning what the user did (the match is shown by the highlight alone); the caret is only the place a search starts from. Closing leaves the caret where it was.
- **Hidden text.** In rendered mode the live renderer hides some of the QuKi's text (a link's URL, a heading's `#`, emphasis markers, an image's path). Such text is searched like any other. `[Proposed — unconfirmed]` While a match is current, the element holding it is shown as source, exactly as if the caret were in it (a link shows `[text](url)`, a bold word shows its `**`), so the user sees what matched; it collapses again when the current match moves elsewhere or the bar closes. Matches elsewhere in hidden text are counted and stepped to but are not drawn until they become current. Plain-text mode hides nothing, so nothing is revealed.
- **Edit mode and reading mode.** Only the drawn lines can be marked: text outside the screen is marked as it scrolls into view. While the field has focus the editor is not focused, so it is in reading mode on every platform (the formatting toolbar hides); the keyboard's show and hide, which on Android otherwise decide edit mode, are ignored while the bar is open. On close, if the editor was in edit mode when Find was chosen, the editor is focused again with the keyboard up (as after Insert); if it was in reading mode, nothing is focused and the keyboard is down. A locked QuKi can be searched; closing does not focus it.
- **Android layout.** The bar is at the top of the screen, so the keyboard does not cover it; the editor below it shrinks as it does for the keyboard. Typing goes through the field's ordinary text input.
- Nothing leaves the device.

### Programmatic updates

Setting the editor's value programmatically **resets the caret to the start**, **does not fire the change event** and **clears undo and redo history** — the first is what stops a load from triggering a save; the last stops Undo from putting the previous QuKi's text into this one. In-place edits that must keep the caret, such as a checkbox toggle, use a separate path that preserves the selection and stays undoable.

A literal tab renders at roughly **four times the width of a space**, in both rendered and plain-text modes.

### Keyboard shortcuts — Windows and Linux only

`Ctrl+T` sends. `Ctrl+N` creates a new QuKi.

`[Proposed — unconfirmed]` `Ctrl+F` (`Cmd+F` on macOS) opens Find (§4, Find in page) on every platform with a keyboard except Android, in the web version too: the browser's own find cannot see text the editor has not drawn, so the app takes the key while the editor is showing. On the QuKi list and other screens the key is left to the browser.

---

## 5. The QuKi list

Titled **QuKis**, with a back button — unlike the editor, this screen is pushed. Actions: New, Help, Settings. The list refreshes from the folder each time it opens.

### Search

A rounded, filled field with a search icon and a clear button that appears once there's text. It starts empty each time the list opens, except when it is opened by a tap on a `#tag` in a QuKi (§4 "Tags"), which fills it with that tag. It filters on **every keystroke** with no debounce, trimmed, case-insensitive, matching anywhere in a QuKi's full body. Results from a superseded query are discarded.

While the field has text, each result row shows where the QuKi matched, with matches highlighted in `--text-highlight-bg`:

- If the first match is in the QuKi's first non-blank line, the row shows a **snippet** of that line, with every match on it highlighted.
- Otherwise the row shows the normal **preview** as a title, with any matches in it highlighted, and below it, in muted text, a **snippet** of the line holding the first match, with every match on that line highlighted.

A `#tag` has no search of its own: it is searched as ordinary text, case-insensitively, as any other word (`#work` also matches `#workshop`).

Each of those lines stays on one line, cut with an ellipsis if it overflows. With the field empty, rows show the normal preview only.

[Proposed — unconfirmed] The snippet's details: leading block markers (quote, heading, list bullet, task box) and inline markers (bold, italic, strikethrough, code-span backticks, link brackets and targets) are stripped, keeping markers inside code spans and `_`/`*` inside words; a match that lies entirely in stripped markup shows that line unstripped instead. A line longer than 80 characters is cut to about 80 around the match, starting up to 20 characters before it, at word boundaries where there are any, with `…` on each cut side. A match spanning a line break is highlighted to the end of its first line.

### Rows

Newest first by modification time. Pinned QuKis come first, the most recently pinned first (`pinnedAt`, rule 24). The rest follow the list's **order setting** (§7 "Notes"), which each notebook has for itself, and the main list too: **Newest first** (the default) or **Manual**. In Newest first, a long-press and then a drag on a row puts a QuKi in its new place by giving it a sort time between its new neighbours' times (`sortAt`, rule 24), which the list uses instead of the QuKi's modification time until the QuKi next changes; after that it goes back to the top like any edited QuKi. (Scott's decision to try this, 2026-12-10.) The file's own modification time is never touched. In Manual, the same drag puts the QuKi in a fixed place (`order`, rule 24) that edits don't change, and a QuKi with no place yet, a new one for instance, sits at the top, newest first. (Scott's decision, 2026-12-10.)

Each row shows a **preview**: the first non-blank line, with any leading heading markers stripped, truncated to 80 characters with an ellipsis. A QuKi with no text shows `(empty)`. [Proposed — unconfirmed] A QuKi whose file could not be read shows **"Could not read this QuKi"** instead, in the error text colour and italic, never `(empty)` (Scott's issue #640); the failure is written to the failure log by operation name only, with no text or filename, and the row can still be opened and deleted as before. The same applies to Trash rows and to the recent list on the welcome screen. If the list itself cannot be loaded, it shows "Could not load your QuKis." and Trash shows "Could not load Trash.", each recorded in the failure log. The preview is read from the file per row, so opening the list reads every QuKi's body.

Opening the list, or a search, never flickers: the rows already on screen stay until every new row and its preview has been read, then the whole list is replaced in one step — no blank list and no placeholder previews in between. [Proposed — unconfirmed: keeping the previous rows on screen while the fresh ones are read.]

Below it, a **relative timestamp** (see §9).

A row shows a small icon on the right for each mark it has: dog-ear, pin and lock. A pending self-destruct is not one of them: the **bomb** icon (the same one as in the editor's status strip) and the time left in the strip's compact form (`59m 57s`, `2h 5m`, `1d 3h`) follow the row's age on the same line, e.g. `5 min ago  [bomb] 59m`, in the muted text colour. The line never wraps, with Codex mode on or off, in search results and on a locked row. The bomb's accessible name is the full sentence (*"Self-destructs in 59m 57s"*) and it is a `timer`. The time updates once a second while the list is showing, in place, without redrawing the list. `[Proposed — unconfirmed]` Once the time has passed it reads `now` until the row leaves the list.

Tapping a row opens that QuKi and returns to the editor. **Swiping right-to-left reveals the row's tray of actions** (below). There is no short or long swipe.

### The swipe tray

A right-to-left swipe slides the row aside to reveal a tray of actions, like layers in a painting app. Delete is one of them. Rename is not an action: it would write into an existing QuKi, which the storage contract forbids. A tap anywhere else, or swiping the row back, closes the tray. (Scott's decision, 2026-11-26.)

 The actions, in this order: **Dog-ear** (or **Unfold**), **Pin** (or **Unpin**), **Lock** (or **Unlock**), **Move to notebook**, **Copy to notebook**, **More (…)**, then **Delete** last and set apart from the rest, as in §4. **Dog-ear**, **Pin** and **Lock** are always there; **Move to notebook** and **Copy to notebook** appear only with Codex mode on (§7). **More (…)** (Scott's suggestion, 2026-12-10) opens the same QuKi menu as the editor's More (…) (§4).

**Delete** has no confirmation and shows the *"QuKi moved to Trash."* snackbar. If the deleted QuKi was the one open in the editor, the editor resets to blank. It is disabled for a locked QuKi.

 On desktop the tray also opens from a right-click on the row, since a drag-swipe is awkward with a mouse. Touch stays a first-class way in.

### Notebooks

 Only with Codex mode on (§7). The QuKi list's top bar shows a narrow tab for each notebook once there is more than one notebook (with one notebook it shows only the "+" tab, so a second notebook can be made), labelled with a one or two character **label** (A, B, C …). A notebook keeps its label when notebooks are reordered; a new notebook gets the next free letter, and the label can be changed. A notebook can also have a **name**, shown in menus such as Move to notebook and on a long-press of its tab, never on the tab itself. Each notebook has a **colour**, shown on its tab: assigned in rainbow order by default, changeable, and chosen to read in both the light and dark themes. The current notebook's tab is highlighted, and tapping a tab shows that notebook's QuKis. (Scott's decision to try this, 2026-12-10.) A notebook is a marked subfolder of the main folder (STORAGE_CONTRACT.md rule 28), so everything on this screen works within the current notebook: search, pins, order, the tray, and Trash. New QuKis are created in the current notebook. With Codex mode off, the list is a single list of every notebook's QuKis (§7).

 A "+" tab at the end of the bar offers **New notebook** (an empty folder inside the main folder, named by the user) and **Import a folder** (copies an existing flat folder of `.md` files into the main folder as a notebook); the web version, which has no folder picker, offers New notebook only. A long-press on a tab offers rename, change label or colour, move left or right, and **Remove**, which asks whether to move the notebook's QuKis into the main folder or to leave them where they are, in which case the notebook's marker is removed and its QuKis leave the list; nothing is ever deleted.

**Move to notebook** and **Copy to notebook** (the tray and the QuKi's Properties) open a list of the other notebooks, each with its label, colour and name. Move takes the QuKi, with its marks except its place in the list, out of this notebook and into the chosen one; Copy puts a new QuKi with the same text and no marks in the chosen notebook and leaves the original alone (STORAGE_CONTRACT.md rule 31). The images a QuKi links come along. A snackbar confirms, *"Moved to B."* or *"Copied to B."*, with no undo, and a locked QuKi can be copied but not moved, since a move takes it out of the notebook it is locked in.

### Empty states

- No QuKis at all: *"No QuKis yet.\nTap + to capture your first thought."*
- No search results: *"No results for "<query>"."*

`Ctrl+N` creates a new QuKi here too, on Windows and Linux.

---

## 6. Trash

Titled **Trash**, reached from Settings → Trash. Refreshes on open. Same preview and timestamp treatment as the QuKi list.

- **Tap a row** → *"Restore note?"* with Cancel / Restore. Restoring moves the QuKi back, refreshes the list, and closes the screen.
- **Swipe** → confirmation, then permanent deletion.
- Empty: *"No notes in Trash."*

> The rewrite adds a **30-day hold** purged at app launch, and an **empty-trash** action. The deletion timestamp must be recorded when a QuKi is trashed — it cannot be derived, because moving a file preserves its modification time.

A QuKi trashed by a self-destruct (§4) is in Trash like any other. A trashed QuKi keeps its marks, and restoring it brings them back except the self-destruct time, which is cleared (STORAGE_CONTRACT.md rule 27). Each notebook has its own Trash, and with Codex mode off the Trash screen lists every notebook's trashed QuKis together.

---

## 7. Settings

Sections with small uppercase, letter-spaced, accent-colored headers:

| Section | Contents |
|---|---|
| **Appearance** | Theme — displays `System`, not adjustable. **Text size** — a few fixed steps, not a slider: Teeny, Small, Normal (default), Large, Extra large, Huge (see below). **Word and character count** — an on/off setting (§4 "Word and character count"). |
| **Storage** | Current location. App storage shows *"Files will be removed on uninstall. Change location."* in the error color; filesystem storage shows the path over up to two lines. Below it, **Change location**. |
| **Notes** | **Trash**. **New QuKi after being away** (§4 "Coming back after being away"). **List order**, for each notebook and for the main list: Newest first (default) or Manual (§5 "Rows"). `[Proposed — unconfirmed]` **Treat numbers like #2026 as tags**, an on/off switch with a short explanation, off by default (§4 "Tags"). |
| **Codex mode** | One switch for the notebook navigation interface (see "Codex mode" below). |
| **Sync** | *"No sync backends installed"*, disabled |
| **About** | App name and version. **Tapping copies the version string to the clipboard** and confirms with *"Copied to clipboard."* |

There is **no section for send destinations**, despite the per-destination enable/disable preference existing in code. Nothing can reach it.

### Text size

Sets the editor's text size only; app chrome, the QuKi list and Settings keep their sizes. Normal is the editor's original 16px. The choice applies immediately and persists across launches. Headings, list and quote indentation, the list-marker gutter, the hanging indent of raw list lines and the caret's two-line clearance above the toolbar all scale with it (they are sized in `em` or measured from the rendered text).

- The steps are Teeny 12px, Small 14px, Normal 16px, Large 19px, Extra large 22px and Huge 26px. (Scott's decision, 2026-12-10.)
- `[Proposed — unconfirmed]` Stored in the WebView's `localStorage` on every platform, beside "Delete orphaned images", rather than in Electron's preferences file or Android's settings file.
- `[Proposed — unconfirmed]` **Pinch.** A two-finger pinch on the QuKi editor (§4, Editing surface) changes the size live, snaps to the nearest step on release and saves it here. The setting is the only record of the size: a pinch never stores a size of its own, and it reads back the same after a restart. Teeny and Huge are the limits.
- `[Proposed — unconfirmed]` **Desktop.** Ctrl+wheel and a trackpad pinch do the same. Ctrl+Plus (or Ctrl+Equals), Ctrl+Minus and Ctrl+0 step up, step down and reset to Normal, each with the same toast, while the editor is showing (Cmd in place of Ctrl on macOS). They do nothing on the list and other screens, where the browser's own keys are left alone. The packaged Electron app has no application menu and so no zoom binding of its own; an unpackaged development run has Electron's default menu, whose zoom entries the app's key handler pre-empts, so there is one behaviour.
- `[Proposed — unconfirmed]` **Preview.** Under the Text size row, Settings shows a sample (a heading, a line of text, a list line that wraps under its own text, and a line of code) at the chosen size, laid out with the same line height and `em` ratios as the editor, and a stepper (**Smaller text** and **Larger text** buttons, 44px targets, with the step's name and pixel size between them) beside the existing selector. Choosing a step by either control updates the sample and applies the size straight away, as before. If a pinch changed the size, Settings shows the new step the next time it is open.

### Codex mode

One switch, off by default, turns on the **notebook navigation interface** (§5 "Notebooks"): the tabs and Move to notebook. (Scott's decision, 2026-12-10; "Codex mode" is the working name, picked so it doesn't carry a notebook app's expectations.) The switch carries a short explanation and a link to a help page.

Everything else is always available, with the switch off: **dog-ears** and flipping, **pins**, dragging a QuKi to a new place and the list order setting, **locks**, **self-destruct**, the caret reopening where it was left, the text sizes, and any tap-below-the-text setting. (Scott's decision, 2026-12-10.)

**With it off, the app is a single list, as today, and nothing disappears:** the list shows every QuKi from every notebook. A QuKi from another notebook opens, edits and deletes in place, and new QuKis go to the main folder (Settings → Storage).

 Turning it off hides the tabs and shows every notebook's QuKis in the one list. It deletes nothing, and the tabs are back when it is turned on again. The notebook tabs only appear once there is more than one notebook; with one notebook only the "+" tab shows.

### Help dialog

Reachable from both pages. Shows the app icon, name and version — **tapping the version copies it** — then four rows, each with an icon, a title, a one-line description and a button: **Documentation** (emphasised), **Discord**, **GitHub**, and **Buy me a coffee**. Each opens in the external browser. Under the rows is a footer of four small icon links, each with an accessible label and a tooltip: **What's new** (the GitHub releases page), **Credits** (opens the credits dialog), **Privacy** (the docs site's privacy page) and **GitHub**. A **Close** button sits bottom-right. The dialog is modelled on BojuBot's About dialog.

The copied text is the version string for bug reports: `QuKi Notes <version> (branch <branch>, built <UTC time>) · <operating system>`. The operating system comes from the browser's user-agent string: Android with its version (`Android 14`), otherwise just `Windows`, `macOS`, `Linux`, `iOS` or `ChromeOS` (Windows and macOS freeze their versions in the user-agent string, so none is given). It is left out when the user agent is not recognised.

**Report a problem**: a **Report a problem** row ("Bugs, ideas or feedback.", button **Report**) takes the GitHub row's place, so the rows are Documentation, Discord, Report a problem and Buy me a coffee, with GitHub only in the footer. Its button closes the dialog, then opens the report form (§7 Diagnostics).

Close, Escape, a tap outside the dialog and Android's system Back close it; focus returns to the button that opened it.

### Credits dialog

Opened from the footer's Credits icon. Shows sections of entries (a name, an optional one-line detail, an optional link), then a notice line at the end. The content is `project/src/credits.json`: a list of sections, each a title and its entries, plus the notice. The sections are **Created by**, **Inspired by** and **Built with** (the dependencies that ship in the web, Android and desktop builds, each with its licence in the detail line), whose last entry is **Licence texts** ("Every package above, with its full licence"), a link to the web app's `THIRD_PARTY_NOTICES.txt`, so on every platform it opens in the external browser and needs a connection.

**Every build ships a `THIRD_PARTY_NOTICES.txt`** holding the licence text of the third-party packages that build contains: the web build emits it (and caches it for offline use, so it opens as plain text with the network off; the Android and desktop apps bundle that same web build, and the Android file also lists the native Android libraries), and the `quki` command-line tool and the `quki-mcp` server each ship their own, listing what is bundled into them. A build fails when a shipped package has no licence text.

The list rolls slowly upward at a constant speed (30 px per second, at least 5 s per pass) from just below the visible area until the last line reaches the middle, fades out over 2 s, and starts again. A mouse resting on the list does not stop it. Scrolling the wheel, touching or clicking the list, putting focus on a link, or pressing ArrowDown stops the roll and leaves a plain scrollable list from the top, to be read at the reader's own pace. With the system's reduced-motion setting on, it never rolls and is a plain scrollable list. Reopening starts again from the top and rolls again.

Links open in the external browser. Escape, the **Close** button, a tap outside and Android's system Back close it and leave About open; a second Back or Escape then closes About.

- `[Proposed — unconfirmed]` The About dialog's footer icons and the Credits dialog's Close button are 44px touch targets (BojuBot's are 28px, which is small for a phone).
- `[Proposed — unconfirmed]` The Credits list's height is the smaller of 340px and half the screen height, and the About dialog scrolls when the screen is too short to show it whole.
- `[Proposed — unconfirmed]` The roll also stops on a touch of the list and on focus reaching a link (BojuBot's stops on a mouse press, the wheel and ArrowDown only), since a phone has no wheel and a list cannot scroll by touch while it is moving.
- `[Proposed — unconfirmed]` The credits' content: the three section names, the entries, and the notice wording are a first draft for Scott to edit.

### Diagnostics

The **Diagnostics** section of Settings holds the **Failure log** row and the **Report a problem** row. The Failure log row is absent on a device that keeps no log (storage unavailable); Report a problem is always there.

**The failure log** records what an unexpected error leaves behind, so a failed save can be diagnosed afterwards. It stays on the device, is **never sent automatically**, and **never contains QuKi text or filenames**. Nothing is written until something fails.

- **What is logged:** a failed auto-save or overwrite; a save conflict (the file changed or vanished underneath a save, and whether the save was a forced overwrite); a storage operation that threw (read, write, rename, stat, list, remove or create folder; a file that merely does not exist is not a failure); an unexpected error the app caught and handled (a toast, a banner, a skipped item); an uncaught exception or unhandled promise rejection; and, on Windows and Linux, failures and crashes of the main process.
- **What an entry holds:** only the time, the kind, the operation's name (a fixed word chosen in the code), the error's name and code, where an uncaught error came from (the app's own bundle file, line and column), the app version, the platform, the storage backend and which process. The error's message is kept only when it is text a system wrote with fixed words (an operating-system error such as `EACCES: permission denied, open`, a browser storage error such as `QuotaExceededError`, one of the JavaScript engine's stock messages, or a crash reason). Any other message, which could carry QuKi text or a filename, is dropped, and an entry is rebuilt from these fields whenever it is stored or read, so nothing else can ride along.
- **Where it is kept:** outside the QuKi folder (so never in an export): on the web and Android, in the app's own browser or WebView storage; on Windows and Linux, in a file in the app's own data folder, written by the main process.
- **View, copy, clear:** tapping the **Failure log** row opens a panel (the row's `aria-expanded` follows it) with a note that the log is on this device only, is sent only if ticked in a problem report and shown there, and holds no QuKi text or filenames; then the log as text, oldest first, one line per entry, or *"No failures recorded."*; then **Copy** (toast *"Copied to clipboard."*; *"Could not copy the failure log."* on failure) and **Clear** (toast *"Failure log cleared."*, and the panel then shows the empty log; *"Could not clear the failure log."* on failure). The log is read when the panel is opened, never in the background, and the panel closes when Settings is left.
- The log is capped at 200 entries and 64 KB, the oldest dropped first. A failure that repeats unchanged is written at most once a minute, so a retrying save cannot push everything else out. Resize-observer loop warnings are not logged.

**Report a problem** opens a form over the current screen, from Settings → Diagnostics or from the About dialog's **Report a problem** row (§7 Help dialog), which closes About first. Everything is pre-filled, everything that could hold personal data is editable, and nothing leaves the device until the user taps **Send**. QuKi text is never put in a report automatically.

| Field | Behavior |
|---|---|
| **Type** | Bug (default), Feature request or Feedback; it changes the placeholder text and the issue template the report follows. |
| **Title** | One line, up to 256 characters; the issue title is the type's prefix (`[BUG]`, `[FEATURE]`, `[GENERAL]`) followed by it. |
| **Description** | Free text. |
| **Details** | A box pre-filled with the version string for bug reports (§7 Help dialog, without the operating system) and `Platform: <platform>`, with the hint *"Filled in for you. Edit or remove anything you would rather not share."* |
| **Include recent log** | A checkbox, **off** by default. Ticking it shows the recent failure log in an editable box before anything is sent, and the report carries the box as edited. Disabled, with *"This device keeps no failure log."*, when there is none. The hint says the log holds error types, codes and times, never QuKi text or filenames, but may hold personal details, so check it. |

Below the fields a **public notice** reads: *"Send files your report as a public GitHub issue, so anyone can read it. You do not need a GitHub account. Do not include anything private. For private matters, use Email instead."* with a link to the privacy policy.

Buttons:

- **Send** posts the report through the report relay, which files it as a public GitHub issue on the project's repository for the user, so **no GitHub account is needed**. While it is in flight the button is disabled and reads *"Sending…"*. On success the form is replaced by **"Sent. Thank you!"** with a link to the new issue (*"issue #N"*) and a Close button. Send needs a title and a description: without them it shows *"Add a title first."* or *"Add a description first."* and focuses the empty field.
- **Open on GitHub** opens GitHub's new-issue page in the browser with the matching template, title and body filled in; the same title and description are required.
- **Copy report** puts the title and body on the clipboard (toast *"Report copied. Paste it wherever you want to send it."*; *"Could not copy the report."* on failure); it takes whatever is there.
- **Email instead (private)** opens the user's email app addressed to the project's support address with the report as plain text; it takes whatever is there. It is the private route.
- **Close** discards the form. Escape, a tap outside the form and Android's system Back close it too; focus returns to what opened it. Tab stays inside the form.

**When Send fails** the form stays open with everything typed, the error is shown under the notice, and the other three routes stay available, so a report is never lost. Send is attempted once, never retried. On Windows and Linux the main process makes the request; on Android the native HTTP layer does; on the web the browser does. Offline, or when the relay does not answer in time, is the first case below; Open on GitHub and Email instead still open the browser or mail app, and Copy report works without any network.

- No reply (offline, blocked, or no answer within 20 s): *"Couldn't reach the report service. Check your connection and try again."* followed by *"Use Open on GitHub, Copy report or Email instead."*
- Too many reports in the last minute: *"Too many reports were sent in the last minute. Wait a moment and try again."* and the same pointer to the other routes.
- A part of the report empty or too long: *"<The title | The report text (description, details or failure log) | The report type> is empty or too long. Fix it and try again."*
- Report too long for the relay: *"The report is too long to send. Shorten the details or the failure log and try again."*
- Sending switched off at the relay: *"Sending reports is switched off right now."* and the pointer.
- GitHub did not accept it: *"GitHub didn't accept the report just now."* and the pointer. The relay's own fault: *"The report service had a problem."* and the pointer.
- Anything else: *"The report couldn't be sent (error NNN)."* and the pointer.

 The implementing agent's choices in the form:

- The 20-second timeout; the log box offering the last 80 lines; the field order, button order and the wording of the labels and messages above.
- A report over the relay's limits (65,000 characters of body, 256 KB request) is not refused: the log is dropped first (the Sent screen then says *"The failure log was too long and was left out."*), then the body is cut with a visible note (*"The report was too long and was cut to fit."*).
- Open on GitHub and Email instead are held to link-length limits (about 7,000 and 1,800 characters): the log is dropped first, then the body is cut with a note to use Copy report.

---

## 8. Share-in

When another app shares text to QuKi Notes, the text becomes a new QuKi immediately and opens in the editor. **No screen is ever pushed** for this.

Both paths are handled: text shared while the app was closed, and text shared while it's already running. Multiple shared items are joined with a blank line between them; non-text items are ignored. On failure: *"Failed to save shared content."* (4s).

---

## 9. Relative timestamps

| Age | Display |
|---|---|
| Under a minute | `just now` |
| Under an hour | `N min ago` |
| Under a day | `Nh ago` |
| Exactly one day | `Yesterday` |
| Same calendar year | `Jan 7` |
| Earlier year | `Jan 7, 2025` |

---

## 10. Window state — Windows and Linux

Window position and size are stored as four preferences and restored at launch, before the first frame. If any is missing, the OS places the window instead.

Bounds are saved on **move, resize and close** — on the completed-gesture events, not continuously, so a drag doesn't hammer the preference store.

---

## 11. Theme

Follows the system light/dark setting. **Corrected 2026-09-18:** the Flutter app's palette was always described as GitHub Primer High Contrast but never actually matched it — the values below were hand-transcribed from the Flutter app's `ColorScheme` at some point and drifted from the real thing. The table now reflects the actual Primer Dark High Contrast primitives (`@primer/primitives/dist/css/functional/themes/dark-high-contrast.css`, via Scott's own `ScottKirvan/GitHubDHC` Obsidian theme, which implements it accurately) for dark mode, and GitHub's standard Light Default primitives for light mode — Primer does not ship a materially different "light high contrast" variant the way it does for dark. **This is now the actual target — the rewrite should carry these values, not the ones previously recorded here, and not the Flutter app's current on-screen colors where the two disagree.**

| Role | Light | Dark |
|---|---|---|
| Surface | `#ffffff` | `#010409` |
| Surface, subtle | `#f6f8fa` | `#151b23` |
| Text | `#1f2328` | `#ffffff` |
| Text, muted | `#59636e` | `#b7bdc8` |
| Accent | `#0969da` | `#71b7ff` |
| Accent, emphasis | `#0550ae` | `#a5d6ff` |
| Danger | `#cf222e` | `#ff9492` |
| Border | `#d1d9e0` | `#b7bdc8` |

Accent is the base link/interactive color (Primer's `fgColor-accent`); Accent-emphasis is its hover/stronger-state shade — darker in light mode, lighter in dark mode, both taken directly from Primer's own hover values rather than invented. The previous table had light mode's Accent and Accent-emphasis swapped relative to their actual Primer roles.

---

## 12. What the editor renders

Twenty element kinds, from the parser:

`h1`–`h6`, bold, italic, strikethrough, inline code, unordered lists, ordered lists, checked and unchecked task boxes, images, links, autolinks, blockquotes, horizontal rules, and backslash escapes.

Block indentation and nested blockquote depth are tracked per line and rendered as real layout indentation.

**Heading sizes.** All six heading levels render bold, at 1.6em (h1), 1.35em (h2), 1.15em (h3), 1em (h4), 0.875em (h5) and 0.85em (h6) of the text size, so each level is smaller than the one above it and h4 is told apart from body text by its weight alone. The sizes scale with the Text size setting (§7).

**Links in headings.** A link (or bare URL, or image) drawn inside a heading takes that heading's size and weight, wherever it sits in the line, including as the last thing on it, and at every level; a link outside a heading is unchanged. It still opens on tap while collapsed, and the heading's raw `#` marker still reveals when the caret enters the line (rule 3 below).

**GitHub alerts (callouts)** are built in and always on, with no setting. A blockquote whose first line is `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]` or `> [!CAUTION]` (any case) renders as GitHub draws it: the quote's bar takes the type's colour, the marker line becomes a title showing the type's Octicon (`info`, `light-bulb`, `report`, `alert`, `stop`) and its name (Note, Tip, Important, Warning, Caution) in that colour, and the body text stays the normal text colour rather than a quote's muted one. Anything else inside the alert renders as it would inside any quote. Colours come from Obsidian's callout variables (`--callout-default`, `--callout-tip`, `--callout-important`, `--callout-warning`, `--callout-error`, RGB triples); the dark defaults are GitHubDHC's callout colours and the light defaults github.com's light alert colours.

- Only a top-level blockquote can be an alert: one inside a list item or nested in another quote stays an ordinary quote, as on GitHub. *[Proposed — unconfirmed]* for the details below.
- The marker line must hold nothing but `[!TYPE]` after its `>` (trailing whitespace allowed); `> [!NOTE] text` is an ordinary quote. An unknown type (`> [!FOO]`) is an ordinary quote.
- A marker line with no body under it still renders as an alert title.
- With the caret anywhere on the marker line, that whole line shows raw (`> [!NOTE]`), with no bar; the body lines keep the rule-3 behaviour of quote lines. Plain-text mode shows the raw text.

Tables and fenced code blocks are rendered too.

### Fenced code blocks

A fenced block renders as a monospace block on the code background with its fence lines hidden, and reveals wholly (rule 4) when the caret is anywhere in it. Nothing inside it is parsed as markdown.

**Code is coloured by the language its info string names** — the first word after the opening fence, matched by language name, alias or file extension, ignoring case: `js`, `ts`, `py`, `sh`, `json`, `yml`, `md` and the like all work. A block with no info string, an unknown name, or `text` / `txt` / `plain` / `plaintext` stays plain monospace in `--code-normal`. A language loads the first time a block names it, never up front. Token colours are Obsidian's code variables (`--code-keyword`, `--code-string`, `--code-value`, `--code-comment`, `--code-function`, `--code-property`, `--code-punctuation`, `--code-operator`, `--code-tag`, `--code-important`), so a theme restyles them. *[Proposed — unconfirmed]* — which token kinds take which variable (types and class names take `--code-function`, as GitHub colours them; operators take `--code-operator`, which GitHubDHC leaves at Obsidian's red).

**Colours stay when the block reveals**: the raw block, fences showing, keeps its code colours. **Plain-text mode shows code uncoloured**, like the rest of its raw source. *[Proposed — unconfirmed]*

Colouring changes no editing behaviour: inside a block, Enter keeps the line's own indentation and typing a bracket never re-indents the line, whatever the language would do. Markdown's own tokens, fences and info string included, are never coloured as code, and inline HTML in a paragraph stays literal text.

### Parsing rules that are pinned by tests

These are decisions, not incidental behavior. Each is asserted somewhere in the suite.

**Block detection**

- A heading requires `#` **at line start followed by a space**. `#notaheading` and `not # heading` are both plain text.
- `-`, `*` and `+` all open an unordered item.
- `- [ ] ` and `- [x] ` are task items, **not** unordered items — the checkbox wins.
- `- [X] ` with a capital X counts as checked.
- **A list item may be indented by any amount.** A tab is one depth, so `\t- item` is an item at depth 1 — on a QuKi's first line, after a blank line or a heading, right under a paragraph, or two or more levels below its parent — and Enter continues it at the same indentation. CommonMark would make a line indented four or more columns an indented code block, or more of the paragraph above it; list lines are exempt from that. Indented lines that are not list items keep CommonMark's reading.
- An indented item ends a paragraph exactly where the same item unindented would: not when it is empty, and not when it is numbered other than `1.`, unless the paragraph is itself inside a list of that kind. Such a line stays part of the paragraph and shows as raw text. *[Proposed — unconfirmed]* — this mirrors CommonMark's rule for unindented items rather than making indentation change what counts as an item.
- An image is a block element **only on a line of its own**. An image reference inside surrounding text is not a block image.
- Ordered lists renumber **block-relative**: consecutive items are numbered from the first item's own digit, so `1. / 1. / 1.` renders 1, 2, 3, and a block starting at `5.` renders 5, 6, 7. A break in the run starts a new block that keeps its own source digit.

**Inline detection**

- **No inline element spans a line break.** `**crosses\nlines**` produces nothing.
- An opening delimiter followed by a space cannot open emphasis: `a * foo bar*` is plain text.
- `*` works **intraword** — `foo*bar*baz` italicises `bar`. `_` does **not** — `foo_bar_baz` and `5_6_78` are plain text.
- `***x***` resolves to strong containing emphasis.
- Emphasis nests arbitrarily: `~~**_text_**~~` is strike containing strong containing emphasis.
- Inline code is literal inside — `` `*a*` `` contains no emphasis — but emphasis may **span across** a code span.
- A backslash escapes ASCII punctuation only. `\*not italic\*` is literal, `\A` leaves both characters literal, and a trailing lone backslash produces nothing. An escaped delimiter cannot open emphasis. Escapes are **inline-only**: `\# foo` is a paragraph, not a heading.
- Links may contain emphasis, strikethrough and code in their label, but **not** a nested link or autolink. An image reference is an image, never a link. A link with empty text and empty url is still a link. Links are parsed on heading lines too.

**HTML**

Single-line HTML is detected and passed through as literal text, and its internals never produce markdown. Attribute values containing `*`, `_`, `` ` `` or `[` stay literal, and real emphasis elsewhere on the line still resolves — emphasis may even span across a skipped inline tag.

Detection is deliberately conservative about what counts as a tag: `a < b`, `2 < 3` and `i <3 you` are not tags, and a `<` with no closing `>` on the same line is not a tag. **Multi-line HTML blocks are not tracked** — an open tag on one line has no effect on the next.

### Indentation

Indent and dedent act on whole lines, and are bound to both the toolbar buttons and Tab / Shift+Tab.

On a list, task or ordered item the whitespace goes **before the marker**, changing real depth and preserving checked state. On a plain paragraph it inserts or removes a leading literal tab. Indent and dedent **round-trip** exactly.

They are **no-ops** on headings, blockquotes, block images and horizontal rules, in both directions — prefixing those with whitespace would break their detection, and for a horizontal rule no caret position preserves it at all.

A multi-line selection applies the per-line rule to every touched line and **remaps the selection endpoints** to match.

### How indentation renders

Consecutive lines sharing an indentation depth are grouped into a single run and laid out together. Runs split exactly where depth changes, are contiguous, and cover the whole document with no gaps. A **revealed** line — one showing raw source — contributes a depth-zero run, breaking any run it sits inside.

### Reveal semantics — the precise rules

This is the app's defining behavior and the hardest part of the port. The rules below are taken from the implementation and its tests, not from description.

**The reveal decision is made per element, against a single caret position.**

**1. The reveal unit is the OUTERMOST element, never the innermost.** Where elements nest — `***bold italic***`, emphasis inside a link label — the whole outer span reveals as one raw unit. It is never partially revealed, and an inner element never reveals on its own while its parent stays collapsed.

**2. Boundaries are inclusive at both ends, and the end is one past the last character.** An element spanning source range `[start, end)` reveals whenever the caret offset satisfies `start ≤ caret ≤ end`. Because `end` is exclusive, **the caret resting immediately after the element's final character still reveals it.**

> Worked example, straight from a test: `**x**` occupies offsets 0–4, so `end` is 5. A caret at offset 5 — immediately past the closing `*` — **still shows the asterisks.** They collapse once the caret moves away, or as soon as one more character is typed.
>
> **This is intended and must be preserved.** Typing `**bold**` and stopping leaves the delimiters visible; typing the next character collapses them. The caret sitting at the closing boundary is still working *on* that element, so the source stays available — and it means the delimiters don't flicker away and back if editing continues at the end of the run.

**3. Block markers reveal only their own marker span, not the line.** For headings, list bullets, ordered-list numbers, checkboxes and blockquote markers, the reveal range is just `[start, start + markerLength]`. Past the marker, the line behaves exactly like an unadorned paragraph — content defers to whatever inline element covers the caret, and the marker stays rendered.

> Two tests pin this. In `# A`: a caret at offset 2 — the boundary between `# ` and `A` — reveals the marker. A caret at offset 3, inside the heading text, leaves the marker collapsed and the text styled as a heading. Without this rule, putting the cursor anywhere on a heading line snapped the entire line to raw source.

> **An empty list item is drawn as an item straight away.** On a list, numbered or task item with nothing after its marker (the new item Enter just started, say), a caret at the end of the marker does **not** reveal it: the item shows its bullet, number or checkbox at its depth's indentation from the moment it appears, rather than raw source at the left margin until something is typed. A caret at the start of the line, or inside the marker, still reveals it. *[Proposed — unconfirmed]* — rules 2 and 3 would otherwise reveal it, since the end of an empty item's marker is the only place to type its text.

**4. Images and horizontal rules are the exception** — their marker spans the whole line by definition, so rule 3 degenerates and they reveal wholly. A GitHub alert's `> [!TYPE]` line is the same: the whole line is its marker.

**5. With a selection, the caret position used is the selection's ANCHOR** — where the selection began — not its moving end and not both. A selection dragged across several elements resolves reveal against its starting point only.

**6. Plain-text mode passes an invalid caret**, so nothing is ever revealed and nothing is ever collapsed — the whole buffer renders as raw source.

**7. Collapsed elements are interactive; revealed ones are not.** A collapsed link opens on tap and a collapsed checkbox toggles on tap. Once revealed, both behave as ordinary text — the caret moves normally and no action fires. Slots for tap-handling are recorded only for collapsed elements.

### Formatting toolbar — twelve buttons

Undo, redo, bold, italic, strikethrough, inline code, heading, unordered list, ordered list, task list, indent, dedent.

Undo and redo sit at the left edge, on every platform — they are the only way to undo on a touchscreen, and the left edge stays on screen when a narrow toolbar scrolls. They do what Ctrl+Z and Ctrl+Y do: step back and forward through this QuKi's edits, typing and toolbar formatting alike. Each is greyed out while there is nothing to undo or redo; tapping a greyed one does nothing and leaves the editor in edit mode. History belongs to one QuKi and lives only in memory: opening a QuKi, starting a new one, or relaunching starts with nothing to undo (§4).

The heading button currently toggles `# ` on and off — H1 only.

> The rewrite changes this to cycle: normal → H1 → H2 → H3 → normal, with any line already at H4–H6 dropping to normal on the next press, and a multi-line selection taking its next state from the first line and applying it to all. The icon tracks the current level.

Indent and dedent apply to whole lines and are also bound to Tab and Shift+Tab.

#### Active formats

Eight of the twelve buttons are toggles that show the format at the caret: **bold, italic, strikethrough, inline code, heading, unordered list, ordered list and task list**. Undo, redo, indent and dedent never show it. A pressed button is tinted, drawn in the accent colour and underlined with a bar in the accent colour, so it reads without relying on colour alone; every toggle exposes `aria-pressed` (`true` or `false`) to assistive technology. A greyed-out button is never drawn pressed.

What counts as active, read from how the text parses at the main selection:

- **Inline formats** (bold, italic, strikethrough, code) are active when the whole selection, or the caret, lies between that format's opening and closing marks. A caret right after the opening mark or right before the closing one counts (that is where typing continues the format); a caret in front of the opening mark, inside a mark, or after the closing mark does not, and neither does a selection reaching past the end of the span. Nested formats all show (bold inside italic presses both), in headings, lists, quotes, links and table cells alike. An escaped or unclosed marker is not a format, so it never lights a button.
- **A caret between a just-inserted empty pair** (`**|**`, `_|_`, `~~|~~`, `` `|` ``), which is what a button inserts with nothing selected, shows that format pressed, so the button reads as on straight after a tap. Not inside a code span or fenced block.
- **Line formats** (heading, the three lists) are active when **every line the selection touches** has that format; a selection that ends at the very start of a line does not touch that line. The heading button shows pressed on a heading of any level, H1 to H6. For lists the lines must share one kind (bullet, numbered or task): a mixed selection presses none of the three. Only the line carrying the marker counts, not a wrapped or continuation line of the same item, and a list marker inside a quote is not a list line to these buttons.
- The state follows the caret and every edit, and is also refreshed as the document finishes parsing. It is computed only while the toolbar is visible (edit mode) and is current when the toolbar appears.
- **Plain-text mode** makes no difference: the toolbar is still shown in edit mode and its buttons reflect the Markdown at the caret exactly as in rendered mode, even though nothing is collapsed on screen.

---

## 13. Dependencies the rewrite must replace

| Current | Purpose | Replacement |
|---|---|---|
| `flutter_riverpod` | State and dependency injection | A small state library, or none |
| `window_manager` | Desktop window size and position | Electron |
| `share_plus` + a native Android channel | Share sheet | `navigator.share()` |
| `receive_sharing_intent` | Android share-in | Capacitor bridge or Kotlin |
| `file_picker` | Choosing the storage folder | Electron's dialog |
| `url_launcher` | Opening tapped links | Platform default |
| `shared_preferences` | Settings and window state | Any key/value store |
| `uuid` | Generated filenames | `crypto.randomUUID()` |
| `path`, `path_provider` | Path handling | Node `path` |
| `package_info_plus` | Version display | Build-time constant |
| `lucide_flutter`, `flutter_svg` | Icons | Lucide has a web build |
| `logging` | Diagnostics | Any logger |
| `html`, `html2md` *(editor package)* | Rich paste → markdown | Turndown — `html2md` is its Dart port (see §4 Paste) |
| `quill_native_bridge` *(editor package)* | Reading HTML off the clipboard | The browser's own clipboard API |
| `markdown` *(editor package)* | Markdown parsing | CodeMirror's markdown language |

**No code generation is used.** There is no `build_runner` and no `riverpod_generator` — every provider is hand-written. Nothing in the port needs to replace a codegen step.
