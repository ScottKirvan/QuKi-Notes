import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';

import { app, BrowserWindow, dialog, ipcMain, Menu, net, screen, session, shell } from 'electron';
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
// quki-core is ESM-only; under Node16 module resolution a CommonJS file
// importing *types* from an ESM package must say which condition
// ("import") to resolve them under (TS1542) - this has no runtime effect,
// it only tells tsc which of quki-core's package.json export conditions to
// read the .d.ts from.
import type { FailureInput, FailureLogStore, FailureRecorder, StorageBackend } from 'quki-core' with { 'resolution-mode': 'import' };

import { openableExternalUrl } from './externalLink.js';
import { buildContentSecurityPolicy, isPathInside, isTrustedIpcSender } from './security.js';
import {
  folderFromOpenResult,
  folderFromSaveResult,
  isExistingDirectory,
  openDialogDefaultPath,
  saveDialogDefaultPath,
} from './dialogFolder.js';
import { readFolderForImport } from './folderImport.js';
import { postReport, reportRelayUrl } from './reportRelay.js';
import { createFileFailureLogStore, FAILURE_LOG_FILE_NAME } from './failureLogFile.js';
import { resolveMigratedStorageRoot } from './flutterMigration.js';
import { PreferencesStore } from './preferences.js';
import { clearServiceWorkerStorage } from './serviceWorkerStorage.js';
import { spellingMenuTemplate } from './spellingMenu.js';
import { isValidWritableDirectory } from './storageValidation.js';
import {
  APP_LIFECYCLE_CHANNELS,
  NOTEBOOK_CHANNELS,
  EXPORT_CHANNELS,
  FAILURE_LOG_CHANNELS,
  REPORT_CHANNELS,
  RESOLVE_PATH_SYNC_CHANNEL,
  SETUP_CHANNELS,
  STORAGE_CHANNELS,
  type ResolvePathSyncResult,
} from './storageIpc.js';

// Applies a caller-chosen userData directory before anything reads
// app.getPath('userData') - must run at module load, before app.whenReady(),
// or Electron will have already resolved the real default. This is a
// test-only seam (see e2e/electron.e2e.ts): it is how a Playwright run gets
// a genuinely fresh app with no prior preferences.json, without touching
// the developer's real Electron profile.
const userDataOverride = process.env.QUKI_ELECTRON_USERDATA_DIR;
if (userDataOverride) {
  app.setPath('userData', userDataOverride);
}

// Same seam, for app.getPath('documents'): "Use app storage" now resolves
// under Documents (see resolveAppStorageDir below), and Flutter-migration
// detection (flutterMigration.ts) checks that same folder for pre-existing
// QuKis - neither must ever touch a real developer machine's real Documents
// folder during a Playwright run.
const documentsOverride = process.env.QUKI_ELECTRON_DOCUMENTS_DIR;
if (documentsOverride) {
  app.setPath('documents', documentsOverride);
}

// This package builds to CommonJS (see tsconfig.json / the report: Electron's
// ESM main-process loader crashes on `import ... from 'electron'` itself on
// the installed Electron version, independent of anything here - a plain
// CommonJS main process sidesteps that entirely). __dirname is CommonJS's
// own ambient global, unlike an ESM main process which would need the
// import.meta.url workaround.

// The renderer (project/src, the same web app OpfsBackend already serves)
// is unmodified by this wrapper. project/dist is its production build,
// already proven by `npm run build` at the project root.
// In a packaged build, extraResources copies project/dist → resources/webdist.
// In dev, __dirname is project/electron/dist/ so ../../dist is project/dist/.
const RENDERER_DIST_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'webdist')
  : path.join(__dirname, '..', '..', 'dist');

/**
 * Matches the Flutter app's own "app storage" convention exactly:
 * getApplicationDocumentsDirectory()/qukis (lib/main.dart), which on Windows
 * and Linux resolves to the real, user-visible Documents folder - not a
 * hidden app-data directory (confirmed by reading path_provider_windows's
 * and path_provider_linux's actual source, not assumed). A fresh install's
 * "Use app storage" choice must land in the same folder a migrating Flutter
 * app-storage user's QuKis already occupy - see STORAGE_CONTRACT.md's
 * migration section and flutterMigration.ts.
 */
