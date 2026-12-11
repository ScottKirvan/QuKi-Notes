# Notebooks & Codex Mode

By default, QuKi Notes keeps one flat list of QuKis. When you want separate spaces — for example, work, personal, or a project — **notebooks** and **Codex mode** let you group QuKis into colour-coded tabs along the top of the QuKi list.

## What a notebook is

On disk, a **notebook** is simply a subfolder one level inside your QuKi folder that contains a `.quki/notebook.json` configuration file:

- Your main QuKi folder is always the first notebook.
- Notebooks are one level deep: a notebook never contains another notebook.
- Each notebook is a complete QuKi folder of its own, with its own `.md` files, `.meta/` records, `.trash/` (Trash), `media/` images folder, and list order.
- A subfolder without `.quki/notebook.json` is ignored by QuKi Notes.
- Because notebooks live inside your QuKi folder, copying, backing up, syncing or [exporting](/user-guide/settings#storage) your QuKi folder carries every notebook along automatically.

## Turning Codex mode on and off

Open **Settings → Codex mode** and switch **Codex mode** on (it's off by default). See [Settings → Codex mode](/user-guide/settings#codex-mode).

- **With Codex mode on**, the QuKi list shows the notebook tab bar at the top, and **Move to notebook** and **Copy to notebook** appear in each row's swipe tray and in **Properties**. Everything in the QuKi list works within the currently selected notebook: the rows shown, search, pins, **Settings → Notes → List order**, **Unfold all**, **Settings → Notes → Trash**, and where new QuKis are created.
- **With Codex mode off**, the tabs and Move/Copy buttons are hidden, and the QuKi list becomes **one combined list showing every QuKi from every notebook**. Search and Trash span every notebook too. Nothing disappears and nothing is deleted: QuKis from other notebooks open, edit and move to Trash in place, and new QuKis are saved in the main folder. Turn Codex mode back on at any time and your notebook tabs return as you left them.

Dog-ears, flipping, pins, dragging to reorder, list order, locks, self-destruct timers, cursor memory and text sizes all work whether Codex mode is on or off.

## Notebook tabs

Along the top of the QuKi list:

- When you only have one notebook (the main folder), only the **`+`** tab appears so you can create a second notebook.
- Once you have two or more notebooks, each notebook gets a narrow, colour-coded tab showing a one- or two-character **label** (`A`, `B`, `C`, and so on). The current notebook's tab is filled with its colour; tap any tab to switch to that notebook.
- A notebook's full **name** appears in menus (such as **Move to notebook**) and when you long-press or hover over its tab, never on the tab itself, keeping the tabs compact.

### Creating a notebook

Tap the **`+`** tab at the end of the tab bar, enter a name in **New notebook**, and tap **Create**. QuKi Notes creates a subfolder with that name inside your QuKi folder, gives it the next free letter label and the next colour in rainbow order, and switches to it.

### Managing or removing a notebook

**Long-press** a notebook's tab (or **right-click** it with a mouse) to open its menu:

- **Rename**: changes the notebook's display name shown in menus. The subfolder's name on disk is not changed. (Clearing the name falls back to the subfolder name, or `Main folder` for the main folder.)
- **Change label**: sets a one- or two-character label for the tab. A notebook keeps its label when tabs are reordered.
- **Change colour**: picks a colour for the tab, chosen to stay readable in both light and dark themes.
- **Move left** / **Move right**: moves the tab along the bar.
- **Remove** *(every notebook except the main folder)*: asks what to do with the notebook's QuKis:
  - **Move QuKis to the main folder** moves the notebook's active QuKis (and any images they link to) into the main folder, then removes the notebook's `.quki/notebook.json` marker. If any QuKi in the notebook is [locked](/user-guide/properties#lock), QuKi Notes stops and asks you to unlock it first before moving anything.
  - **Leave them** removes only `.quki/notebook.json`. **Nothing is deleted**: the subfolder and all of its `.md` files stay on disk untouched, and its QuKis leave the QuKi list (even with Codex mode off) unless the folder is made a notebook again.

## Moving and copying QuKis between notebooks

With Codex mode on and at least two notebooks:

- Swipe a row left in the QuKi list and tap <i-lucide-folder-input /> **Move to notebook** or <i-lucide-book-copy /> **Copy to notebook**, or
- Open **Properties** (from the editor or the list) and tap **Move to notebook** or **Copy to notebook** under **Notebook**.

Pick a destination notebook from the list (each row shows the notebook's coloured label and name). A short message confirms `"Moved to B."` or `"Copied to B."`; there is no Undo button.

- **Move to notebook** moves the QuKi out of its current notebook and into the chosen notebook. It keeps its creation and modification times, dog-ear, pin, lock settings, self-destruct timer and saved cursor position, while dropping its old list position. Any images the QuKi links to in `media/` are copied to the destination notebook's `media/` (and cleaned up from the old notebook if nothing else there still links to them). If the file name is already taken in the destination notebook, it gets a numbered name instead of overwriting anything. **A locked QuKi cannot be moved** — unlock it first.
- **Copy to notebook** creates a brand-new QuKi in the chosen notebook with the same text (and copies any linked images), a new random ID, and **no** dog-ear, pin, lock or self-destruct settings, leaving the original QuKi untouched. **A locked QuKi can be copied.**
