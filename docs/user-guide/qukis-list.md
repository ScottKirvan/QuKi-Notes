# QuKi List

## Opening the list

Tap the <i-lucide-file-stack /> **QuKis** button at the far left of the editor's top bar. It's greyed out until you start typing your first QuKi.

The list is read fresh from your QuKi folder every time you open it (after first moving any expired [self-destruct](/user-guide/properties#self-destruct) QuKis to Trash), so it always shows what's actually there. That includes `.md` files other programs have put in the folder.

The list's top bar has <i-lucide-arrow-left /> **Back** (to the editor), <i-lucide-bookmark-x /> **Unfold all** (shown while any QuKi is dog-eared), <i-lucide-plus /> **New**, <i-lucide-circle-help /> **Help** and <i-lucide-settings /> **Settings**. With [Codex mode](/user-guide/notebooks) on, colour-coded notebook tabs sit right below the top bar.

On Android, the system Back also brings you back to the list from a QuKi you opened from it. See [Going back on Android](/user-guide/getting-started#going-back-on-android).

## What you see

Each row in the QuKi list shows:

- **A preview**: the first line that isn't blank, with any leading `#` heading markers removed, cut off at 80 characters. A QuKi with no text shows `(empty)`.
- **Icons** on the right for any settings on that QuKi: <i-lucide-bookmark /> dog-eared, <i-lucide-pin /> pinned, and <i-lucide-lock /> locked.
- **When it was last changed**:

| Age                 | Shown as       |
| ------------------- | -------------- |
| Under a minute      | `just now`     |
| Under an hour       | `5 min ago`    |
| Under a day         | `3h ago`       |
| 24 to 48 hours      | `Yesterday`    |
| Older, this year    | `May 14`       |
| Older, earlier year | `May 14, 2025` |

If the QuKi has a [self-destruct](/user-guide/properties#self-destruct) timer, a <i-lucide-bomb /> bomb and the time left follow the age, for example "5 min ago <i-lucide-bomb /> 59m". It counts down while the list is open.

::: info
A QuKi whose file can't be read shows "Could not read this QuKi" in italics and the error colour instead of `(empty)`, in the list, in search results and in Trash. You can still open or delete it, and the failure is added to the failure log under Settings, Diagnostics (with no text or file name). If the whole list can't be loaded, it says so.
:::

If you have no QuKis yet, the list says so.

## Pins and list order

- **Pinned QuKis sit first**, most recently pinned at the very top, marked with <i-lucide-pin />. Pin or unpin a QuKi from its [swipe tray](#the-swipe-tray) or in [Properties](/user-guide/properties). A locked QuKi can still be pinned.
- **The rest follow Settings → Notes → List order**: **Newest first** (the default, sorted by when each `.md` file was last modified) or **Manual**. With [Codex mode](/user-guide/notebooks) on, each notebook keeps its own list order.

**Long-press a row, then drag** it up or down to reorder the list (works with touch or a mouse):

- In **Newest first**, the dragged spot holds only until that QuKi next changes (in QuKi Notes or in another program). Editing it moves it back to the top by modification time.
- In **Manual**, the dragged spot is fixed — editing the QuKi leaves it where you put it. New QuKis (and any you haven't placed yet) sit at the top, below any pinned QuKis, newest first.
- Pinned QuKis reorder within the pinned group at the top, and unpinned QuKis reorder below them.
- Dragging never alters a `.md` file's modification time on disk. Dragging is turned off while you're searching or while a row's swipe tray is open.

## Searching

Type in the **Search QuKis** box to filter the list. Search:

- runs on every keystroke
- matches anywhere in a QuKi's full text, not just the preview
- ignores upper/lower case and leading/trailing spaces

While you're searching, each row shows why the QuKi matched, with the matching words highlighted:

- If the match is in the QuKi's first line, the row shows that line.
- If the match is further down, the row still shows the first line as its title, and underneath, in lighter text, the line where your search first matches.

Formatting marks such as `**`, `#` or `- ` are left out of the matching line, and a long line is cut down to the part around the match, with `…` where it was cut.

Tapping a `#tag` in a QuKi opens the list with that tag already in the search box, and it searches like any other text: `#work` also finds `#workshop`. See [Capturing QuKis → Tags](/user-guide/capturing-qukis#tags).

If nothing matches, the list says `No results for "…"`. Clear the box to see everything again. The search box resets each time you open the list.

## Opening a QuKi

Tap a row, or focus it with the keyboard and press **Enter** or **Space**. The QuKi opens in the editor in reading mode.

## The swipe tray

Swipe a row from right to left to slide it aside and reveal its action buttons — swiping in the QuKi list doesn't delete on its own. With a mouse, drag the row left or **right-click** it (with keyboard focus on the row, press **Left Arrow**).

The tray's icon buttons, left to right:

| Button | What it does |
| --- | --- |
| <i-lucide-bookmark /> **Dog-ear** / <i-lucide-bookmark-minus /> **Unfold** | Dog-ears or unfolds the QuKi for sideways flipping in the editor. See [Dog-ears & Flipping](/user-guide/dog-ears). |
| <i-lucide-pin /> **Pin** / <i-lucide-pin-off /> **Unpin** | Pins the QuKi to the top of the list, or unpins it. |
| <i-lucide-lock /> **Lock** / <i-lucide-lock-open /> **Unlock** | Makes the QuKi read-only in the app, or unlocks it. See [Properties, Lock & Self-destruct](/user-guide/properties#lock). |
| <i-lucide-folder-input /> **Move to notebook** | *Shown only with [Codex mode](/user-guide/notebooks) on.* Moves the QuKi to another notebook. Disabled when locked or when you only have one notebook. |
| <i-lucide-book-copy /> **Copy to notebook** | *Shown only with [Codex mode](/user-guide/notebooks) on.* Copies the QuKi into another notebook as a new QuKi with no marks. Disabled when you only have one notebook. |
| <i-lucide-ellipsis /> **More** | Opens a menu containing <i-lucide-sliders-horizontal /> **Properties** only. |
| <i-lucide-trash-2 /> **Delete** (red, far right) | Moves the QuKi to Trash straight away with `"QuKi moved to Trash."` and no confirmation. Disabled when the QuKi is locked. If that QuKi was open in the editor, the editor switches to a new, blank QuKi. |

If the tray holds more buttons than fit on a narrow screen, scroll the tray sideways.

Only one row's tray stays open at a time. Tap the row, tap anywhere else, or swipe the row back to the right (or press **Escape** or **Right Arrow**) to close it.

## Trash 

Open Trash from **Settings → Notes → Trash**. Rows show the same preview and time as the QuKi list. Unlike the QuKi list, Trash keeps its own swipe-to-confirm delete:

- **Tap a row** to restore it. You'll be asked `"Restore note?"`. Choose **Restore** and the QuKi goes back to your list, and Trash closes. If another active QuKi now uses the same name, the restored QuKi is given a new numbered name instead of overwriting it.
- **Swipe a row** right to left to delete it permanently. You'll be asked `"Delete forever?"` first.
- **Empty Trash** (top right) permanently deletes everything in Trash, after a confirmation.

QuKis moved to Trash by a [self-destruct](/user-guide/properties#self-destruct) timer appear here like any other deleted QuKi. Restoring a QuKi brings back its dog-ear, pin and lock settings, and clears any self-destruct timer.

Each [notebook](/user-guide/notebooks) has its own Trash: with Codex mode on, Trash shows the current notebook's Trash; with Codex mode off, it lists trashed QuKis from every notebook together.

**Trash empties itself after 30 days.** Each time QuKi Notes starts, it permanently deletes anything that's been in Trash for 30 days or more.

Permanently deleting a QuKi also deletes images in the `media` folder that no other QuKi, whether active or in Trash, still links to (unless you turn **Delete orphaned images** off in [Settings](/user-guide/settings#notes)). An image used by a trashed QuKi stays until that QuKi is gone for good, so restoring brings its images back with it.