function resolveAppStorageDir(): string {
  return path.join(app.getPath('documents'), 'qukis');
}

// quki-core is ESM-only (project/core/package.json has no CommonJS entry
// point), and a CommonJS module can't `require()` an ESM file - only
// `import()` it dynamically, which Node supports natively even from CJS.
// `backend` stays undefined until a storage root is known - either from a
// previously-chosen preference, the QUKI_ELECTRON_DIR dev/test override
// below, or a choice made on the setup screen - so no file operation can
// run before a location exists (BEHAVIOR_SPEC.md §3).
let backend: StorageBackend | undefined;
let currentRoot: string | null = null;

/**
 * Set only when app.whenReady() found a previously-chosen storagePath in
 * this app's own preferences.json that failed isValidWritableDirectory at
 * this launch - see the app.whenReady() handler below and
 * SETUP_CHANNELS.getState's handler. Cleared the moment any real storage
 * root is actually set, so a subsequent successful choice (or a later
 * launch where the folder is reachable again) stops reporting it.
 */
let unreachableStoragePath: string | null = null;

/**
 * The local failure log (see failureLogFile.ts): this process's own failures
 * and the renderer's, in one file in userData, on this device only. Starts
 * as soon as quki-core has loaded; a failure before that waits for it.
 */
let failureLogStore: FailureLogStore | null = null;
let failureRecorder: FailureRecorder | null = null;
const failureLogReady: Promise<void> = (async () => {
  const core = await import('quki-core');
  failureLogStore = createFileFailureLogStore(path.join(app.getPath('userData'), FAILURE_LOG_FILE_NAME), core);
  failureRecorder = core.createFailureRecorder(() => failureLogStore, {
    version: app.getVersion(),
    platform: process.platform,
    backend: 'electron-fs',
    process: 'main',
  });
})().catch(() => {});

function recordMainFailure(input: FailureInput): void {
  // Written straight away once ready, so a crash right after cannot lose it.
  if (failureRecorder !== null) failureRecorder.record(input);
  else void failureLogReady.then(() => failureRecorder?.record(input));
}

process.on('uncaughtExceptionMonitor', (error) => {
  recordMainFailure({ kind: 'uncaught', op: 'main-process', error });
});
process.on('unhandledRejection', (reason) => {
  recordMainFailure({ kind: 'unhandled-rejection', op: 'main-process', error: reason });
  console.error('QuKi unhandled rejection in the main process:', reason);
});

/** The page the app itself loaded into its main window; only it may use the IPC channels. */
let trustedRendererOrigin: string | null = null;
let mainWindowContents: WebContents | null = null;

function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return isTrustedIpcSender({
    senderUrl: frame ? frame.url : null,
    ownOrigin: trustedRendererOrigin,
    fromMainWindow: mainWindowContents !== null && event.sender === mainWindowContents,
    fromMainFrame: frame !== null && frame === event.sender.mainFrame,
  });
}

function handleIpc(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) {
      console.warn(`QuKi refused an IPC call from an untrusted sender on ${channel}`);
      throw new Error('Untrusted IPC sender');
    }
    return listener(event, ...args);
  });
}

function onIpc(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void): void {
  ipcMain.on(channel, (event, ...args) => {
    if (!isTrustedSender(event)) {
      console.warn(`QuKi refused an IPC message from an untrusted sender on ${channel}`);
      event.returnValue = null;
      return;
    }
    listener(event, ...args);
  });
}

function registerFailureLogIpc(): void {
  onIpc(FAILURE_LOG_CHANNELS.append, (_event, entry: unknown) => {
    void failureLogReady.then(() => {
      try {
        void failureLogStore?.append(entry as never);
      } catch {
        // the log must never break the app
      }
    });
  });
  handleIpc(FAILURE_LOG_CHANNELS.read, async () => {
    await failureLogReady;
    return failureLogStore ? failureLogStore.read() : [];
  });
  handleIpc(FAILURE_LOG_CHANNELS.clear, async () => {
    await failureLogReady;
    await failureLogStore?.clear();
  });
}

