#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  changeMarks,
  copyInLibrary,
  deleteTrashedInLibrary,
  InvalidNotebookError,
  listLibrary,
  listLibraryTrash,
  LockedError,
  moveInLibrary,
  NotFoundError,
  QuKiStore,
  readInLibrary,
  resolveNotebook,
  restoreInLibrary,
  saveInLibrary,
  searchLibrary,
  sweepExpired,
  trashInLibrary,
} from 'quki-core';
import { NodeFsBackend } from 'quki-core/node';
import { z } from 'zod';

import { resolveDesktopStorageDir } from './desktopDir.js';
import { isSameFile, serialQueue } from './serialize.js';
import {
  notebookShape,
  exportOutputShape,
  listActiveOutputShape,
  listTrashOutputShape,
  quKiDetailShape,
  saveResultShape,
  searchOutputShape,
  writeImageOutputShape,
} from './schemas.js';

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function ok(value: object): ToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value as Record<string, unknown>,
  };
}

function hasArchiveExtension(outputPath: string): boolean {
  const lower = outputPath.toLowerCase();
  return lower.endsWith('.tar.gz') || lower.endsWith('.tgz');
}

function exportExistsError(outputPath: string): Error {
  return new Error(`A file already exists at ${outputPath}. Choose a new file name; quki_export never overwrites.`);
}

function errorResult(err: unknown): ToolResult {
  const message = err instanceof Error ? err.message : String(err);
  let hint = '';
  if (err instanceof NotFoundError) hint = ' Check the id against quki_list_active or quki_list_trash, and the notebook against quki_list_notebooks.';
  else if (err instanceof LockedError) hint = ' Unlock it explicitly with quki_set_marks (lock: false) if the user wants it changed.';
  else if (err instanceof InvalidNotebookError) hint = ' See quki_list_notebooks.';
  return { content: [{ type: 'text', text: `Error: ${message}${hint}` }], isError: true };
}

const notebookParam = z
  .string()
  .optional()
  .describe('The notebook: its folder name from quki_list_notebooks, or "main" for the main QuKi folder. Omit to cover every notebook.');

const notebookParamForId = z
  .string()
  .optional()
  .describe('The notebook holding the QuKi. Omit and it is found in whichever notebook has it; required only if two notebooks have the same id.');

const idParam = z.string().describe('The QuKi id, i.e. its filename without the .md extension.');

