# Settings

Open Settings from <i-lucide-ellipsis /> **More** → <i-lucide-settings /> **Settings** in the QuKi editor, or with the <i-lucide-settings /> **Settings** button in the QuKi list's top bar.

## Appearance

**Theme** follows your system's light or dark setting, and switches automatically when that changes. There's no manual toggle.

**Text size** sets how big the text in the QuKi editor is, in six fixed steps: **Teeny** (12px), **Small** (14px), **Normal** (16px, the default), **Large** (19px), **Extra large** (22px) and **Huge** (26px). The change applies straight away, and QuKi Notes remembers it next time. Headings, list and quote indentation, and the space kept clear above the toolbar grow and shrink with it. It changes the editor only, not the QuKi list or Settings.

Under the Text size choice, a sample (a heading, some text, a list line and a line of code) shows what the chosen step looks like, so you can compare steps before going back to your QuKi. Choose a step from the list, or use the **A−** and **A+** buttons to move one step at a time.

You can also change the size without coming here: pinch the text in the QuKi editor, or on a computer hold `Ctrl` and turn the mouse wheel. See [Capturing QuKis → Text size](/user-guide/capturing-qukis#text-size).

**Word and character count** shows a small count of the QuKi's words and characters in the editor's bottom strip, on the right. It's off until you turn it on. See [Capturing QuKis → Word and character count](/user-guide/capturing-qukis#word-and-character-count).

## Storage

**Android, Windows and Linux** show where your QuKis are stored:

- **Filesystem storage**, followed by the folder's path. This is what Windows and Linux always show, including when you chose **Use app storage** (that's just a `qukis` folder in your Documents folder). Uninstalling QuKi Notes leaves it in place.
- **App storage (private)**, with the warning "Files will be removed on uninstall. Change location." Only Android shows this, when you chose **Use app storage** there: Android keeps those QuKis in the app's private storage, which is deleted when you uninstall.

Tap **Change location** to open the same choice you saw on first launch. Tap the back arrow on that screen to leave things as they are.

Changing the location doesn't move anything. Your existing QuKis, Trash and images stay in the old folder, and QuKi Notes starts using the new one straight away with a blank editor. To bring QuKis along, move or copy the files yourself, including the hidden `.meta` and `.trash` folders and the `media` folder, while QuKi Notes is closed.

**Web** shows a note instead:

> QuKis are stored in this browser, not in a folder you choose. Clearing this site's browser data will delete them.

QuKis in the web version stay in that one browser on that one device. To keep a copy or take them elsewhere, use **Export**. On iPhone and iPad, Safari can clear a website's storage by itself if the site isn't used for a while. Adding QuKi Notes to your home screen makes that much less likely.

**Export**, on every platform including the web, saves your whole library as one `.tar.gz` archive: every QuKi (in the main folder and in every [notebook](/user-guide/notebooks)), everything in Trash, QuKi Notes' `.meta` records (timestamps, dog-ears, pins, locks, timers and list positions), each `media` folder and each `.quki` settings folder. Extracting it gives you a folder QuKi Notes can open as-is. Where the archive goes depends on the platform:

- **Windows and Linux**: you choose where to save it.
- **Android**: it's saved in your QuKi folder, and a message shows where.
- **Web**: your browser downloads it, named `quki-export-` followed by the date and time.

## Notes

**Trash** opens the Trash screen. See [QuKi List → Trash](/user-guide/qukis-list#trash).

**Delete orphaned images** automatically removes image files in `media` that no active or trashed QuKi links to any more. It's on by default.

**Treat numbers like #2026 as tags** is off by default: a `#` followed only by digits is plain text. Turn it on and `#2026` is a tag too, drawn as one and opening the search when tapped. It applies at once. See [Capturing QuKis → Tags](/user-guide/capturing-qukis#tags).

**New QuKi after being away** starts a fresh, blank QuKi when you come back to QuKi Notes after it has been out of sight for a while, so it's ready for your next thought. Choose **After 2 minutes** (the default), **5**, **15** or **30 minutes**, or **Off**. See [Capturing QuKis → Coming back after being away](/user-guide/capturing-qukis#coming-back-after-being-away).

**List order** sets how unpinned QuKis sort in the QuKi list: **Newest first** (the default) or **Manual**. Pinned QuKis always sit above the rest. The choice is saved in the folder's `.quki` configuration so it travels with the folder; with Codex mode on, each notebook keeps its own list order. See [QuKi List → Pins and list order](/user-guide/qukis-list#pins-and-list-order).

## Codex mode

**Codex mode** (off by default) turns on the notebook interface for grouping QuKis into separate tabs:

- **When on**, narrow, lettered, colour-coded tabs appear along the top of the QuKi list (with a **`+`** tab to create a new notebook), and **Move to notebook** and **Copy to notebook** appear in each row's swipe tray and in **Properties**. Each notebook is a marked subfolder (`.quki/notebook.json`) one level inside your QuKi folder, with its own QuKis, `media` folder, Trash and list order.
- **When off**, the tabs and Move/Copy buttons are hidden and the QuKi list is one single list showing every QuKi from every notebook. Nothing is hidden or deleted when you turn Codex mode off, QuKis from any notebook open and edit in place, and new QuKis are saved in the main folder. Turn it back on whenever you want the tabs back.

Dog-ears, flipping, pins, dragging to reorder, list order, locks, self-destruct timers, cursor memory and text sizes all work whether Codex mode is on or off.

For creating, renaming, recolouring, reordering and removing notebooks, and how Move and Copy handle marks and locked QuKis, see [Notebooks & Codex Mode](/user-guide/notebooks).

## Diagnostics

**Failure log** shows the errors and failed saves QuKi Notes has recorded on this device: when, what kind, which operation, and the app version and platform. It never holds the text of your QuKis or their file names, and it is never sent anywhere on its own. Tap it to open the log, then **Copy** or **Clear** it.

**Report a problem** opens a form for a bug, a feature request or feedback. You write a title and a description. A **Details** box is filled in with the app version, build and platform, and you can edit it. Tick **Include recent log** to add the failure log; it appears in a box you can edit, so you see exactly what goes. QuKi Notes never adds the text of your QuKis.

- **Send** files your report as a **public** issue on the QuKi Notes GitHub page. You don't need a GitHub account. When it's done, the form shows a link to the issue; tap it to open it in your browser.
- **Open on GitHub** opens a pre-filled new issue in your browser instead.
- **Copy report** copies the title and text, to paste wherever you like.
- **Email instead (private)** opens your email app with a message to quki-notes@skvfx.com. Use it for anything you don't want public.

Only **Send** sends anything from the app, and only when you tap it. If it fails (you're offline, or too many reports were sent recently), the other three are still there. See the [privacy policy](/privacy#reporting-bugs-and-requests).

## About

Shows the app's name and version. Tap **Version** to copy the version number to the clipboard.

## Help


The **?** button in the editor and the QuKi list opens the Help dialog. It shows the version, plus the branch and date that build was made from. Tap them to copy all three, handy for bug reports. It also has links to:

- **Documentation**: this site
- **Discord**: chat with other users and get help
- **GitHub**: source code, issues and release notes
- **Buy me a coffee**: support the project

Press **Escape**, tap outside the dialog, or tap **Close** to dismiss it.
