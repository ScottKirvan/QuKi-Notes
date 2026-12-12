# quki-mcp (MCP server)

`quki-mcp` lets an AI assistant work with your QuKis: list, read, search, write, mark, organize into notebooks, trash and restore them. It's a [Model Context Protocol](https://modelcontextprotocol.io) server that talks over standard input and output, so any MCP client that can launch a local ("stdio") server can use it.

```
quki-mcp <folder>
```

or, with `QUKI_DIR` set, just `quki-mcp`. Your client starts and stops it for you; you don't normally run it by hand. Without a folder it prints a usage line and exits with code `1`.

::: warning
Whatever the assistant reads from your QuKis goes to the assistant's provider, under their privacy terms. The assistant can also change and permanently delete QuKis. The tools that permanently delete (or remove a notebook) are marked as destructive, for clients that use that hint when asking you to approve a call. Read what you're approving.
:::

## Connecting a client

Replace the folder path with your own. See [Pointing the tools at your QuKis](/command-line/#pointing-the-tools-at-your-qukis) for how to find it.

**Claude Desktop, and other clients configured with an `mcpServers` JSON file:**

```json
{
  "mcpServers": {
    "quki": {
      "command": "quki-mcp",
      "args": ["/home/you/Documents/qukis"]
    }
  }
}
```

On Windows, write backslashes in the path twice: `"C:\\Users\\you\\Documents\\qukis"`.

**Claude Code:**

```sh
claude mcp add quki -- quki-mcp /home/you/Documents/qukis
```

If the client reports that it can't start the server, it usually can't find `quki-mcp` on its `PATH`. Desktop apps often don't see the same `PATH` as your terminal. Put the tool's full path in `command` instead.

## How calls behave

- **Self-destruct timers run first.** Every tool call first moves any QuKis whose [self-destruct](/user-guide/properties#self-destruct) time has passed to their notebook's Trash (even if locked), before listing, reading or changing anything.
- **Notebook and mark fields on every QuKi.** Summaries and details include `notebookId` (`""` for the main folder, otherwise the notebook's subfolder name), `notebookLabel`, `notebookName`, `locked` (`boolean`) and `marks` (`dogEaredAt`, `pinnedAt`, `order`, `sortAt`, `sortAtFor`, `lockedAt`, `lockAllowsChecks`, `expiresAt`, `caret` — only the fields that are set).
- **The optional `notebook` input.** Pass a notebook's folder name, or `"main"` for the main QuKi folder. Tools that list or search cover every notebook when `notebook` is omitted. Tools that take an `id` find the QuKi in whichever notebook holds it (`notebook` is only needed if two notebooks share the same `id`). Creating a new QuKi or writing an image defaults to `"main"` when `notebook` is omitted.
- **List order matches the app.** `quki_list_active` orders pinned QuKis first (most recently pinned first), then each notebook's remaining QuKis in that notebook's own order (`newest` or `manual`).
- **Locked QuKis are read-only.** `quki_save` (when updating), `quki_trash` and `quki_move` refuse a locked QuKi and return an error telling the assistant to unlock explicitly with `quki_set_marks` (`lock: false`) only if the user wants it changed. `quki_read` and `quki_copy` are allowed on a locked QuKi.

## Tools

IDs are file names without `.md`, as in the [CLI](/command-line/cli). Every result is returned both as JSON text and as structured content.

### Reading, searching and saving QuKis

| Tool | Inputs | Returns | Changes files? |
|---|---|---|---|
| `quki_list_active` | `notebook` (optional) | `qukis`: active QuKis in app order, with `id`, `filename`, `createdAt`, `modifiedAt`, `notebookId`, `notebookLabel`, `notebookName`, `locked`, `marks` | No |
| `quki_list_trash` | `notebook` (optional) | `qukis`: the same fields plus `deletedAt` (`null` if unknown) | No |
| `quki_read` | `id`; `notebook` (optional) | `id`, `filename`, `body`, `createdAt`, `modifiedAt`, `notebookId`, `notebookLabel`, `notebookName`, `locked`, `marks` | No |
| `quki_read_trash` | `id`; `notebook` (optional) | The same, for a trashed QuKi (without restoring it) | No |
| `quki_search` | `query`; `includeTrash` (default `false`); `notebook` (optional) | `results`: matching QuKis with `snippet` (and `deletedAt` for trashed matches). Case-insensitive; an empty query returns everything. | No |
| `quki_save` | `body`; `id` and `expectedModifiedAt` to update; `notebook` (optional) | `status`: `saved`, `skipped-empty` or `conflict`, plus `notebookId` and details | Yes |

### Marks, notebooks, moving and copying

| Tool | Inputs | Returns | Changes files? |
|---|---|---|---|
| `quki_set_marks` | `id`; optional `notebook`, `dogEar` (`boolean`), `pin` (`boolean`), `lock` (`boolean`), `lockAllowsChecks` (`boolean`), `selfDestruct` (`"1h"`, `"3d"`, `"2w"` or `"never"`), `order` (`number` or `null`) | Updated QuKi detail with `marks` and `locked`. Changes only the marks named; `lock: false` also clears `lockAllowsChecks`. | Yes |
| `quki_list_notebooks` | none | `notebooks`: main folder (`id: ""`) first, then each notebook folder, with `id`, `label`, `name`, `colour`, `listOrder` | No |
| `quki_create_notebook` | `folder`; optional `label`, `name`, `colour`, `listOrder` (`"newest"` or `"manual"`) | Created (or adopted) notebook object | Yes |
| `quki_update_notebook` | `notebook` (folder name or `"main"`); optional `label`, `name` (`string` or `null`), `colour`, `listOrder` | Updated notebook object | Yes |
| `quki_remove_notebook` | `notebook`; optional `moveQuKisToMain` (`boolean`), `deleteOrphanedImages` (`boolean`) | `status: "removed"`, `notebook`, `moved` (`[{ from, to }]`). Removes `.quki/notebook.json` without deleting files; refuses to move if any QuKi in the notebook is locked. | Yes (removes marker) |
| `quki_move` | `id`, `toNotebook`; optional `notebook` | `id`, `renamed`, `fromNotebook`, `toNotebook`. Keeps marks except list position; moves linked images. Refused if locked. | Yes |
| `quki_copy` | `id`, `toNotebook`; optional `notebook` | `id` (new random ID), `fromNotebook`, `toNotebook`. Copies text and linked images with no marks; allowed if locked. | Yes |

### Trash, images and export

| Tool | Inputs | Returns | Changes files? |
|---|---|---|---|
| `quki_trash` | `id`; `notebook` (optional) | `status: "trashed"`, `id`, `notebookId`. Refused if locked. | Yes (recoverable) |
| `quki_restore` | `id`; `notebook` (optional) | `status: "restored"`, `id`, `notebookId`, `renamed`. Restores marks except `expiresAt`, which is cleared. | Yes |
| `quki_delete` | `id`; `notebook` (optional); `deleteOrphanedImages` (default `true`) | `status: "deleted"`, `id`, `notebookId` | **Permanent** |
| `quki_empty_trash` | `notebook` or `allNotebooks: true` (one is required); `deleteOrphanedImages` (default `true`) | `deletedCount` | **Permanent** |
| `quki_purge_expired_trash` | `notebook` (optional); `deleteOrphanedImages` (default `true`) | `purged`: `[{ notebookId, id }]` for QuKis trashed 30+ days ago | **Permanent** |
| `quki_write_image` | `bytesBase64`, `extension` (e.g. `png`); `notebook` (optional, default `"main"`) | `relativePath` to use in `![](…)`, plus `absolutePath` | Yes |
| `quki_export` | `outputPath` | `path`, `activeCount`, `trashCount`, `mediaCount` — writes the whole library (every notebook included) as a `.tar.gz` to `outputPath`, which must end in `.tar.gz` or `.tgz`, must not exist yet and must be in an existing folder | Yes (writes archive) |

### Saving and conflicts

`quki_save` works like [`quki save`](/command-line/cli#save):

- Leave out `id` to create a new QuKi (in `"main"` unless `notebook` is given). Creating a new QuKi with an empty `body` writes nothing and returns `status: "skipped-empty"`.
- To update, pass `id` and `expectedModifiedAt` (the `modifiedAt` from the last read or save of that QuKi). Leaving `expectedModifiedAt` out returns an error. Saving an empty `body` to an existing QuKi saves an empty `.md` file. Marks are untouched.
- If the file has changed or been deleted since, nothing is written. The result is `status: "conflict"` with `reason` (`modified` or `deleted`), `currentModifiedAt` and `currentBody`. It's a normal result, not an error, so the assistant can merge and try again.

### Errors

A failed tool call returns an error result (`isError: true`) whose text starts with `Error:`:

- Unknown IDs (including in `quki_delete`) add a hint to check `quki_list_active`, `quki_list_trash` and `quki_list_notebooks`.
- Locked QuKis add a hint naming `quki_set_marks` (`lock: false`).
- `quki_empty_trash` called with neither `notebook` nor `allNotebooks: true` returns an error without deleting anything.

### Limits

- **`quki_export` writes straight to `outputPath` on disk** rather than returning archive bytes inline, so large libraries with images never overflow tool-result limits. It never overwrites an existing file and creates no folders: an existing path or a name without a `.tar.gz` or `.tgz` ending returns an error.
- **30-day Trash purge isn't run on a schedule.** Self-destruct timers move expired QuKis *into* Trash on every tool call, whereas `quki_purge_expired_trash` (removing QuKis in Trash for 30+ days) runs only when called or when the app starts.
- **`quki_write_image` only stores the image.** Add the returned `relativePath` to a QuKi in the same notebook with `quki_save` to show it.