/** Posts a problem report to the relay from this process, when the user taps Send (never anywhere else, never automatically). */
function registerReportIpc(): void {
  handleIpc(REPORT_CHANNELS.send, (_event, body: unknown) =>
    postReport(body, (url, init) => net.fetch(url, init), reportRelayUrl(process.env)),
  );
}

async function setBackendRoot(root: string): Promise<void> {
  const { NodeFsBackend } = await import('quki-core/node');
  const { withFailureLogging } = await import('quki-core');
  const next = new NodeFsBackend(root);
  await next.mkdirp('');
  backend = withFailureLogging(next, (op, error) => recordMainFailure({ kind: 'storage', op, error }));
  currentRoot = root;
  unreachableStoragePath = null;
}

function requireBackend(): StorageBackend {
  if (!backend) {
    throw new Error('QuKi storage backend used before a storage location was chosen');
  }
  return backend;
}

function registerStorageIpc(): void {
  handleIpc(STORAGE_CHANNELS.readText, (_event, relPath: string) => requireBackend().readText(relPath));
  handleIpc(STORAGE_CHANNELS.writeTextAtomic, (_event, relPath: string, content: string) =>
    requireBackend().writeTextAtomic(relPath, content),
  );
  handleIpc(STORAGE_CHANNELS.readBinary, (_event, relPath: string) => requireBackend().readBinary(relPath));
  handleIpc(STORAGE_CHANNELS.writeBinaryAtomic, (_event, relPath: string, content: Uint8Array) =>
    requireBackend().writeBinaryAtomic(relPath, content),
  );
  handleIpc(STORAGE_CHANNELS.remove, (_event, relPath: string) => requireBackend().remove(relPath));
  handleIpc(STORAGE_CHANNELS.rename, (_event, fromRelPath: string, toRelPath: string) =>
    requireBackend().rename(fromRelPath, toRelPath),
  );
  handleIpc(STORAGE_CHANNELS.exists, (_event, relPath: string) => requireBackend().exists(relPath));
  handleIpc(STORAGE_CHANNELS.stat, (_event, relPath: string) => requireBackend().stat(relPath));
  handleIpc(STORAGE_CHANNELS.listDir, (_event, relDir: string) => requireBackend().listDir(relDir));
  handleIpc(STORAGE_CHANNELS.mkdirp, (_event, relDir: string) => requireBackend().mkdirp(relDir));

  // See storageIpc.ts: resolvePath is the one StorageBackend method that is
  // synchronous by contract, so it can't go through ipcMain.handle (always
  // async). sendSync blocks the renderer until this returns, which is
  // acceptable here because it is called once per image paste/write, not on
  // a hot path.
  onIpc(RESOLVE_PATH_SYNC_CHANNEL, (event, relPath: string) => {
    try {
      const value = requireBackend().resolvePath(relPath);
      event.returnValue = { ok: true, value } satisfies ResolvePathSyncResult;
    } catch (error) {
      event.returnValue = {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      } satisfies ResolvePathSyncResult;
    }
  });
}

