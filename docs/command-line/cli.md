# quki (CLI)

```
quki --dir <folder> <command> [arguments] [options]
```

`--dir` can be left out if `QUKI_DIR` is set (see [Pointing the tools at your QuKis](/command-line/#pointing-the-tools-at-your-qukis)). The examples below assume it is.

## Output, exit codes and startup checks

Every command prints JSON to standard output, so it pipes straight into tools like `jq`. Unrecognised flags fail straight away rather than being ignored.

| Exit code | Meaning |
|---|---|
| `0` | Success |
| `1` | Error. A one-line message starting `Error:` goes to standard error. |
| `2` | `save` was refused because of a conflict (see [save](#save)). The conflict details are printed as JSON on standard output. |

**Self-destruct timers run first.** At the start of every command, `quki` checks every notebook for QuKis whose [self-destruct](/user-guide/properties#self-destruct) time has passed and moves them to Trash (locked QuKis included). If any expired, a notice (`Self-destructed N QuKi(s) to Trash: …`) goes to standard error so standard output stays valid JSON.

**Locked QuKis are protected.** Updating (`save --id`), trashing (`trash`) and moving (`move`) a [locked](/user-guide/properties#lock) QuKi are refused with exit code `1`, and the error message names the unlock command: `(unlock with: quki set-marks <id> --lock off)`. Reading and copying (`copy`) a locked QuKi are allowed.

## Working with notebooks (`--notebook`)

Name a [notebook](/user-guide/notebooks) by its subfolder name, or pass `main` for the main QuKi folder itself:

- **Commands that list or search** (`list`, `search`, `purge-expired`) cover **every notebook** unless `--notebook <notebook>` is given.
- **Commands that create** (`save` without `--id`, `write-image`) write into the **main folder** unless `--notebook <notebook>` is given.
- **Commands that take an `<id>`** (`read`, `save --id`, `trash`, `restore`, `delete`, `set-marks`, `move`, `copy`) find the QuKi in whichever notebook holds it. Pass `--notebook <notebook>` only when two notebooks hold a QuKi with the same ID.
- **`empty-trash` requires `--notebook <notebook>` or `--all-notebooks`**, so you never empty every notebook's Trash by accident.

Every QuKi returned by `list`, `read`, `search` and `set-marks` reports its notebook and its marks:

- `notebookId`: `""` for the main folder, otherwise the notebook's subfolder name
- `notebookLabel`: the notebook's tab label (such as `"A"`)
- `notebookName`: the notebook's display name, or `null`
- `locked`: `true` when the QuKi is locked
- `marks`: an object holding only the marks set on that QuKi (`dogEaredAt`, `pinnedAt`, `order`, `sortAt`, `sortAtFor`, `lockedAt`, `lockAllowsChecks`, `expiresAt`, `caret`), or `{}` when none are set

## Commands

### list

```sh
quki list                         # every notebook, in the app's list order
quki list --notebook Work         # one notebook only (use "main" for the main folder)
quki list --trash                 # what's in Trash across every notebook
quki list --trash --notebook main # what's in the main folder's Trash
```

```json
[
  {
    "id": "cacc9b0e-4063-412d-80ee-dc001366871a",
    "filename": "cacc9b0e-4063-412d-80ee-dc001366871a.md",
    "createdAt": "2026-09-26T15:05:49.807Z",
    "modifiedAt": "2026-09-26T15:05:49.805Z",
    "marks": {
      "pinnedAt": "2026-12-10T09:00:00.000Z"
    },
    "notebookId": "",
    "notebookLabel": "A",
    "notebookName": null,
    "locked": false
  }
]
```

List order matches the app: pinned QuKis sit first (most recently pinned first), followed by each notebook's remaining QuKis in that notebook's own list order (**Newest first**, respecting any dragged `sortAt` position until the next edit, or **Manual**, with unplaced QuKis newest first above placed ones).

`modifiedAt` is always the `.md` file's modification time on disk. `createdAt` comes from QuKi Notes' `.meta` record where one exists, otherwise from the file. With `--trash`, entries are sorted most recently trashed first and also include `deletedAt` (or `null` if unknown) and `originalId`.

### read

```sh
quki read <id>
quki read <id> --notebook Work
quki read <id> --trash        # read a trashed QuKi without restoring it
```

```json
{
  "id": "cacc9b0e-4063-412d-80ee-dc001366871a",
  "filename": "cacc9b0e-4063-412d-80ee-dc001366871a.md",
  "body": "Buy milk\n- [ ] eggs\n",
  "createdAt": "2026-09-26T15:05:49.807Z",
  "modifiedAt": "2026-09-26T15:05:49.805Z",
  "marks": {},
  "notebookId": "",
  "notebookLabel": "A",
  "notebookName": null,
  "locked": false
}
```

An unknown ID prints `Error: QuKi not found: <id>` and exits with `1`.

### save

Creates a new QuKi, or updates an existing one. The text comes from a file or from standard input:

```sh
echo "Call the dentist" | quki save --stdin                 # new QuKi in main folder
echo "Ship v1" | quki save --stdin --notebook Work          # new QuKi in Work notebook
quki save --file notes.md                                   # new QuKi from a file
quki save --id <id> --expected-modified-at <time> --file notes.md   # update
```

A new QuKi gets a random ID, returned in the result:

```json
{
  "status": "saved",
  "id": "cacc9b0e-4063-412d-80ee-dc001366871a",
  "filename": "cacc9b0e-4063-412d-80ee-dc001366871a.md",
  "createdAt": "2026-09-26T15:05:49.807Z",
  "modifiedAt": "2026-09-26T15:05:49.805Z",
  "notebookId": ""
}
```

Saving never erases a QuKi's marks. Updating a locked QuKi fails with exit code `1`.

**Updating needs `--expected-modified-at`**: the `modifiedAt` from your last `read` or `save` of that QuKi. It proves you're editing the version you last saw. Leaving it out is an error. If the file changed after that time (in the app, another editor, a sync client), or was deleted, nothing is written. Instead you get the current state and exit code `2`:

```json
{
  "status": "conflict",
  "id": "cacc9b0e-4063-412d-80ee-dc001366871a",
  "notebookId": "",
  "reason": "modified",
  "currentModifiedAt": "2026-09-26T15:05:50.025Z",
  "currentBody": "changed elsewhere\n"
}
```

`reason` is `"deleted"` (with `null` for both `current…` fields) if the file is gone. There's no option to force an overwrite. Merge your change into `currentBody` and save again with `currentModifiedAt`:

```sh
QUKI=cacc9b0e-4063-412d-80ee-dc001366871a
seen=$(quki read "$QUKI" | jq -r .modifiedAt)
result=$(printf 'Updated text\n' | quki save --id "$QUKI" --expected-modified-at "$seen" --stdin) && status=0 || status=$?
case $status in
  0) echo "$result" | jq -r .modifiedAt ;;      # the baseline for your next update
  2) echo "Changed elsewhere; current text is:" >&2
     echo "$result" | jq -r .currentBody >&2
     exit 2 ;;
  *) exit "$status" ;;                          # the error message is already on stderr
esac
```

**Empty text.** Creating a new QuKi with completely empty text writes nothing and returns `{"status": "skipped-empty", "id": null, "notebookId": "…"}`. Saving empty text to an existing QuKi (`--id`) writes an empty `.md` file. (`echo ""` adds a newline, so `echo "" | quki save --stdin` creates a QuKi containing a blank line.)

The text is saved exactly as given, trailing newline included.

### set-marks

Sets or clears any combination of marks on an existing QuKi without touching its `.md` file or modification time:

```sh
quki set-marks <id> [--dog-ear on|off] [--pin on|off] [--lock on|off] \
  [--lock-allows-checks on|off] [--self-destruct <1h|3d|2w|never>] \
  [--order <number|none>] [--notebook <notebook>]
```

At least one mark flag is required. Any mark you don't name stays as it is:

- `--dog-ear on|off`: dog-ears or unfolds the QuKi.
- `--pin on|off`: pins or unpins the QuKi.
- `--lock on|off`: locks (read-only) or unlocks the QuKi. `--lock off` also clears `--lock-allows-checks`.
- `--lock-allows-checks on|off`: lets task checkboxes toggle in the app while locked. The QuKi must be locked first (or locked in the same command).
- `--self-destruct <duration|never>`: sets a timer in whole hours (`1h`), days (`3d`) or weeks (`2w`), up to ten years (`3650d`), or `never` to cancel.
- `--order <number|none>`: sets the QuKi's numeric position in a Manual-order notebook, or `none` to clear it.

Returns the updated QuKi (same shape as `read`).

### move and copy

Moves or copies a QuKi (and any images it links to in `media/`) to another notebook:

```sh
quki move <id> --to Work [--notebook <from>] [--keep-images]
quki copy <id> --to main [--notebook <from>]
```

- `move` returns `{"id": "…", "renamed": false, "fromNotebook": "", "toNotebook": "Work"}`. It carries over the QuKi's marks except its list position (`order`, `sortAt`, `sortAtFor`), and cleans up now-unused images from the source notebook unless `--keep-images` is passed. If the ID is already taken in the target notebook, it gets a numbered name (`"renamed": true`). **Refused for a locked QuKi.**
- `copy` returns `{"id": "<new-id>", "fromNotebook": "Work", "toNotebook": ""}`. It creates a new QuKi with a fresh random ID and no marks, leaving the original untouched. **Allowed for a locked QuKi.**

### notebooks, notebook-create, notebook-update and notebook-remove

Manage [notebooks](/user-guide/notebooks) in the QuKi folder:

```sh
quki notebooks
quki notebook-create Work [--label W] [--name "Day job"] [--colour "#388bfd"] [--list-order newest|manual]
quki notebook-update Work [--label W] [--name "New name"] [--colour "#a371f7"] [--list-order manual]
quki notebook-update Work --name ""                  # clear the display name
quki notebook-remove Work                            # leave its QuKis in the folder (unlisted)
quki notebook-remove Work --move-to-main [--keep-images]  # move active QuKis to main first
```

- `notebooks` lists the main folder (`"id": ""`) first, followed by each notebook subfolder in tab order, with `id`, `label`, `name`, `colour`, `listOrder` and `position`.
- `notebook-create <folder>` creates the subfolder (or adopts an existing unmarked subfolder without touching its files) and writes `.quki/notebook.json`. `--label` defaults to the next free letter (1–2 characters), `--colour` to the next rainbow colour, and `--list-order` to `newest`.
- `notebook-update <notebook>` changes only the fields you pass (`main` updates the main folder). Pass `--name ""` to clear the display name.
- `notebook-remove <notebook>` removes `.quki/notebook.json` so the subfolder stops being a notebook; **no files are deleted**, and the main folder cannot be removed. With `--move-to-main`, active QuKis in that notebook are moved to the main folder first (if any is locked, the command stops with an error before moving anything; trashed QuKis stay in the subfolder). Returns `{"status": "removed", "notebook": "Work", "moved": [{"from": "…", "to": "…"}]}`.

### trash and restore

```sh
quki trash <id> [--notebook <notebook>]      # {"status": "trashed", "id": "…", "notebookId": "…"}
quki restore <id> [--notebook <notebook>]    # {"status": "restored", "id": "…", "renamed": false, "notebookId": "…"}
```

Both exit with `1` and `Error: … not found` for an unknown ID. `trash` is refused for a locked QuKi. `restore` brings back the QuKi's marks except any self-destruct timer (which is cleared), and avoids name collisions by assigning a numbered ID (`"renamed": true`) if an active QuKi already uses that name.

### delete

```sh
quki delete <id> [--notebook <notebook>]                  # permanently delete a trashed QuKi
quki delete <id> [--notebook <notebook>] --keep-images    # ...but keep its images
```

Permanently deletes a QuKi that's already in Trash (`{"status": "deleted", "id": "…", "notebookId": "…"}`). By default it also deletes any image in that notebook's `media/` folder that the QuKi linked to and no other QuKi in that notebook, active or trashed, still links to. `delete` only works on trashed QuKis (`trash` first); an ID not in Trash fails with exit code `1`.

### empty-trash

```sh
quki empty-trash --notebook main [--keep-images]   # {"deletedCount": 3}
quki empty-trash --all-notebooks [--keep-images]   # {"deletedCount": 5}
```

Permanently deletes everything in Trash, whatever its age. You must pass either `--notebook <notebook>` or `--all-notebooks`; running `empty-trash` with neither exits with `1`.

### purge-expired

```sh
quki purge-expired [--notebook <notebook>] [--keep-images]
# {"purged": [{"notebookId": "", "id": "…"}]}
```

Permanently deletes only QuKis that have been in Trash for 30 days or more (across every notebook, or in one `--notebook`). It's the same clean-up the app runs at every launch. Run it from a scheduled job if you use the tools without the app.

### search

```sh
quki search "dentist"
quki search "dentist" --notebook Work
quki search "dentist" --trash        # also search Trash
```

Returns matching QuKis (across every notebook unless `--notebook` is given) with the same fields as `list` plus `snippet` (the text and match offsets around the first match, or `null` for an empty query). Matching ignores case and leading or trailing spaces. An empty query returns everything.

### export

```sh
quki export ~/backups/qukis-2026-09-26.tar.gz
```

```json
{ "path": "/home/you/backups/qukis-2026-09-26.tar.gz", "activeCount": 42, "trashCount": 7, "mediaCount": 5 }
```

Writes the whole library — the main folder and every notebook, active and trashed QuKis, `.meta` records and marks, `media` folders and `.quki` configuration — to one `.tar.gz` archive. Extracting it gives you a folder QuKi Notes can open as-is. It overwrites the output file if it exists.

### write-image

```sh
quki write-image ~/Pictures/receipt.jpg [--ext png] [--notebook Work]
```

```json
{ "notebookId": "Work", "relativePath": "media/5b1e….jpg", "absolutePath": "/home/you/QuKi/Work/media/5b1e….jpg" }
```

Copies an image into a notebook's `media` folder (the main folder's by default) under a new random name. Nothing links to it yet: put `![](media/5b1e….jpg)` into a QuKi in that same notebook to show it. The extension comes from the source file name; override it with `--ext png`.
