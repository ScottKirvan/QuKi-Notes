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
  resolveBook,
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
  'Every command that lists or searches covers all books unless --book <folder|main> is given; a command that takes an id\n' +
  'finds it in whichever book holds it (--book names the book when two have the same id).\n' +
  'commands: list [--trash] [--book <b>] | read <id> [--trash] [--book <b>] | ' +
  'save [--id <id>] (--file <path> | --stdin) [--expected-modified-at <iso>] [--book <b>] | ' +
  'trash <id> | restore <id> | delete <id> [--keep-images]  (each with [--book <b>]) | ' +
  'empty-trash (--book <b> | --all-books) [--keep-images] | purge-expired [--book <b>] [--keep-images] | ' +
  'search <query> [--trash] [--book <b>] | export <outFile> | write-image <path> [--ext <ext>] [--book <b>] | ' +
  'set-marks <id> [--dog-ear on|off] [--pin on|off] [--lock on|off] [--lock-allows-checks on|off] ' +
  '[--self-destruct <1h|3d|2w|never>] [--order <number|none>] [--book <b>] | ' +
  'move <id> --to <book> [--book <from>] [--keep-images] | copy <id> --to <book> [--book <from>] | ' +
  'books | book-create <folder> [--label <l>] [--name <n>] [--colour <c>] [--list-order newest|manual] | ' +
  'book-update <book> [--label <l>] [--name <n|"">] [--colour <c>] [--list-order newest|manual] | ' +
  'book-remove <book> [--move-to-main] [--keep-images]\n' +
  'A locked QuKi cannot be edited, trashed or moved (copy is allowed); unlock it with set-marks --lock off.\n' +
  'Self-destructed QuKis are moved to Trash at the start of every command.';

const ARG_SPEC: ArgSpec = {
  booleanFlags: ['trash', 'stdin', 'keep-images', 'all-books', 'move-to-main'],
  valueFlags: [
    'dir',
    'id',
    'file',
    'expected-modified-at',
    'ext',
    'book',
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
  const book = stringFlag(flags, 'book');
  const deleteOrphanedImages = !flags['keep-images'];

  const swept = await sweepExpired(store);
  if (swept.length > 0) {
    process.stderr.write(
      `Self-destructed ${swept.length} QuKi(s) to Trash: ${swept.map((s) => (s.bookId === '' ? s.id : `${s.bookId}/${s.id}`)).join(', ')}\n`,
    );
  }

  switch (command) {
    case 'list': {
      printJson(flags.trash ? await listLibraryTrash(store, { book }) : await listLibrary(store, { book }));
      break;
    }
    case 'read': {
      printJson(await readInLibrary(store, requireId(positional, 'read'), { book, trash: Boolean(flags.trash) }));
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
        book,
      });
      printJson(result);
      if (result.status === 'conflict') process.exitCode = 2;
      break;
    }
    case 'trash': {
      const id = requireId(positional, 'trash');
      printJson({ status: 'trashed', id, bookId: await trashInLibrary(store, id, { book }) });
      break;
    }
    case 'restore': {
      const id = requireId(positional, 'restore');
      printJson({ status: 'restored', ...(await restoreInLibrary(store, id, { book })) });
      break;
    }
    case 'delete': {
      const id = requireId(positional, 'delete');
      const bookId = await deleteTrashedInLibrary(store, id, { book, deleteOrphanedImages });
      printJson({ status: 'deleted', id, bookId });
      break;
    }
    case 'empty-trash': {
      if (book === undefined && !flags['all-books']) fail('empty-trash needs --book <b> or --all-books');
      let deletedCount = 0;
      const books = book === undefined ? await store.listBooks() : [await resolveBook(store, book)];
      for (const b of books) deletedCount += (await (await store.book(b.id)).emptyTrash({ deleteOrphanedImages })).deletedCount;
      printJson({ deletedCount });
      break;
    }
    case 'purge-expired': {
      if (book === undefined) {
        printJson(await store.purgeExpiredTrashAll({ deleteOrphanedImages }));
      } else {
        const b = await resolveBook(store, book);
        const { purgedIds } = await (await store.book(b.id)).purgeExpiredTrash({ deleteOrphanedImages });
        printJson({ purged: purgedIds.map((id) => ({ bookId: b.id, id })) });
      }
      break;
    }
    case 'search': {
      const matches = await searchLibrary(store, positional[1] ?? '', { book, includeTrash: Boolean(flags.trash) });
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
      const target = await resolveBook(store, book);
      printJson({ bookId: target.id, ...(await (await store.book(target.id)).writeImage(readFileSync(filePath), ext)) });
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
      printJson(await changeMarks(store, id, changes, { book }));
      break;
    }
    case 'move':
    case 'copy': {
      const id = requireId(positional, command);
      const to = stringFlag(flags, 'to');
      if (to === undefined) fail(`${command} requires --to <book>`);
      printJson(
        command === 'move'
          ? await moveInLibrary(store, id, to, { book, deleteOrphanedImages })
          : await copyInLibrary(store, id, to, { book }),
      );
      break;
    }
    case 'books': {
      printJson(await store.listBooks());
      break;
    }
    case 'book-create': {
      const folder = positional[1];
      if (!folder) fail('book-create requires a folder name');
      printJson(
        await store.createBook({
          folder,
          label: stringFlag(flags, 'label'),
          name: stringFlag(flags, 'name'),
          colour: stringFlag(flags, 'colour'),
          listOrder: listOrderFlag(flags),
        }),
      );
      break;
    }
    case 'book-update': {
      const target = positional[1];
      if (!target) fail('book-update requires a book');
      const name = stringFlag(flags, 'name');
      printJson(
        await store.updateBook((await resolveBook(store, target)).id, {
          label: stringFlag(flags, 'label'),
          name: name === '' ? null : name,
          colour: stringFlag(flags, 'colour'),
          listOrder: listOrderFlag(flags),
        }),
      );
      break;
    }
    case 'book-remove': {
      const target = positional[1];
      if (!target) fail('book-remove requires a book');
      const id = (await resolveBook(store, target)).id;
      printJson({
        status: 'removed',
        book: id,
        ...(await store.removeBook(id, { moveQuKisToMain: Boolean(flags['move-to-main']), deleteOrphanedImages })),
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