function registerSetupIpc(prefsStore: PreferencesStore): void {
  handleIpc(SETUP_CHANNELS.getState, () => ({
    chosen: backend !== undefined,
    path: currentRoot,
    // Electron has no genuinely private, uninstall-erased storage tier at
    // all: both "Use app storage" (resolveAppStorageDir(), an ordinary
    // Documents/qukis folder) and a user-picked filesystem folder are plain,
    // visible directories that survive uninstalling the app - see
    // resolveAppStorageDir's doc comment above. isAppStorage exists so
    // settingsView.ts can show privacy/uninstall-removal copy only where
    // that's actually true (Android's genuine app-private directory - see
    // androidSetupApi.ts's isUnderPrivateStorage), which on desktop is
    // never the case, regardless of which setup card was used to get here.
    isAppStorage: false,
    unreachablePath: unreachableStoragePath,
  }));

  // [Proposed — unconfirmed] The renderer's recovery screen (see
  // src/main.ts's init()) offers a cancel option there rather than forcing
  // an immediate re-choice, since the previously-chosen folder may come
  // back on its own (a drive gets plugged back in, a network share gets
  // remounted) without the user wanting to pick a different one right now.
  // But the app cannot usefully run with no storage backend at all -
  // every read/write would fail - so declining is wired to quitting
  // cleanly instead of falling through into a broken editor. The user can
  // just relaunch once the location is reachable again.
  handleIpc(SETUP_CHANNELS.quit, () => {
    app.quit();
  });

  handleIpc(SETUP_CHANNELS.chooseAppStorage, async () => {
    const dir = resolveAppStorageDir();
    await setBackendRoot(dir);
    prefsStore.setStorageLocation(dir);
    return dir;
  });

  handleIpc(SETUP_CHANNELS.chooseFilesystem, async () => {
    // Test-only seam (see e2e/electron.e2e.ts): Playwright cannot drive an
    // OS-native directory picker, so a test run sets this env var to stand
    // in for the user's choice instead of opening the real dialog. Empty
    // string stands in for the user cancelling the picker.
    const forcedPath = process.env.QUKI_TEST_FORCE_DIALOG_PATH;
    let selected: string | null;
    if (forcedPath !== undefined) {
      selected = forcedPath === '' ? null : forcedPath;
    } else {
      const win = BrowserWindow.getFocusedWindow();
      const dialogOptions: Electron.OpenDialogOptions = {
        properties: ['openDirectory'],
        defaultPath: openDialogDefaultPath(prefsStore.read().lastDialogFolder, isExistingDirectory),
      };
      const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions);
      selected = folderFromOpenResult(result);
      if (selected !== null) prefsStore.setLastDialogFolder(selected);
    }
    if (selected === null) return null;
    await setBackendRoot(selected);
    prefsStore.setStorageLocation(selected);
    return selected;
  });

  // BEHAVIOR_SPEC.md §4: the mode toggle's plain-text/rendered choice
  // "persists across launches".
  handleIpc(SETUP_CHANNELS.getPlainTextMode, () => prefsStore.read().plainTextMode);
  handleIpc(SETUP_CHANNELS.setPlainTextMode, (_event, plainTextMode: boolean) => {
    prefsStore.setPlainTextMode(plainTextMode);
  });
}

/**
 * Settings -> Export (see storageIpc.ts's EXPORT_CHANNELS doc comment):
 * the renderer already built the gzipped tar via core's exportLibrary() and
 * just needs a native "Save As" destination and a real write.
 */
function registerExportIpc(prefsStore: PreferencesStore): void {
  handleIpc(EXPORT_CHANNELS.saveExport, async (_event, bytes: Uint8Array, defaultFileName: string) => {
    // Test-only seam, matching SETUP_CHANNELS.chooseFilesystem's
    // QUKI_TEST_FORCE_DIALOG_PATH above: Playwright cannot drive an
    // OS-native save dialog. Empty string stands in for cancelling it.
    const forcedPath = process.env.QUKI_TEST_FORCE_EXPORT_SAVE_PATH;
    let destPath: string | null;
    if (forcedPath !== undefined) {
      destPath = forcedPath === '' ? null : forcedPath;
    } else {
      const win = BrowserWindow.getFocusedWindow();
      const dialogOptions = {
        defaultPath: saveDialogDefaultPath(prefsStore.read().lastDialogFolder, defaultFileName, isExistingDirectory),
      };
      const result = win ? await dialog.showSaveDialog(win, dialogOptions) : await dialog.showSaveDialog(dialogOptions);
      destPath = result.canceled || !result.filePath ? null : result.filePath;
      const savedFolder = folderFromSaveResult(result);
      if (savedFolder !== null) prefsStore.setLastDialogFolder(savedFolder);
    }
    if (destPath === null) return null;
    await fs.promises.writeFile(destPath, bytes);
    return destPath;
  });
}

