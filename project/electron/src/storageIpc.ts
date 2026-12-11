/**
 * Shared shape for the IPC surface bridging the renderer's ElectronIpcBackend
 * (project/src/electronIpcBackend.ts) to the main process's real
 * NodeFsBackend. Both main.ts (which implements this over ipcMain) and the
 * renderer's backend (which implements StorageBackend by calling this over
 * window.electronAPI) are typed off the same quki-core StorageBackend
 * interface, so a change to that interface surfaces as a type error on both
 * ends rather than a silent drift.
 *
 * Every StorageBackend method is already async except resolvePath, which
 * QuKiStore's callers (see core/src/media.ts) rely on getting back
 * synchronously. ipcMain.handle/ipcRenderer.invoke are always async, so
 * resolvePath is bridged separately over ipcRenderer.sendSync instead of
 * this async map - see main.ts and preload.ts.
 */
// See main.ts for why this needs an explicit resolution-mode attribute.
import type { StorageBackend } from 'quki-core' with { 'resolution-mode': 'import' };

export type AsyncStorageApi = {
  [K in keyof Omit<StorageBackend, 'resolvePath'>]: StorageBackend[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};

export type ElectronStorageApi = AsyncStorageApi & {
  resolvePath(relPath: string): string;
};

export const STORAGE_CHANNELS: { [K in keyof AsyncStorageApi]: string } = {
  readText: 'quki:readText',
  writeTextAtomic: 'quki:writeTextAtomic',
  readBinary: 'quki:readBinary',
  writeBinaryAtomic: 'quki:writeBinaryAtomic',
  remove: 'quki:remove',
  rename: 'quki:rename',
  exists: 'quki:exists',
  stat: 'quki:stat',
  listDir: 'quki:listDir',
  mkdirp: 'quki:mkdirp',
};

export const RESOLVE_PATH_SYNC_CHANNEL = 'quki:resolvePathSync';

export type ResolvePathSyncResult = { ok: true; value: string } | { ok: false; message: string };

/**
 * The setup/preferences IPC surface (BEHAVIOR_SPEC.md §3): whether a
 * storage location has ever been chosen, and the two ways of choosing one.
 * Channel names are duplicated as string literals in preload.ts rather than
 * importing SETUP_CHANNELS at runtime - see preload.ts's top comment for why
 * (the sandboxed preload context can't require() this package's own
 * compiled sibling files).
 */
export const SETUP_CHANNELS = {
  getState: 'quki:setup:getState',
  chooseFilesystem: 'quki:setup:chooseFilesystem',
  chooseAppStorage: 'quki:setup:chooseAppStorage',
  quit: 'quki:setup:quit',
  getPlainTextMode: 'quki:setup:getPlainTextMode',
  setPlainTextMode: 'quki:setup:setPlainTextMode',
} as const;

/**
 * Quit-time flush handshake (see main.ts's attachQuitFlush and preload.ts):
 * the main process asks the renderer to flush its pending auto-save before
 * a window is actually allowed to close, and waits for the renderer's
 * acknowledgement (or a fallback timeout) before proceeding. Channel names
 * are duplicated as string literals in preload.ts rather than importing
 * this at runtime - see preload.ts's top comment for why.
 */
export const APP_LIFECYCLE_CHANNELS = {
  flushBeforeQuit: 'quki:app:flushBeforeQuit',
  flushComplete: 'quki:app:flushComplete',
} as const;

export interface StorageLocationState {
  chosen: boolean;
  path: string | null;
  /** Whether `path` is the app's own private-storage default (resolveAppStorageDir), not a user-picked folder. Meaningless when `path` is null. */
  isAppStorage: boolean;
  /**
   * Set when this app's own preferences.json already recorded a chosen
   * storagePath but it failed re-validation at this launch (folder moved,
   * deleted, or its drive/network share not currently reachable) - see
   * main.ts's app.whenReady() handler. null in every other case, including
   * genuine first launch. The renderer uses this to tell the two "no
   * backend yet" situations apart: a brand-new user (nothing recorded) vs.
   * a returning user whose folder just isn't reachable *right now*.
   */
  unreachablePath: string | null;
}

/**
 * Settings -> Export (core's exportLibrary(), the STORAGE_CONTRACT.md
 * "Export everything" migration/backup path): the renderer already has the
 * gzipped tar bytes in hand (QuKiStore.exportLibrary() runs against the
 * same backend this whole file bridges), it just needs Electron's native
 * "Save As" dialog to pick a destination and write them there - the same
 * dialog module main.ts already uses for chooseFilesystem above, not a new
 * capability.
 */
export const EXPORT_CHANNELS = {
  saveExport: 'quki:export:save',
} as const;

export interface ElectronExportApi {
  /** Resolves to the chosen absolute path, or null if the save dialog was cancelled. */
  saveExport(bytes: Uint8Array, defaultFileName: string): Promise<string | null>;
}

/**
 * Codex mode's "Import a folder" (BEHAVIOR_SPEC.md section 5 "Notebooks"): the
 * renderer can only read inside the QuKi folder, so the native folder picker
 * and the read of the picked folder's .md files and media/ files happen here,
 * and the files come back to be written into a new notebook by the renderer.
 */
export const NOTEBOOK_CHANNELS = {
  pickFolder: 'quki:notebook:pickFolder',
} as const;

export interface PickedFolderFile {
  /** Relative to the picked folder, with `/`: `a.md` or `media/x.png`. */
  path: string;
  bytes: Uint8Array;
}

export interface PickedFolder {
  name: string;
  files: PickedFolderFile[];
}

export interface ElectronNotebookApi {
  /** Resolves to the picked folder's QuKi files, or null if the dialog was cancelled. */
  pickFolder(): Promise<PickedFolder | null>;
}

/**
 * The local failure log (quki-core's failureLog.ts). The renderer sends its
 * entries here and the main process keeps them in one file in userData;
 * nothing is ever sent off the device. Channel names are duplicated as
 * string literals in preload.ts, like every other channel group above.
 */
export const FAILURE_LOG_CHANNELS = {
  append: 'quki:failureLog:append',
  read: 'quki:failureLog:read',
  clear: 'quki:failureLog:clear',
} as const;

/**
 * The report-a-problem bridge: the window hands the main process a report's
 * JSON text and the main process posts it to the report relay (reportRelay.ts),
 * so the relay's CORS rules never apply. Sent only when the user taps Send.
 * Duplicated as a string literal in preload.ts, like the groups above.
 */
export const REPORT_CHANNELS = {
  send: 'quki:report:send',
} as const;