export function createServer(rootDir: string): McpServer {
  const store = new QuKiStore(new NodeFsBackend(rootDir));

  const server = new McpServer({ name: 'quki-mcp', version: '0.1.0' });

  /**
   * Every tool runs the self-destruct sweep first (rule 27), so a QuKi whose
   * time has passed is already in Trash before anything lists, reads or edits.
   */
  const serially = serialQueue();
  const wrap = (fn: () => Promise<ToolResult>): Promise<ToolResult> =>
    serially(() =>
      sweepExpired(store)
        .then(fn)
        .catch((err: unknown) => errorResult(err)),
    );

  const readOnly = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
  const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

  server.registerTool(
    'quki_list_active',
    {
      title: 'List active QuKis',
      description:
        'Lists every QuKi currently in the QuKi folder or any of its notebooks (not trashed), in the order the app shows: ' +
        "pinned first, then each notebook's own order (Newest first, or Manual). Each item says which notebook it is in (notebookId, " +
        'notebookLabel), whether it is locked, and carries its marks (dog-ear, pin, lock, self-destruct time, order). ' +
        'Scans the folder fresh on every call. QuKis whose self-destruct time has passed have already been moved to Trash.',
      inputSchema: { notebook: notebookParam },
      outputSchema: listActiveOutputShape,
      annotations: readOnly,
    },
    ({ notebook }) => wrap(async () => ok({ qukis: await listLibrary(store, { notebook }) })),
  );

  server.registerTool(
    'quki_list_trash',
    {
      title: 'List trashed QuKis',
      description:
        'Lists every QuKi currently in the trash of every notebook (or one notebook), including its deletedAt timestamp ' +
        '(null if unknown) and the notebook it is in. Each notebook has its own Trash.',
      inputSchema: { notebook: notebookParam },
      outputSchema: listTrashOutputShape,
      annotations: readOnly,
    },
    ({ notebook }) => wrap(async () => ok({ qukis: await listLibraryTrash(store, { notebook }) })),
  );

  server.registerTool(
    'quki_read',
    {
      title: 'Read an active QuKi',
      description:
        "Reads one active QuKi's full body, marks and notebook by id (in any notebook). Use the returned modifiedAt as " +
        'expectedModifiedAt on a later quki_save. A locked QuKi (locked: true) can be read but not edited.',
      inputSchema: { id: idParam, notebook: notebookParamForId },
      outputSchema: quKiDetailShape,
      annotations: readOnly,
    },
    ({ id, notebook }) => wrap(async () => ok(await readInLibrary(store, id, { notebook }))),
  );

  server.registerTool(
    'quki_read_trash',
    {
      title: 'Read a trashed QuKi',
      description: "Reads one trashed QuKi's full body, marks and notebook by id, without restoring it.",
      inputSchema: { id: idParam, notebook: notebookParamForId },
      outputSchema: quKiDetailShape,
      annotations: readOnly,
    },
    ({ id, notebook }) => wrap(async () => ok(await readInLibrary(store, id, { notebook, trash: true }))),
  );

  server.registerTool(
    'quki_save',
    {
      title: 'Create or update a QuKi',
      description:
        'Creates a new QuKi (omit id; it goes to the main folder unless notebook is given) or updates an existing one ' +
        '(pass id; it is found in whichever notebook holds it). Updating REQUIRES expectedModifiedAt - ' +
        'the modifiedAt from your most recent quki_read or quki_save on this id - so a concurrent edit is detected ' +
        'rather than overwritten; a mismatch comes back as status "conflict" with the current body, not an error. ' +
        'A LOCKED QuKi is read-only: updating it is refused with an error until it is unlocked (quki_set_marks). ' +
        'Marks are never changed by a save. ' +
        'Saving an empty body to an existing QuKi saves it empty. Creating a new QuKi with an empty body creates nothing: ' +
        'it comes back as status "skipped-empty".',
      inputSchema: {
        id: z.string().optional().describe('Omit to create a new QuKi. Provide to update an existing one.'),
        body: z.string().describe('The full markdown body to save.'),
        expectedModifiedAt: z
          .string()
          .optional()
          .describe('Required when updating (id is set). The modifiedAt baseline from your last read of this QuKi.'),
        notebook: z
          .string()
          .optional()
          .describe('The notebook to create the QuKi in (default: main). When updating, only needed if the id is in two notebooks.'),
      },
      outputSchema: saveResultShape,
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ id, body, expectedModifiedAt, notebook }) =>
      wrap(async () => ok(await saveInLibrary(store, { id: id ?? null, body, expectedModifiedAt, notebook }))),
  );

  server.registerTool(
    'quki_trash',
    {
      title: 'Move a QuKi to trash',
      description:
        "Moves an active QuKi to its notebook's trash. Recoverable with quki_restore for 30 days, after which " +
        'purgeExpiredTrash removes it. Refused for a LOCKED QuKi.',
      inputSchema: { id: idParam, notebook: notebookParamForId },
      outputSchema: { status: z.literal('trashed'), id: z.string(), notebookId: z.string() },
      annotations: writes,
    },
    ({ id, notebook }) => wrap(async () => ok({ status: 'trashed', id, notebookId: await trashInLibrary(store, id, { notebook }) })),
  );

  server.registerTool(
    'quki_restore',
    {
      title: 'Restore a QuKi from trash',
      description:
        'Moves a trashed QuKi back to active in its notebook. Its images and marks come back, except a self-destruct time, which is cleared.',
      inputSchema: { id: idParam, notebook: notebookParamForId },
      outputSchema: { status: z.literal('restored'), id: z.string(), notebookId: z.string(), renamed: z.boolean() },
      annotations: writes,
    },
    ({ id, notebook }) => wrap(async () => ok({ status: 'restored', ...(await restoreInLibrary(store, id, { notebook })) })),
  );

  server.registerTool(
    'quki_delete',
    {
      title: 'Permanently delete a trashed QuKi',
      description:
        'Permanently deletes a QuKi already in trash. Cannot be undone. By default, also deletes any image the ' +
        "QuKi referenced in its notebook's media/ if no other active or trashed QuKi still references it.",
      inputSchema: {
        id: idParam,
        notebook: notebookParamForId,
        deleteOrphanedImages: z.boolean().optional().describe('Default true. Set false to keep now-unreferenced images.'),
      },
      outputSchema: { status: z.literal('deleted'), id: z.string(), notebookId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ id, notebook, deleteOrphanedImages }) =>
      wrap(async () =>
        ok({ status: 'deleted', id, notebookId: await deleteTrashedInLibrary(store, id, { notebook, deleteOrphanedImages }) }),
      ),
  );

  server.registerTool(
    'quki_empty_trash',
    {
      title: 'Empty a trash',
      description:
        'Permanently deletes every QuKi currently in trash, regardless of age. Cannot be undone. Name the notebook whose ' +
        "trash to empty, or pass allNotebooks: true for every notebook's trash; with neither it does nothing and reports an error.",
      inputSchema: {
        notebook: z.string().optional().describe('The notebook whose trash to empty ("main" for the main folder).'),
        allNotebooks: z.boolean().optional().describe("Empty every notebook's trash."),
        deleteOrphanedImages: z.boolean().optional().describe('Default true. Set false to keep now-unreferenced images.'),
      },
      outputSchema: { deletedCount: z.number() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ notebook, allNotebooks, deleteOrphanedImages }) =>
      wrap(async () => {
        if (notebook === undefined && !allNotebooks) throw new InvalidNotebookError('Name a notebook, or pass allNotebooks: true');
        const notebooks = notebook === undefined ? await store.listNotebooks() : [await resolveNotebook(store, notebook)];
        let deletedCount = 0;
        for (const b of notebooks) deletedCount += (await (await store.notebook(b.id)).emptyTrash({ deleteOrphanedImages })).deletedCount;
        return ok({ deletedCount });
      }),
  );

  server.registerTool(
    'quki_purge_expired_trash',
    {
      title: 'Purge trash older than 30 days',
      description:
        'Permanently deletes only trashed QuKis whose deletedAt is at least 30 days old, in every notebook (or one). ' +
        'There is no "app launch" in this environment, so callers decide when to invoke this.',
      inputSchema: {
        notebook: notebookParam,
        deleteOrphanedImages: z.boolean().optional().describe('Default true. Set false to keep now-unreferenced images.'),
      },
      outputSchema: { purged: z.array(z.object({ notebookId: z.string(), id: z.string() })) },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ notebook, deleteOrphanedImages }) =>
      wrap(async () => {
        if (notebook === undefined) return ok(await store.purgeExpiredTrashAll({ deleteOrphanedImages }));
        const b = await resolveNotebook(store, notebook);
        const { purgedIds } = await (await store.notebook(b.id)).purgeExpiredTrash({ deleteOrphanedImages });
        return ok({ purged: purgedIds.map((id) => ({ notebookId: b.id, id })) });
      }),
  );

  server.registerTool(
    'quki_search',
    {
      title: 'Search QuKis by body text',
      description:
        'Case-insensitive substring search over every QuKi body in every notebook (or one), trimmed query. Each result says ' +
        'which notebook it is in and carries a snippet. Reads every body on every call by design - the collection is small ' +
        'and no index is maintained.',
      inputSchema: {
        query: z.string().describe('Substring to search for. An empty/whitespace-only query returns the full active list.'),
        includeTrash: z.boolean().optional().describe('Default false. Set true to also search trashed QuKis.'),
        notebook: notebookParam,
      },
      outputSchema: searchOutputShape,
      annotations: readOnly,
    },
    ({ query, includeTrash, notebook }) =>
      wrap(async () => {
        const matches = await searchLibrary(store, query, { notebook, includeTrash });
        return ok({ results: matches.map((m) => ({ ...m.item, snippet: m.snippet })) });
      }),
  );

  server.registerTool(
    'quki_set_marks',
    {
      title: "Set or clear a QuKi's marks",
      description:
        'Changes only the marks you name; every other mark and the text are untouched. dogEar and pin: true to set, ' +
        'false to clear. lock: true makes the QuKi read-only (it cannot be edited, trashed or moved, but can be copied); ' +
        'lock: false is the explicit unlock (and also clears lockAllowsChecks). lockAllowsChecks only applies while ' +
        'locked. selfDestruct is a duration - "1h", "3d", "2w" (whole hours, days or weeks) - after which the QuKi goes to ' +
        'Trash, even if locked; "never" cancels it. order is the QuKi\'s place in a Manual-order notebook (null clears it). ' +
        'Returns the QuKi with its marks.',
      inputSchema: {
        id: idParam,
        notebook: notebookParamForId,
        dogEar: z.boolean().optional(),
        pin: z.boolean().optional(),
        lock: z.boolean().optional(),
        lockAllowsChecks: z.boolean().optional(),
        selfDestruct: z.string().optional().describe('"1h", "3d", "2w" or "never".'),
        order: z.number().nullable().optional(),
      },
      outputSchema: quKiDetailShape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ id, notebook, ...changes }) => wrap(async () => ok(await changeMarks(store, id, changes, { notebook }))),
  );

  server.registerTool(
    'quki_list_notebooks',
    {
      title: 'List notebooks',
      description:
        'Lists the notebooks: the main QuKi folder (id "") first, then each notebook folder, with its label, name, colour and list order.',
      outputSchema: { notebooks: z.array(z.object(notebookShape)) },
      annotations: readOnly,
    },
    () => wrap(async () => ok({ notebooks: await store.listNotebooks() })),
  );

  server.registerTool(
    'quki_create_notebook',
    {
      title: 'Create a notebook',
      description:
        'Makes a notebook of a folder name (a new folder, or an existing folder that is adopted; nothing in it is touched). ' +
        'The label defaults to the next free letter and the colour to the next in the rainbow.',
      inputSchema: {
        folder: z.string().describe('The folder name, which becomes the notebook id.'),
        label: z.string().optional().describe('One or two characters.'),
        name: z.string().optional(),
        colour: z.string().optional(),
        listOrder: z.enum(['newest', 'manual']).optional(),
      },
      outputSchema: notebookShape,
      annotations: writes,
    },
    (params) => wrap(async () => ok(await store.createNotebook(params))),
  );

  server.registerTool(
    'quki_update_notebook',
    {
      title: 'Update a notebook',
      description: "Changes only the fields named of a notebook's label, name, colour or list order. name: null clears the name.",
      inputSchema: {
        notebook: z.string().describe('The notebook folder name, or "main".'),
        label: z.string().optional(),
        name: z.string().nullable().optional(),
        colour: z.string().optional(),
        listOrder: z.enum(['newest', 'manual']).optional(),
      },
      outputSchema: notebookShape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ notebook, ...patch }) => wrap(async () => ok(await store.updateNotebook((await resolveNotebook(store, notebook)).id, patch))),
  );

  server.registerTool(
    'quki_remove_notebook',
    {
      title: 'Remove a notebook',
      description:
        "Removes a notebook's marker so the folder stops being a notebook; no file is deleted. With moveQuKisToMain the " +
        "notebook's QuKis are first moved into the main folder (a locked QuKi stops this before anything moves). " +
        'Without it the QuKis stay in the folder and leave the list until the notebook is created again.',
      inputSchema: {
        notebook: z.string().describe('The notebook folder name.'),
        moveQuKisToMain: z.boolean().optional(),
        deleteOrphanedImages: z.boolean().optional(),
      },
      outputSchema: {
        status: z.literal('removed'),
        notebook: z.string(),
        moved: z.array(z.object({ from: z.string(), to: z.string() })),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    ({ notebook, moveQuKisToMain, deleteOrphanedImages }) =>
      wrap(async () => {
        const id = (await resolveNotebook(store, notebook)).id;
        const { moved } = await store.removeNotebook(id, { moveQuKisToMain, deleteOrphanedImages });
        return ok({ status: 'removed', notebook: id, moved });
      }),
  );

  server.registerTool(
    'quki_move',
    {
      title: 'Move a QuKi to another notebook',
      description:
        'Moves a QuKi, with its marks except its place in the list, to another notebook; its images come along. A name taken ' +
        'in the target gets a new one (the result gives the new id). Refused for a LOCKED QuKi.',
      inputSchema: { id: idParam, toNotebook: z.string().describe('The target notebook ("main" for the main folder).'), notebook: notebookParamForId },
      outputSchema: { id: z.string(), renamed: z.boolean(), fromNotebook: z.string(), toNotebook: z.string() },
      annotations: writes,
    },
    ({ id, toNotebook, notebook }) => wrap(async () => ok(await moveInLibrary(store, id, toNotebook, { notebook }))),
  );

  server.registerTool(
    'quki_copy',
    {
      title: 'Copy a QuKi to another notebook',
      description:
        'Puts a new QuKi with the same text and no marks in another notebook (its images are copied too) and leaves the ' +
        'original alone. Allowed for a locked QuKi. The result gives the new id.',
      inputSchema: { id: idParam, toNotebook: z.string().describe('The target notebook ("main" for the main folder).'), notebook: notebookParamForId },
      outputSchema: { id: z.string(), fromNotebook: z.string(), toNotebook: z.string() },
      annotations: writes,
    },
    ({ id, toNotebook, notebook }) => wrap(async () => ok(await copyInLibrary(store, id, toNotebook, { notebook }))),
  );

  server.registerTool(
    'quki_write_image',
    {
      title: "Write an image into a notebook's media/",
      description:
        "Writes base64-encoded image bytes into a notebook's media/ folder (the main folder's unless notebook is given) under a " +
        'generated name and returns the relative link to embed in a QuKi of that notebook, e.g. ![alt](media/xxxx.png), ' +
        'plus the resolved absolute path.',
      inputSchema: {
        bytesBase64: z.string().describe('The image file contents, base64-encoded.'),
        extension: z.string().describe('File extension without the dot, e.g. "png" or "jpg".'),
        notebook: z.string().optional().describe('The notebook the image is for (default: main).'),
      },
      outputSchema: writeImageOutputShape,
      annotations: writes,
    },
    ({ bytesBase64, extension, notebook }) =>
      wrap(async () => {
        const target = await resolveNotebook(store, notebook);
        return ok(await (await store.notebook(target.id)).writeImage(Buffer.from(bytesBase64, 'base64'), extension));
      }),
  );

  server.registerTool(
    'quki_export',
    {
      title: 'Export the entire library',
      description:
        "Produces the complete library - every active and trashed QuKi of every notebook, their sidecars (marks), each notebook's " +
        'configuration and every image in media/ - as one gzipped tar archive mirroring the QuKi folder layout, and ' +
        'writes it to outputPath. This is the backup and migration story. The archive is written straight to disk and ' +
        'never returned inline: a real library (especially with images) can easily exceed a tool result size limit, so ' +
        'only counts and the path come back. The path must end in .tar.gz or .tgz, must not already exist (an existing ' +
        'file is never overwritten: choose a new name) and its folder must already exist.',
      inputSchema: {
        outputPath: z
          .string()
          .describe('Absolute (or cwd-relative) path of a NEW file ending in .tar.gz or .tgz, in an existing folder.'),
      },
      outputSchema: exportOutputShape,
      annotations: writes,
    },
    ({ outputPath }) =>
      wrap(async () => {
        if (!hasArchiveExtension(outputPath)) throw new Error('outputPath must end in .tar.gz or .tgz');
        if (existsSync(outputPath)) throw exportExistsError(outputPath);
        const result = await store.exportLibrary();
        try {
          writeFileSync(outputPath, result.bytes, { flag: 'wx' });
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw exportExistsError(outputPath);
          throw err;
        }
        return ok({
          path: outputPath,
          activeCount: result.activeCount,
          trashCount: result.trashCount,
          mediaCount: result.mediaCount,
        });
      }),
  );

  return server;
}

async function main(): Promise<void> {
  const rootDir = process.argv[2] ?? process.env.QUKI_DIR ?? resolveDesktopStorageDir();
  if (!rootDir) {
    process.stderr.write('Usage: quki-mcp <qukiFolderPath>  (or set QUKI_DIR)\n');
    process.exit(1);
  }
  const server = createServer(rootDir);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

/**
 * Only run the server when this module is executed directly (`node
 * dist/server.js <dir>`, or via the `quki-mcp` bin entry) - never as a side
 * effect of importing it, e.g. from a test or from another host embedding
 * createServer() directly. Without this guard the module could never be
 * imported as a library: main() would always run at load time and, with no
 * argument, call process.exit(1) before the importer's own code ran.
 */
function isRunDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return isSameFile(fileURLToPath(import.meta.url), entry);
}

if (isRunDirectly()) {
  main().catch((err: unknown) => {
    process.stderr.write(`Fatal: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  });
}