/**
 * Codex mode's "Import a folder" (see storageIpc.ts's NOTEBOOK_CHANNELS doc
 * comment): a native folder picker, then that folder's QuKi files read and
 * handed back to the renderer, which writes them into a new notebook.
 */
function registerNotebookIpc(prefsStore: PreferencesStore): void {
  handleIpc(NOTEBOOK_CHANNELS.pickFolder, async () => {
    // Test-only seam, as QUKI_TEST_FORCE_DIALOG_PATH above. Empty string stands in for cancelling.
    const forcedPath = process.env.QUKI_TEST_FORCE_IMPORT_FOLDER_PATH;
    let selected: string | null;
    if (forcedPath !== undefined) {
      selected = forcedPath === '' ? null : forcedPath;
    } else {
      const win = BrowserWindow.getFocusedWindow();
      const dialogOptions: Electron.OpenDialogOptions = {
        properties: ['openDirectory'],
        defaultPath: openDialogDefaultPath(prefsStore.read().lastDialogFolder, isExistingDirectory),
      };
      const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions);
      selected = folderFromOpenResult(result);
      if (selected !== null) prefsStore.setLastDialogFolder(selected);
    }
    if (selected === null) return null;
    return readFolderForImport(selected);
  });
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

/**
 * The renderer's production build uses root-absolute asset URLs
 * (/assets/...), which a bare `file://` load can't resolve correctly.
 * Serving project/dist over a local loopback HTTP server - the same
 * approach e2e/persistence.e2e.ts already uses to drive the web build with
 * Playwright - sidesteps that without changing how the renderer is built.
 */
function serveRendererDist(): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(RENDERER_DIST_DIR)) {
      reject(new Error(`Renderer build not found at ${RENDERER_DIST_DIR} - run "npm run build" in project/ first`));
      return;
    }
    const csp = buildContentSecurityPolicy(fs.readFileSync(path.join(RENDERER_DIST_DIR, 'index.html'), 'utf8'));
    const server = http.createServer((req, res) => {
      let reqPath: string;
      try {
        reqPath = decodeURIComponent((req.url ?? '/').split('?')[0]!);
      } catch {
        res.writeHead(400).end();
        return;
      }
      const filePath = path.join(RENDERER_DIST_DIR, reqPath === '/' ? 'index.html' : reqPath);
      if (!isPathInside(RENDERER_DIST_DIR, filePath)) {
        res.writeHead(403).end();
        return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404).end();
          return;
        }
        const ext = path.extname(filePath);
        res.writeHead(200, {
          'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
          'content-security-policy': csp,
          'x-content-type-options': 'nosniff',
        });
        res.end(data);
      });
    });
    server.on('error', (error) => {
      console.error('QuKi renderer server error:', error);
      recordMainFailure({ kind: 'error', op: 'renderer-server', error });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('failed to bind renderer static server'));
        return;
      }
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

let rendererServer: http.Server | null = null;

const DEFAULT_WINDOW_WIDTH = 1100;
const DEFAULT_WINDOW_HEIGHT = 800;

// BEHAVIOR_SPEC.md §10: "saved on move, resize and close - on the
// completed-gesture events, not continuously, so a drag doesn't hammer the
// preference store." 500ms of silence after the last continuous move/resize
// event is the fallback signal for "gesture completed" (see
// attachWindowBoundsPersistence below for why a fallback is needed at all).
const WINDOW_BOUNDS_SAVE_DEBOUNCE_MS = 500;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * [Proposed — unconfirmed] Not spec'd: BEHAVIOR_SPEC.md §10 says to restore
 * saved bounds but doesn't say what to do when the saved rectangle no longer
 * overlaps any connected display (e.g. bounds saved from a docked
 * multi-monitor setup, later launched with only the laptop's own screen
 * connected) - Electron does not clamp this itself, and restoring bounds
 * with no on-screen overlap at all would place the window somewhere the
 * user cannot see or reach it. Treating that case the same as "bounds
 * missing" (falls through to the OS-placed default) seems the safer
 * default; flagged as a proposal since Scott hasn't confirmed it.
 */
