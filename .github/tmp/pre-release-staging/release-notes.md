## QuKi Notes

> Jot it down, send it somewhere, and let it go.

🫶❤️[Support this project](https://ko-fi.com/ScottKirvan) · 📖 [User Guide](https://www.scottkirvan.com/QuKi-Notes/) · 💬 [Discord](https://discord.gg/TN6XJSNK5Y) · 🐛 [Report a Bug](https://github.com/ScottKirvan/QuKi-Notes/issues/new?template=bug_report.md) · ✨ [Request Feature](https://github.com/ScottKirvan/QuKi-Notes/issues/new?template=feature_request.md) · 📋 [Changelog](https://github.com/ScottKirvan/QuKi-Notes/blob/main/notes/CHANGELOG.md)

---

### ✨ What's New

QuKi Notes 0.28.0 is the biggest update yet: optional notebooks, marks you can put on any QuKi, and more control over where things go and how they behave. Capturing still works the way it always has: open the app, type, done. The new features are there when you want them.

**Organise, if you want to**
- **Notebooks.** Turn on **Codex mode** in Settings to keep separate bodies of work in lettered, colour-coded notebooks along the top of the QuKi list, and move or copy QuKis between them. With Codex mode off, you still get one list of everything.
- **Pins and your own order.** Pin QuKis to the top and drag any QuKi to a new place. Choose Newest first or Manual order in Settings → Notes.

**Keep your place**
- **Dog-ears.** Fold the corner of a QuKi (or use the swipe tray), then swipe sideways in the editor to flip through your dog-eared QuKis. The page slides under your finger, and each one keeps its own cursor and scroll position.
- **Pick up where you left off.** A QuKi reopens with the cursor where you left it.

**Stay in control**
- **Lock** a QuKi against edits and deleting, and choose whether task checkboxes still work.
- **Self-destruct.** Set a timer (an hour, a day, a week, or your own) and the QuKi goes to Trash when it runs out. A bomb and the time left show in the QuKi list and in a new strip at the bottom of the editor, which also shows the title once you scroll past it, and the word count if you turn it on.
- **Properties.** More (⋯) → Properties puts a QuKi's settings in one place: dog-ear, pin, lock, self-destruct, and its notebook when Codex mode is on.

**Write faster**
- **Insert** from the More menu: a photo, the date or time, or a link (add, edit or remove).
- **Find** in the open QuKi with Ctrl+F on desktop, or More → Find.
- **#tags.** Type `#tag` and tap it to search your QuKis for it.
- **Pinch to zoom** the text. It settles on one of six sizes, now including **Teeny** and **Huge**, with a live preview in Settings.

**Command line and MCP**
- The `quki` command line and the `quki-mcp` server now understand notebooks, marks and locks: list and manage notebooks, move and copy QuKis, set marks, and locked QuKis stay protected there too.

### 👀 Good to know

- Swiping a QuKi in the list now opens an action tray (Dog-ear, Pin, Lock, More, Delete) instead of deleting straight away.
- **Settings and Delete have moved** into the More (⋯) menu in the editor, with Delete last, below a separator.
- QuKi Notes still sends nothing on its own. Only what you choose to send, share or open leaves your device.

### 🛠 Fixes & Improvements

- A QuKi that can't be read now says "Could not read this QuKi" instead of looking empty.
- Fixed an editor error on a line that contains only a `#`.
- Moving a QuKi to Trash, restoring it, or moving it to another notebook leaves your folder consistent even if a step fails.
- A self-destruct that can't run is reported once instead of repeating an error every second.
- Flipping with nothing dog-eared follows your list order, and a swipe from a blank QuKi or the start screen goes to the first QuKi.
- Dialogs have a clear border.

### 🔒 Security

- Security hardening in the Windows and Linux app, in image handling, and in the command line and MCP server, plus updated build tools. There is now a security policy and private reporting on GitHub.

📋 [Changelog](https://github.com/ScottKirvan/QuKi-Notes/blob/main/notes/CHANGELOG.md)
