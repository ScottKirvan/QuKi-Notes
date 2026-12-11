# QuKi Notes — Storage Contract

**Status:** normative. Supersedes the v0.24.1 storage implementation and any prior spec language describing QuKi Notes storage.

**How to use this:** paste it at the top of any task touching storage, the QuKi list, search, images, or trash. It is written as constraints, not description. Where a rule and an existing implementation disagree, the rule wins and the implementation is the defect.

**Vocabulary:** *QuKi Notes* is the application. A *QuKi* is the thing it captures. The app has two pages — the QuKi editor and the QuKi list.

---

## The law

**The folder is the index.** The set of `.md` files in the QuKi folder, and in each notebook folder inside it (rule 28), is the complete set of QuKis. Nothing else decides what exists, apart from the notebook marker (rule 28).

---

## Rules

1. **Any `.md` file in the folder is a QuKi**, whether QuKi Notes created it or not. Putting a file there is a supported way to add one, and it must appear with no further action.

2. **No component maintains a separate list of what exists.** Not a sidecar, not a manifest, not a long-lived in-memory list that gets mutated instead of re-read.

3. **Identity is the filename.** Renaming the file renames the QuKi. That is correct behavior, not corruption.

4. **No naming scheme is required, and QuKi Notes never renames a file it did not create.** Generated QuKis get an opaque id for a filename; a file placed in the folder keeps the name it arrived with, permanently. A folder containing both is correct and must not be normalized. A QuKi is not philosophically a file — the filename is an address, not a title. Titles belong to the content, and to the save dialog if export is ever built.

5. **`modifiedAt` comes from the filesystem** — never from a stored copy. A QuKi edited by any other program sorts correctly with no involvement from QuKi Notes.

   *Known future exception:* some sync clients rewrite modification times on download. If that is ever observed in practice, a cached timestamp may be promoted to truth **for synced folders only**, as a documented exception with the reason recorded here. It is not a default.

6. **The sidecar may describe a QuKi. It may never determine which QuKis there are.** This is the only permanent prohibition. Sidecar fields fall into exactly three categories:

   - **Derived** — title, preview, word count, body hash. Rebuildable by re-reading the file, disposable, invalidated by filename plus mtime plus size. **No derived fields are implemented today** and none should be added until the collection is large enough to need them. At current scale (low hundreds) reading every file is imperceptible.
   - **Intrinsic** — `createdAt`, `deletedAt`, and later manual sort position, pin state, tags. Not derivable from the file, authoritative, and losing it is real loss. This category is expected to grow.
   - **Existence** — which QuKis there are. **Banned.** This was the v0.24.1 defect and it is the only thing the sidecar may never do.

   Today the sidecar holds `createdAt` and `deletedAt`, and in the trash sidecar `originalId` (the name a trashed QuKi had, which restore uses, rule 22). Marks (rules 23 and 24) are proposed additions.

7. **A missing, stale or corrupt sidecar never hides a file.** Intrinsic data may be lost — that is real loss, and the sidecar is therefore worth backing up and syncing — but the QuKi still appears in the list and still opens, with intrinsic fields falling back to defaults.

8. **QuKi Notes never writes into a `.md` file it did not create**, except to save the user's own edits. No frontmatter injection, no id stamping, no reformatting on read. A file placed in the folder and never edited stays byte-identical.

9. **The folder is flat.** Subfolders are not scanned for QuKis. `.meta/`, `.trash/`, `media/` and `.quki/` are structural and are never treated as content. When grouping arrives it arrives as an explicit design change with its own spec — this rule is a current scope limit, not a permanent position. The one exception is a notebook (rule 28): a marked subfolder of the QuKi folder, scanned flat. Nothing is ever scanned deeper than that one level.

---

## Images

10. **Images live in one shared `media/` folder at the root of the QuKi folder**, and are linked with an ordinary relative path: `![alt](media/filename.png)`. The link must resolve correctly in any other markdown reader — the QuKi stays portable, which matters because the contract explicitly invites other programs to open these files.