function isOnAnyDisplay(bounds: Rect): boolean {
  return screen.getAllDisplays().some((display) => rectsIntersect(bounds, display.workArea));
}

function resolveInitialWindowBounds(prefsStore: PreferencesStore): Partial<Rect> {
  const prefs = prefsStore.read();
  const { windowX, windowY, windowWidth, windowHeight } = prefs;
  if (windowX === null || windowY === null || windowWidth === null || windowHeight === null) {
    return {};
  }
  const bounds: Rect = { x: windowX, y: windowY, width: windowWidth, height: windowHeight };
  return isOnAnyDisplay(bounds) ? bounds : {};
}

/**
 * Saves window bounds on move/resize/close per BEHAVIOR_SPEC.md §10, without
 * writing to the preference store on every frame of a drag.
 *
 * Electron does provide a true "gesture completed" signal - 'moved' and
 * 'resized' fire once, after the user finishes dragging/resizing - but this
 * project's installed Electron (33.4.11, see electron.d.ts) documents both
 * as `@platform darwin,win32` only. Neither is available on Linux, which
 * BEHAVIOR_SPEC.md §10 explicitly covers alongside Windows. So both
 * mechanisms are wired here: 'moved'/'resized' save immediately on win32
 * (pre-empting the debounce, no extra delay), and the debounced
 * 'move'/'resize' handlers are what actually cover Linux, where 'moved'/
 * 'resized' never fire at all.
 */
function attachWindowBoundsPersistence(win: BrowserWindow, prefsStore: PreferencesStore): void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const saveNow = (): void => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (win.isDestroyed() || win.isMinimized()) return;
    prefsStore.setWindowBounds(win.getBounds());
  };

  const scheduleSave = (): void => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(saveNow, WINDOW_BOUNDS_SAVE_DEBOUNCE_MS);
  };

  win.on('move', scheduleSave);
  win.on('resize', scheduleSave);
  win.on('moved', saveNow);
  win.on('resized', saveNow);
  win.on('close', saveNow);
}

/**
 * BEHAVIOR_SPEC.md §4: links in a QuKi's content and the Help screen's
 * Documentation/Discord/GitHub rows open in the platform's default browser,
 * not inside the app. Both render as target="_blank" anchors (see
 * reveal/widgets.ts and screens/aboutDialog.ts), which without this handler
 * Electron fulfils by opening an ordinary in-app child BrowserWindow.
 *
 * Denying window.open outright (rather than letting a child window open and
 * then closing it) also follows Electron's own security guidance
 * (docs/latest/tutorial/security, recommendations 11 and 14): "if you don't
 * need popups, you are better off not allowing the creation of new
 * BrowserWindows by default" and "deny any unexpected window creation".
 * Electron's docs confirm a child window opened via window.open always
 * inherits the parent's nodeIntegration/contextIsolation/javascript-enabled
 * settings (so a bare child window here could not gain Node access even
 * without this fix), but do not say one way or the other whether the
 * parent's `preload` path itself would carry over to a default child
 * window - denying window creation entirely closes that question off
 * regardless of the exact inheritance mechanics.
 *
 * will-navigate covers the other way a link (or any other in-page action)
 * could leave the app's own content: a top-level navigation of the existing
 * window itself, rather than a new one. The app's own SPA routing never
 * does this (no full navigation away from the served index.html), so any
 * will-navigate to a different origin is necessarily an attempt to leave
 * the app and is redirected to the OS browser instead.
 */
function attachExternalLinkHandling(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfSafe(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    let targetOrigin: string;
    try {
      targetOrigin = new URL(url).origin;
    } catch {
      event.preventDefault();
      return;
    }
    const currentOrigin = new URL(win.webContents.getURL()).origin;
    if (targetOrigin !== currentOrigin) {
      event.preventDefault();
      openExternalIfSafe(url);
    }
  });
}

