#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

import {
  changeMarks,
  copyInLibrary,
  deleteTrashedInLibrary,
  listLibrary,
  listLibraryTrash,
  LockedError,
  moveInLibrary,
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

import { parseArgs, stringFlag, type ArgSpec } from './argv.js';
import { resolveDesktopStorageDir } from './desktopDir.js';

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function fail(message: string): never {
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}

const USAGE =
  'usage: quki --dir <path> <command> [args]\n' +
  'Every command that lists or searches covers all notebooks unless --notebook <folder|main> is given; a command that takes an id\n' +
  'finds it in whichever notebook holds it (--notebook names the notebook when two have the same id).\n' +
  'commands: list [--trash] [--notebook <b>] | read <id> [--trash] [--notebook <b>] | ' +
  'save [--id <id>] (--file <path> | --stdin) [--expected-modified-at <iso>] [--notebook <b>] | ' +
  'trash <id> | restore <id> | delete <id> [--keep-images]  (each with [--notebook <b>]) | ' +
  'empty-trash (--notebook <b> | --all-notebooks) [--keep-images] | purge-expired [--notebook <b>] [--keep-images] | ' +
  'search <query> [--trash] [--notebook <b>] | export <outFile> | write-image <path> [--ext <ext>] [--notebook <b>] | ' +
  'set-marks <id> [--dog-ear on|off] [--pin on|off] [--lock on|off] [--lock-allows-checks on|off] ' +
  '[--self-destruct <1h|3d|2w|never>] [--order <number|none>] [--notebook <b>] | ' +
  'move <id> --to <notebook> [--notebook <from>] [--keep-images] | copy <id> --to <notebook> [--notebook <from>] | ' +
  'notebooks | notebook-create <folder> [--label <l>] [--name <n>] [--colour <c>] [--list-order newest|manual] | ' +
  'notebook-update <notebook> [--label <l>] [--name <n|"">] [--colour <c>] [--list-order newest|manual] | ' +
  'notebook-remove <notebook> [--move-to-main] [--keep-images]\n' +
  'A locked QuKi cannot be edited, trashed or moved (copy is allowed); unlock it with set-marks --lock off.\n' +
  'Self-destructed QuKis are moved to Trash at the start of every command.';

const ARG_SPEC: ArgSpec = {
  booleanFlags: ['trash', 'stdin', 'keep-images', 'all-notebooks', 'move-to-main'],
  valueFlags: [
    'dir',
    'id',
    'file',
    'expected-modified-at',
    'ext',
    'notebook',
    'to',
    'label',
    'name',
    'colour',
    'list-order',
    'dog-ear',
    'pin',
    'lock',
    'lock-allows-checks',
    'self-destruct',
    'order',
  ],
};

function onOff(flags: Record<string, string | boolean>, key: string): boolean | undefined {
  const value = stringFlag(flags, key);
  if (value === undefined) return undefined;
  if (value === 'on' || value === 'true') return true;
  if (value === 'off' || value === 'false') return false;
  return fail(`--${key} takes on or off`);
}

function listOrderFlag(flags: Record<string, string | boolean>): 'newest' | 'manual' | undefined {
  const value = stringFlag(flags, 'list-order');
  if (value !== undefined && value !== 'newest' && value !== 'manual') fail('--list-order takes newest or manual');
  return value as 'newest' | 'manual' | undefined;
}

function requireId(positional: string[], command: string): string {
  const id = positional[1];
  if (!id) fail(`${command} requires an id`);
  return id;
}

async function main(): Promise<void> {
  let positional: string[];
  let flags: Record<string, string | boolean>;
  try {
    ({ positional, flags } = parseArgs(process.argv.slice(2), ARG_SPEC));
  } catch (err) {
    fail(`${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
  }
  const dir = stringFlag(flags, 'dir') ?? process.env.QUKI_DIR ?? resolveDesktopStorageDir();
  if (!dir) fail(`--dir <path> is required (or set QUKI_DIR)\n${USAGE}`);

  const command = positional[0];
  if (!command) fail(USAGE);

  const store = new QuKiStore(new NodeFsBackend(dir));
  const notebook = stringFlag(flags, 'notebook');
  const deleteOrphanedImages = !flags['keep-images'];

  const swept = await sweepExpired(store);
  if (swept.length > 0) {
    process.stderr.write(
      `Self-destructed ${swept.length} QuKi(s) to Trash: ${swept.map((s) => (s.notebookId === '' ? s.id : `${s.notebookId}/${s.id}`)).join(', ')}\n`,
    );
  }

  switch (command) {
    case 'list': {
      printJson(flags.trash ? await listLibraryTrash(store, { notebook }) : await listLibrary(store, { notebook }));
      break;
    }
    case 'read': {
      printJson(await readInLibrary(store, requireId(positional, 'read'), { notebook, trash: Boolean(flags.trash) }));
      break;
    }
    case 'save': {
      const id = stringFlag(flags, 'id') ?? null;
      const filePath = stringFlag(flags, 'file');
      let body: string;
      if (filePath !== undefined) {
        body = readFileSync(filePath, 'utf8');
      } else if (flags.stdin) {
        body = await readStdin();
      } else {
        fail('save requires --file <path> or --stdin');
      }
      const result = await saveInLibrary(store, {
        id,
        body,
        expectedModifiedAt: stringFlag(flags, 'expected-modified-at'),
        notebook,
      });
      printJson(result);
      if (result.status === 'conflict') process.exitCode = 2;
      break;
    }
    case 'trash': {
      const id = requireId(positional, 'trash');
      printJson({ status: 'trashed', id, notebookId: await trashInLibrary(store, id, { notebook }) });
      break;
    }
    case 'restore': {
      const id = requireId(positional, 'restore');
      printJson({ status: 'restored', ...(await restoreInLibrary(store, id, { notebook })) });
      break;
    }
    case 'delete': {
      const id = requireId(positional, 'delete');
      const notebookId = await deleteTrashedInLibrary(store, id, { notebook, deleteOrphanedImages });
      printJson({ status: 'deleted', id, notebookId });
      break;
    }
    case 'empty-trash': {
      if (notebook === undefined && !flags['all-notebooks']) fail('empty-trash needs --notebook <b> or --all-notebooks');
      let deletedCount = 0;
      const notebooks = notebook === undefined ? await store.listNotebooks() : [await resolveNotebook(store, notebook)];
      for (const b of notebooks) deletedCount += (await (await store.notebook(b.id)).emptyTrash({ deleteOrphanedImages })).deletedCount;
      printJson({ deletedCount });
      break;
    }
    case 'purge-expired': {
      if (notebook === undefined) {
        printJson(await store.purgeExpiredTrashAll({ deleteOrphanedImages }));
      } else {
        const b = await resolveNotebook(store, notebook);
        const { purgedIds } = await (await store.notebook(b.id)).purgeExpiredTrash({ deleteOrphanedImages });
        printJson({ purged: purgedIds.map((id) => ({ notebookId: b.id, id })) });
      }
      break;
    }
    case 'search': {
      const matches = await searchLibrary(store, positional[1] ?? '', { notebook, includeTrash: Boolean(flags.trash) });
      printJson(matches.map((m) => ({ ...m.item, snippet: m.snippet })));
      break;
    }
    case 'export': {
      const outFile = positional[1];
      if (!outFile) fail('export requires an output file path');
      const result = await store.exportLibrary();
      writeFileSync(outFile, result.bytes);
      printJson({
        path: outFile,
        activeCount: result.activeCount,
        trashCount: result.trashCount,
        mediaCount: result.mediaCount,
      });
      break;
    }
    case 'write-image': {
      const filePath = positional[1];
      if (!filePath) fail('write-image requires a source file path');
      const ext = stringFlag(flags, 'ext') ?? filePath.split('.').pop() ?? 'bin';
      const target = await resolveNotebook(store, notebook);
      printJson({ notebookId: target.id, ...(await (await store.notebook(target.id)).writeImage(readFileSync(filePath), ext)) });
      break;
    }
    case 'set-marks': {
      const id = requireId(positional, 'set-marks');
      const orderText = stringFlag(flags, 'order');
      const order = orderText === undefined ? undefined : orderText === 'none' ? null : Number(orderText);
      if (typeof order === 'number' && !Number.isFinite(order)) fail('--order takes a number or none');
      const changes = {
        dogEar: onOff(flags, 'dog-ear'),
        pin: onOff(flags, 'pin'),
        lock: onOff(flags, 'lock'),
        lockAllowsChecks: onOff(flags, 'lock-allows-checks'),
        selfDestruct: stringFlag(flags, 'self-destruct'),
        order,
      };
      if (Object.values(changes).every((v) => v === undefined)) fail('set-marks needs at least one mark flag');
      printJson(await changeMarks(store, id, changes, { notebook }));
      break;
    }
    case 'move':
    case 'copy': {
      const id = requireId(positional, command);
      const to = stringFlag(flags, 'to');
      if (to === undefined) fail(`${command} requires --to <notebook>`);
      printJson(
        command === 'move'
          ? await moveInLibrary(store, id, to, { notebook, deleteOrphanedImages })
          : await copyInLibrary(store, id, to, { notebook }),
      );
      break;
    }
    case 'notebooks': {
      printJson(await store.listNotebooks());
      break;
    }
    case 'notebook-create': {
      const folder = positional[1];
      if (!folder) fail('notebook-create requires a folder name');
      printJson(
        await store.createNotebook({
          folder,
          label: stringFlag(flags, 'label'),
          name: stringFlag(flags, 'name'),
          colour: stringFlag(flags, 'colour'),
          listOrder: listOrderFlag(flags),
        }),
      );
      break;
    }
    case 'notebook-update': {
      const target = positional[1];
      if (!target) fail('notebook-update requires a notebook');
      const name = stringFlag(flags, 'name');
      printJson(
        await store.updateNotebook((await resolveNotebook(store, target)).id, {
          label: stringFlag(flags, 'label'),
          name: name === '' ? null : name,
          colour: stringFlag(flags, 'colour'),
          listOrder: listOrderFlag(flags),
        }),
      );
      break;
    }
    case 'notebook-remove': {
      const target = positional[1];
      if (!target) fail('notebook-remove requires a notebook');
      const id = (await resolveNotebook(store, target)).id;
      printJson({
        status: 'removed',
        notebook: id,
        ...(await store.removeNotebook(id, { moveQuKisToMain: Boolean(flags['move-to-main']), deleteOrphanedImages })),
      });
      break;
    }
    default:
      fail(`unknown command: ${command}\n${USAGE}`);
  }
}

main().catch((err: unknown) => {
  const hint = err instanceof LockedError ? ' (unlock with: quki set-marks <id> --lock off)' : '';
  fail(`${err instanceof Error ? err.message : String(err)}${hint}`);
});