11. **Images are not QuKis.** `media/` is never scanned for content. Only `.md` files in the root are QuKis.

12. **Paste is the primary way images arrive.** A pasted image is written into `media/` under a generated name and the link is inserted at the cursor.

13. **Orphaned images are deleted when the QuKi that referenced them is permanently deleted** — but only if no other QuKi references them, **and the reference check includes QuKis in the trash.** A trashed QuKi that is later restored must come back with its images intact. **A link in the open editor's current text is a reference too, saved or not** (e.g. an image pasted while a save conflict blocks saving) — no cleanup, including the full `media/` sweep, deletes the image it links. [Proposed — unconfirmed: wording added with #523's fix.] This behavior is a user-facing setting, defaulting to delete.

---

## Trash

14. **Trash is a 30-day hold, then delete.** The purge runs automatically at app launch. An "empty trash" action also exists for clearing it on demand.

15. **`deletedAt` is intrinsic data in the trash sidecar.** It cannot be derived: moving a file preserves its mtime, so a trashed file's timestamp is its last edit, not its deletion.

---

## Saving

16. **Clearing a QuKi saves it empty.** Deleting all the text in an existing QuKi writes an empty file, the same as any other edit. A new QuKi that has never been saved is not created from an empty body, so opening the app and leaving without typing writes nothing. (Scott's decision, 2026-10-03. It replaces an earlier agent-written rule that an empty body is never written, which was not his.)

17. **The save baseline is the file, not memory.** Today the controller skips a write when the new body equals the last body *it* wrote — an in-memory value that knows nothing about the file. Under this contract other programs edit these files, so the controller must also record the file's modification time when it loads or writes a QuKi, compare it at the top of every save, and branch to a conflict path when it doesn't match. A save must never overwrite a file that changed underneath it. An automatic save must never overwrite on its own; only an explicit, user-initiated action taken after a conflict is already shown may force the write.
    A timestamp mismatch alone is not sufficient evidence of an external edit: Android's
    scoped-storage (FUSE) layer has been observed drifting a file's reported mtime with
    no content change, which a pure timestamp compare reports as a false conflict after
    the app sits backgrounded. When the timestamp doesn't match, compare the on-disk
    content to what the app already believes is saved before reporting a conflict — a
    byte-identical mismatch is not a conflict; a genuine content difference still is.

18. **A failed save is surfaced, not just logged.** Writes currently fail silently — caught, logged, and swallowed, with the caller never informed. With a real folder, other programs, and real permissions, the user has to find out. Retry behavior stays as it is: the last-saved baseline is not updated on failure, so the next change retries naturally.

19. **A QuKi's file is created on its first save, not when the editor opens.** This is where rule 4 assigns the name. The seam already exists — the save callback receives a null id and returns the new one.

---

## The `.quki/` directory

20. **`.quki/` is the folder's own configuration, and it travels with the folder.** It holds QuKi Notes' per-folder configuration: today, themes in `.quki/themes/`; later settings, templates, plugins, scripts, and whatever else it grows into. It is structural (rule 9): never scanned for QuKis and never treated as content. Because it lives in the folder, whatever syncs or copies the folder carries it along, and it is part of Export everything (see The core API).

21. **`.quki/` may describe how QuKi Notes looks and behaves. It may never determine which QuKis there are** — rule 6 applies to it exactly as it does to the sidecar. A missing, stale or corrupt `.quki/` never hides a file and never stops the app starting: the app falls back to its built-in defaults (for themes, the default theme shipped with the app). *[Proposed — unconfirmed]*

22. **Restoring a trashed QuKi onto a name collision restores it under a new name**, rather than overwriting the existing file or blocking the restore. (Scott's decision, 2026-09-26 code review Q-1.)

---

## Marks and notebooks

23. **A mark is something the app knows about a QuKi that is not its text:** dog-ear, pin, lock, manual order, sort time, self-destruct time, caret position. Marks are intrinsic sidecar data (rule 6). They are never written into the `.md` file (rule 8), they never decide which QuKis exist, and a missing, stale or corrupt sidecar loses the marks and nothing else (rule 7).

24. **The fields:** `dogEaredAt` and `pinnedAt` (ISO times; presence is the mark, and the order of the dog-ear times is the flip order), `order` (a number, used only in Manual order, rule 30), `sortAt` and `sortAtFor` (ISO times, see below), `lockedAt`, `lockAllowsChecks` (true when a locked QuKi still allows checkbox taps), `expiresAt` (an ISO time) and `caret` (a character offset, clamped to the text's length when used). Absent means the default: not dog-eared, not pinned, no order or sort time, unlocked, never expires, caret at the start. A writer keeps fields it doesn't recognise, so an older version doesn't erase a newer one's marks.

    **`sortAt`** is where a QuKi the user dragged to a new place sorts in the QuKi list: the list uses it in place of the file's modification time. **`sortAtFor`** is the file's modification time when `sortAt` was set. `sortAt` applies only while the file's modification time still equals `sortAtFor`, so any later change to the QuKi, in the app or outside it, ends it with no clean-up needed, and the QuKi sorts by its modification time again. The file's own time is never changed to fake a position, because it is shown to the user and sync tools rely on it (rule 5).

25. **A file renamed outside the app loses its marks.** Identity is the filename (rule 3), and writing an id into the file to survive a rename is rejected (see the list below). This is accepted.

26. **A lock is the app's rule, not the filesystem's.** A locked QuKi can't be edited or deleted through the app. Another program can still change the file, and the lock never touches its permissions. Whether checkbox taps still work on a locked QuKi is a setting on that QuKi (`lockAllowsChecks`).

27. **A self-destruct goes to Trash.** When a QuKi's `expiresAt` has passed, it is moved to Trash like any delete (rule 14), never removed outright. The check runs at app launch and when the list loads. A QuKi in Trash keeps its other marks, and restoring it brings them back and clears `expiresAt`.

28. **A notebook is a subfolder of the QuKi folder that marks itself with `.quki/notebook.json`.** It is a flat QuKi folder: every rule above holds for it unchanged, including "the folder is the index". The QuKi folder itself is the first notebook. Notebooks are one level deep: a notebook never contains notebooks. Nothing else lists the notebooks, not a device preference and not a file elsewhere, so copying, syncing or exporting the QuKi folder carries every notebook with it.

    The marker is the one exception to rule 21: it decides whether a whole subfolder is scanned, never which QuKis in a scanned folder exist. A folder without the marker is not a notebook, so its files are not in the list; if a notebook's marker is lost, its QuKis leave the list until it is restored, and the files are untouched.

29. **Notebooks are part of Codex mode** (BEHAVIOR_SPEC.md section 7). With Codex mode off, the app shows a single list holding every notebook's QuKis, so none is hidden, and new QuKis go to the main folder. With no extra notebooks that is exactly today's app. Each notebook's folder is still read on its own and is never merged into another.

30. **Each notebook has its own label, name, colour and list order, kept in that folder's `.quki/` configuration** (rule 20), so it travels with the folder. The label is one or two characters (a new notebook gets the next free letter) the name is optional, and the colour defaults to the next in a rainbow order. There are two list orders: **Newest first** (the default) and **Manual**. The notebook's configuration is its `.quki/notebook.json`, which holds `label`, `name`, `colour`, `listOrder` and `position` (where its tab sits; absent means the main folder first, then notebooks by folder name) and keeps any other field it finds; the main folder's own `.quki/notebook.json` holds its list order and label the same way. A new notebook's typed name is both its folder name and its display name; renaming changes only the display name, and the folder is never renamed. The main folder is a notebook like any other, and with Codex mode off it is the only list. In Newest first a dragged QuKi is placed by its `sortAt` until it next changes (rule 24); in Manual a dragged QuKi is placed for good by its `order`.

31. **Moving a QuKi to another notebook moves its file and its sidecar together, and keeps its marks except `order`, `sortAt` and `sortAtFor`, which only mean something in one notebook's list. Copying makes a new QuKi with a new generated name (rule 4), the same text and no marks.** Both copy the images the QuKi links into the target notebook's `media/` (rule 10); a move then cleans up the old notebook's images as rule 13 does after a delete. Neither writes into the `.md` file (rule 8). A name already taken in the target gets a new name, as in rule 22.

Export everything covers the QuKi folder with every notebook in it, as one bundle.

---

## Storage backends

The contract holds identically across all three. Only the route for getting a file into the folder changes.

| Backend | Used by | Folder |
|---|---|---|
| Node `fs` | Electron — Windows, Linux | A real folder the user chose at onboarding |
| Capacitor filesystem | Android | A real folder, via all-files access |
| OPFS | Web — all browsers | Origin-private, persistent, not user-visible |

Storage is an interface with these implementations behind it. The core module talks to the interface and never to a concrete filesystem.

**The web app uses OPFS only.** It does not offer a folder picker and does not use the File System Access API — the target audience is macOS and iOS, where that API doesn't exist. Because there is no folder to choose, the web app has no storage-location onboarding step; it simply starts.

**Getting content into the web app is paste.** Text pasted in becomes a new QuKi with a generated name, exactly like any other generated QuKi. Images paste in the same way. Web Share Target may be added later where an installed PWA supports it, but is not assumed.

**A theme cannot be dropped into the web app's folder**, because OPFS is not user-visible; it is added through an in-app control instead. *[Proposed — unconfirmed]*

**On iOS, OPFS is evictable.** WebKit evicts by least-recently-used under quota pressure, storage pressure, or site-inactivity rules. `navigator.storage.persist()` can exempt an origin and the heuristic that most reliably grants it is being installed to the home screen — which is why the web app is installable as a day-one requirement. Durability there is ultimately a sync question, not a storage one.

---

## The core API

Two requirements that exist for the API surface rather than for any current screen:

**Export everything.** A single call that produces the complete library — QuKis, sidecars, media and the entire `.quki/` directory, whatever it contains — in one portable bundle. `.quki/` is included as a whole, not item by item, so export never has to be updated as `.quki/` grows. It is the backup story, and it is also the migration path: web-app users on OPFS move to a desktop folder this way, and iOS users move off the web app when a native iOS app exists. No UI has to call it on day one, but it belongs in the API from the start.

**Share is one action with no picker.** It does the platform-appropriate thing: the system share sheet via `navigator.share()` on Windows, Android and macOS; copy to clipboard on Linux, which has no cross-desktop share mechanism. There is no transport abstraction and no transport registry. Additional destinations, if ever wanted, are added through the API.

---

## Migration from v0.24.1

The existing folder opens as-is. Onboarding points the new app at the same folder; nothing is converted, renamed or rewritten.

- Existing sidecars already hold `createdAt`, which is kept.
- `modifiedAt` moves from the sidecar to the filesystem. Anything whose sidecar timestamp had drifted from real mtime — most likely files edited outside the app — will shift position in the list. This is the correction working, not a regression.
- Existing trashed QuKis have no `deletedAt`. They are stamped at first launch of the new version, so the 30-day clock starts then rather than purging anything on day one.
- Existing opaque filenames are left exactly as they are. Rule 4 permits them.

---

## Will be proposed — reject

These are the conventional shapes an implementer reaches for. Each satisfies a naive reading of the rules while breaking them.

- ❌ A manifest, catalog, index or registry file listing all QuKis — under any name, for any stated reason.
- ❌ Requiring a sidecar to exist before a file is listed.
- ❌ Skipping, hiding or erroring on a file whose sidecar is missing, stale, or fails to parse.
- ❌ Storing `modifiedAt`, title or preview as truth rather than as invalidatable derived data.
- ❌ Adding derived cache fields "for performance" before the collection is large enough to need them.
- ❌ Normalizing, slugifying or otherwise rewriting filenames that QuKi Notes did not generate.
- ❌ An in-memory list mutated by add/update/remove calls in place of re-reading the folder.
- ❌ Writing an id into the file itself — frontmatter, HTML comment, or otherwise — so intrinsic data survives renames.
- ❌ Per-QuKi media folders, or absolute paths in image links.
- ❌ Deleting orphaned images without checking the trash for references.
- ❌ Recursing into subfolders other than marked notebooks, or treating `media/` as content.
- ❌ Storing a mark (dog-ear, pin, lock, order, expiry, caret) in the file itself, as frontmatter, a comment or a trailing line.
- ❌ A notebook inside a notebook, or a list of notebooks kept anywhere but the folders themselves.
- ❌ Introducing a database of any kind, in any sense of the word — including "just a lightweight index for performance," "an in-memory cache of the listing," or SQLite.

---

## Acceptance test

All must pass. They define done for any storage change.

**Test 1 — the folder is the truth.**
Place any `.md` file in the QuKi folder by whatever route the backend supports. It appears in the list immediately, with the correct modified time, having never had a sidecar.

**Test 2 — the sidecar never gates existence.**
Delete the entire sidecar directory while the app is running. Every QuKi still appears and still opens. Intrinsic data is gone and intrinsic fields fall back to defaults, but nothing vanishes from the list and nothing errors.

**Test 3 — a notebook is just a folder.**
Make a subfolder of the QuKi folder with the marker, and put `.md` files in it. They appear as that notebook's QuKis with no further action, and with no sidecar at all. Remove the marker: they leave the list, and the files are untouched.

If any fails, something is acting as a registry. Find it and remove it.

---

## Vocabulary

The word **database** does not appear in QuKi Notes specs, in either the broad sense (any organized store, a filesystem included) or the narrow one (a registry with a schema). It is banned because those two readings produced this document. Say **the folder**, **the files**, or **the sidecar** — each names one specific thing whose behavior can be checked.

The same caution applies to any term broader in the author's usage than in an implementer's: *index*, *node*, *graph*, *store*, *model*, *scene*. Pin the meaning at first use or choose a narrower word.

**If an implementation is defended as matching the spec and is nonetheless wrong, the word is the bug.** Fix the wording before arguing about the code — an argument about code against a spec that supports the code cannot be won.

---

## Notes for the implementer

**Read the code, not the comments.** Comments in this codebase are unreliable. Worked example: `_loadImage()`'s comment claims `../images/foo.jpg` "resolves to `<storageRoot>/../images/` which matches the ADR-4 images directory at `<storageRoot>/images/`" — two different paths asserted as equal in one sentence. What the code does is `p.normalize(p.join(basePath, rawPath))`, landing in a *sibling* of the storage root, outside the user's chosen folder. That is why images don't render, and it is independent justification for rule 10's `media/` at the root. Verify every behavior against what executes.

**Current state at v0.24.1**, read from the source. The folder scan is already correct — it enumerates every `.md` file. The defect is a single guard in `_readMeta()`: a missing sidecar returns `null`, and the scan discards nulls. Identity is also already the filename (`basenameWithoutExtension`); opaque ids appear only in `create()`, which rule 4 permits. The full fix is small.

**Port the atomic write. Do not port the rename retry.** `_writeAtomic()`'s temp-then-rename is correct and standard, and carries across unchanged.

`_renameIfExists()`'s five-attempt retry loop should not. Three things in the code argue against it: the same rename happens in `_writeAtomic` on *every save* with no retry at all, so a defense present only on the delete path is a reaction to one incident rather than a general finding; on exhaustion it returns normally, so a genuinely failed delete reports success and leaves an orphaned file the list no longer references; and it retries the rename rather than the `exists()` check, so it doesn't address the check-then-act race its own comment blames. The causal story attached to it was never tested.

Rename failures are surfaced, not retried into silence. If a real transient appears under Node, handle it then, with evidence.

**Scale.** The reference library is roughly 100 active QuKis and a similar number in trash. Design for that, not for a hypothetical ten thousand.