function openExternalIfSafe(url: string): void {
  const safe = openableExternalUrl(url);
  if (safe === null) {
    console.warn('QuKi refused to open a link with an unsupported scheme');
    return;
  }
  void shell.openExternal(safe);
}

function attachSpellingMenu(win: BrowserWindow): void {
  win.webContents.on('context-menu', (_event, params) => {
    const template = spellingMenuTemplate(params, {
      replaceMisspelling: (word) => win.webContents.replaceMisspelling(word),
      addToDictionary: (word) => win.webContents.session.addWordToSpellCheckerDictionary(word),
    });
    if (template.length > 0) Menu.buildFromTemplate(template).popup({ window: win });
  });
}

// How long the main process waits for the renderer's onFlushBeforeQuit
// acknowledgement (see attachQuitFlush) before giving up and closing anyway
// - a hung or crashed renderer must never make the window unclosable.
const QUIT_FLUSH_TIMEOUT_MS = 5000;

/**
 * The only close-time save signal before this was project/src/main.ts's
 * visibilitychange/pagehide handler firing `void autoSave.flush()` - fire
 * and forget, with nothing holding the window open until it actually
 * finishes. On Electron that flush is an async IPC round trip to the main
 * process's NodeFsBackend, so a window closing (and the process exiting
 * once window-all-closed's app.quit() runs) could easily race ahead of a
 * save still in flight, losing the last ~2s of typing.
 *
 * Preventing the close, asking the renderer to flush over IPC, and waiting
 * for its acknowledgement (or the timeout above) before calling win.close()
 * again is the standard main-process quit-handshake pattern. The second
 * win.close() re-enters this same 'close' handler, which closeApproved
 * short-circuits so the window actually closes that time.
 */
function attachQuitFlush(win: BrowserWindow): void {
  let closeApproved = false;

  win.on('close', (event) => {
    if (closeApproved) return;
    event.preventDefault();

    const finish = (): void => {
      if (closeApproved) return;
      closeApproved = true;
      clearTimeout(timeoutId);
      ipcMain.removeListener(APP_LIFECYCLE_CHANNELS.flushComplete, onFlushComplete);
      win.close();
    };
    const onFlushComplete = (event: IpcMainEvent): void => {
      if (isTrustedSender(event)) finish();
    };

    const timeoutId = setTimeout(finish, QUIT_FLUSH_TIMEOUT_MS);
    ipcMain.on(APP_LIFECYCLE_CHANNELS.flushComplete, onFlushComplete);

    if (win.webContents.isDestroyed()) {
      finish();
      return;
    }
    win.webContents.send(APP_LIFECYCLE_CHANNELS.flushBeforeQuit);
  });
}

async function createWindow(prefsStore: PreferencesStore): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    ...resolveInitialWindowBounds(prefsStore),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  attachWindowBoundsPersistence(win, prefsStore);
  attachExternalLinkHandling(win);
  attachSpellingMenu(win);
  attachQuitFlush(win);

  // Vite dev-server workflow (see project/scripts/electron-dev.mjs): when
  // set, load the live dev server instead of the static production build.
  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  mainWindowContents = win.webContents;
  if (devServerUrl) {
    trustedRendererOrigin = new URL(devServerUrl).origin;
    await win.loadURL(devServerUrl);
  } else {
    const { server, url } = await serveRendererDist();
    rendererServer = server;
    trustedRendererOrigin = new URL(url).origin;
    await win.loadURL(url);
  }

  return win;
}

app.whenReady().then(async () => {
  // Electron's default menu (Edit/View/Window with Reload, Force Reload,
  // Toggle Developer Tools, ...) is a development convenience, not part of
  // this app's UI - QuKi Notes has no menu-driven functionality of its own,
  // and shipping Reload/DevTools in a production build both looks
  // unfinished and gives a way to poke at the app that isn't meant to be
  // there. Gated on app.isPackaged (not e.g. NODE_ENV) so a dev run - via
  // `electron dist/main.js` or the Vite dev-server workflow - keeps the
  // default menu's Reload/DevTools for actual development use; only a
  // packaged build suppresses it. Electron/Windows/Linux are this project's
  // desktop targets (see CLAUDE.md); macOS is not, so there is no
  // Cmd+Q/Edit-menu role to preserve here - a bare null menu is the "truly
  // needs none" case.
  if (app.isPackaged) {
    Menu.setApplicationMenu(null);
  }

  const prefsStore = new PreferencesStore(app.getPath('userData'));

  // QUKI_ELECTRON_DIR is a dev/test override predating the setup screen
  // (chunk 1's Playwright proof still points this at a throwaway temp dir -
  // see e2e/electron.e2e.ts). When set, it bypasses preferences.json
  // entirely, both read and write: it must behave exactly as it did before
  // this chunk (straight to the editor, no setup screen), and a real
  // preferences file must never end up pointing at a temp directory an e2e
  // run is about to delete.
  const forcedRoot = process.env.QUKI_ELECTRON_DIR;
  if (forcedRoot) {
    await setBackendRoot(forcedRoot);
  } else {
    const prefs = prefsStore.read();
    if (prefs.storageChosen && prefs.storagePath) {
      // Re-validate on every normal launch, not just once at the moment the
      // choice was made - the folder a user already chose can stop being
      // reachable at any later launch (drive unplugged, folder moved or
      // deleted, network share not yet mounted). Without this,
      // setBackendRoot -> NodeFsBackend.mkdirp('') would silently create a
      // fresh empty directory at the stale path and open it as though it
      // were the user's whole library - every single launch,
      // indistinguishable from "you have no QuKis".
      if (isValidWritableDirectory(prefs.storagePath)) {
        await setBackendRoot(prefs.storagePath);
      } else {
        // Leave backend unset and remember why: the renderer's setup gate
        // (src/main.ts's init()) uses quki:setup:getState's unreachablePath
        // to show a distinct recovery screen instead of either (a) silently
        // adopting an empty folder or (b) the plain first-launch setup
        // copy, which would wrongly read to an established user as "your
        // whole library is gone". The stored preference itself is left
        // untouched - the folder is very likely still there, just not
        // reachable from this launch.
        unreachableStoragePath = prefs.storagePath;
      }
    } else {
      // No choice recorded in this app's own preferences yet - before
      // falling through to the setup screen, check whether this is really
      // an existing Flutter-app user upgrading in place (BEHAVIOR_SPEC.md
      // §1, STORAGE_CONTRACT.md's migration section): adopt their folder
      // silently rather than making them choose again.
      const migratedRoot = resolveMigratedStorageRoot({
        platform: process.platform,
        env: process.env,
        appStorageDir: resolveAppStorageDir(),
      });
      if (migratedRoot) {
        await setBackendRoot(migratedRoot);
        prefsStore.setStorageLocation(migratedRoot);
      }
      // Otherwise backend stays unset - genuine first launch. The renderer
      // asks quki:setup:getState, finds nothing chosen, and shows the setup
      // screen; choosing a card calls chooseAppStorage/chooseFilesystem
      // below, which is what actually sets the backend root.
    }
  }

  registerFailureLogIpc();

  registerReportIpc();
  registerStorageIpc();
  registerSetupIpc(prefsStore);
  registerExportIpc(prefsStore);
  registerNotebookIpc(prefsStore);
  // Every launch, before the first page load, so a stale service worker
  // never serves it; with nothing registered this is a cheap no-op.
  try {
    await clearServiceWorkerStorage(session.defaultSession);
  } catch (error: unknown) {
    console.warn('QuKi could not clear stale service workers:', error);
  }
  await createWindow(prefsStore);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow(prefsStore);
  });
});

app.on('render-process-gone', (_event, _webContents, details) => {
  recordMainFailure({ kind: 'crash', op: 'render-process-gone', error: new Error(details.reason) });
});
app.on('child-process-gone', (_event, details) => {
  recordMainFailure({ kind: 'crash', op: 'child-process-gone', error: new Error(`${details.type} ${details.reason}`) });
});

app.on('window-all-closed', () => {
  rendererServer?.close();
  if (process.platform !== 'darwin') app.quit();
});
