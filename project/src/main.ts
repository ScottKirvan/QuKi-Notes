import {
  EditorView,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  keymap,
  type KeyBinding,
} from "@codemirror/view";
import { Compartment, EditorState, type StateEffect } from "@codemirror/state";
import { defaultKeymap, historyKeymap } from "@codemirror/commands";
import { indentOnInput, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { markdownEditing } from "./markdownEditing";
import { spellcheck } from "./spellcheck";
import { codeHighlighting } from "./codeHighlighting";
import { tags } from "@lezer/highlight";
import { createElement, Lock, FileStack, CodeXml, Ellipsis, Plus, CircleHelp, Send, SlidersHorizontal, Settings, Trash2, SquareArrowLeftEnter, Search } from "lucide";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Keyboard } from "@capacitor/keyboard";
import { NotFoundError, QuKiStore, withFailureLogging, type MarksPatch, type QuKiMarks, type StorageBackend } from "quki-core";
import { OpfsBackend } from "quki-core/opfs";
import { ElectronIpcBackend } from "./electronIpcBackend";
import { cleanupStaleServiceWorker } from "./staleServiceWorkerCleanup";
import { serviceWorkerAction } from "./serviceWorkerPolicy";
import { CapacitorFsBackend, CapacitorStorage } from "./capacitorBackend";
import { createStorageAccessGate } from "./androidStorageAccess";
import { resolveMigratedStorageRoot, type AndroidFlutterMigrationDeps } from "./androidFlutterMigration";
import { createAndroidSetupApi } from "./androidSetupApi";
import { AndroidSettingsStore } from "./androidSettingsStore";
import { AppSettingsStore } from "./appSettings";
import { NotebookRouter, notebookOfRef, linkPrefix } from "./notebookRouter";
import { importFolderAsNotebook, readFolderThrough, type FolderFiles } from "./folderImport";
import "./electronNotebookApi";
import { createNotebookDialogs } from "./screens/notebookDialogs";
import { createNotebookTabs } from "./screens/notebookTabs";
import { createNotebookChange, createNotebookSection, createCopyToNotebookTrayAction, createMoveToNotebookTrayAction } from "./screens/notebookActions";
import { editorFontSizeTheme, type FontSize } from "./fontSize";
import { attachTextZoom } from "./pinchZoom";
import { applyZoomKey, stepLabel, zoomKeyOf } from "./textZoom";
import type { ElectronSetupApi } from "./electronSetupApi";
import { applyDedent, applyIndent } from "./toolbar/indentDedent";
import { runToolbarCommand } from "./toolbarAdapter";
import { replaceDocumentAndForgetHistory, resettableHistory } from "./editorHistory";
import { previewText } from "./preview";
import { firstContentLine } from "./statusStripModel";
import { bodyWithoutUnusedPadding, forgetTapPadding, tapBelowTextStartsALine } from "./tapBelowText";
import { keepCaretClearOfToolbar } from "./caretClearance";
import { mapOffsetAcrossEdit } from "./flipMemory";
import { createFormattingToolbar, type FormattingToolbarHandle } from "./screens/formattingToolbar";
import { createStatusStrip, type StatusStrip } from "./screens/statusStrip";
import { tagTap } from "./tagTap";
import { numbersAreTags, setNumbersAreTags } from "./reveal/tags";
import { revealPlugin, blockRevealField } from "./reveal/decorations";
import { hangingIndent } from "./reveal/hangingIndent";
import { plainTextMode, setPlainTextMode } from "./reveal/plainTextMode";
import { readPlainTextModePreference, writePlainTextModePreference } from "./webPlainTextModePreference";
import { editModeField, setEditMode } from "./reveal/editModeField";
import {
  createEditModeTracker,
  modeToggleIcon,
  modeToggleLabel,
  shouldFocusOnOpen,
  toolbarScrollCorrectionTiming,
  usesKeyboardSignal,
  type EditModeTracker,
} from "./editMode";
import { keepVisibleTextInPlace } from "./scrollAnchor";
import { imageResolver } from "./reveal/imageResolver";
import { createHtmlPastePlugin } from "./pasteHtml";
import { createImageInsertion, createImagePasteHandler, IMAGE_MIME_TO_EXTENSION } from "./pasteImage";
import { insertTextSpec } from "./insertText";
import { findLinkAt, linkEditSpec, linkInsertSpec, linkRemoveSpec } from "./linkEditing";
import { createLinkDialog } from "./screens/linkDialog";
import { registerInsertActions } from "./screens/insertActions";
import { createFindBar, type FindBar } from "./screens/findBar";
import { findField } from "./findHighlight";
import { CaretMemory, clampCaret } from "./caretMemory";
import { AutoSaveController, blankInitialQuKi, type InitialQuKi, type SaveOutcome } from "./persistence";
import { createWelcome, type Welcome } from "./welcome/welcomeView";
import { sendQuKi, selectShareTransport, createClipboardTransport } from "./send";
import { shareTextViaAndroid } from "./androidShare";
import { createWebShareTransport } from "./webShare";
import { buildExportFileName } from "./exportFileName";
import { isQuKisButtonEnabled } from "./quKisButton";
import { onSharedTextReceived } from "./shareIn";
import { createWindowSignals } from "./windowFocus";
import { Navigator, type ViewName } from "./navigation";
import { BackHistory } from "./backHistory";
import { AwayTracker } from "./awayTimeout";
import { createBackDismissStack } from "./backDismissStack";
import { createActionRegistry } from "./screens/actionRegistry";
import { createListView } from "./screens/listView";
import { createDetailsSection, createPropertiesDialog, type PropertiesSection } from "./screens/propertiesDialog";
import { createQuKiMenu, MENU_ORDER, type QuKiMenuEntry } from "./screens/quKiMenu";
import { createLockSection, createLockTrayAction } from "./screens/lockActions";
import { createSelfDestructSection } from "./screens/selfDestructActions";
import { expiresAtMs } from "./selfDestruct";
import { createOpenExpiryRetry, sweepWaitMs } from "./expiryRetry";
import { createPinSection, createPinTrayAction } from "./screens/pinActions";
import { TRAY_ORDER, type TrayAction } from "./screens/trayActions";
import { isLocked, lockExtension, lockStateOf, setLockState } from "./lockState";
import { flipSet, flipTarget, isDogEared, toggleDogEarPatch, unfoldPatch, type FlipDirection } from "./dogEar";
import { createDogEarCorner } from "./dogEarCorner";
import { attachFlipGesture } from "./flipGesture";
import { createSlideController } from "./flipSlide";
import { createDogEarSection, createDogEarTrayAction } from "./screens/dogEarActions";
import { createSettingsView } from "./screens/settingsView";
import { createSetupView } from "./screens/setupView";
import { createAndroidPermissionView } from "./screens/androidPermissionView";
import { createTrashView } from "./screens/trashView";
import { createToast, type ToastAction } from "./screens/toast";
import { createSaveStatusBanner } from "./screens/saveStatusBanner";
import { createConfirmDialog } from "./screens/confirmDialog";
import { createAboutDialog } from "./screens/aboutDialog";
import { createReportForm, openReportForm } from "./screens/reportDialog";
import { platformRelaySender } from "./reportSender";
import {
  electronFailureLogStore,
  initFailureLog,
  installGlobalFailureHandlers,
  getFailureLogView,
  localStorageFailureLog,
  recordFailure,
  recordStorageFailure,
} from "./failureLog";

// The local failure log (see failureLog.ts): started before anything else so
// an early failure is recorded too. Nothing is written until something fails.
try {
  initFailureLog({
    version: __APP_VERSION__,
    platform: window.electronPlatform ?? Capacitor.getPlatform(),
    backend: window.electronAPI ? "electron-ipc" : Capacitor.isNativePlatform() ? "capacitor-fs" : "opfs",
    store: window.electronFailureLogAPI ? electronFailureLogStore(window.electronFailureLogAPI) : localStorageFailureLog(window.localStorage),
  });
} catch {
  // storage disabled: the app runs without a log
}
installGlobalFailureHandlers(window);

// Service worker is only registered in browser/PWA context, not in the
// Capacitor or Electron apps, which serve their own bundled files; a
// pre-caching SW would survive app updates and serve stale content.
const serviceWorker = serviceWorkerAction({
  isCapacitorNative: Capacitor.isNativePlatform(),
  isElectron: window.electronPlatform !== undefined,
});
if (serviceWorker === "register") {
  import("virtual:pwa-register").then(({ registerSW }) => {
    registerSW({ immediate: true });
  });
} else if (serviceWorker === "unregisterStale" && "serviceWorker" in navigator && "caches" in window) {
  // A build from before the branch above existed may already have
  // registered a service worker on this exact device - not registering a
  // new one on native doesn't unregister an old one, and once registered a
  // service worker keeps controlling the page and serving whatever it
  // precached indefinitely, regardless of what a later APK update actually
  // contains. Runs unconditionally on every native launch; a no-op when
  // nothing is registered, so there is no "already cleaned up" state to
  // track. See staleServiceWorkerCleanup.ts.
  void cleanupStaleServiceWorker({
    getRegistrations: () => navigator.serviceWorker.getRegistrations(),
    cacheKeys: () => caches.keys(),
    deleteCache: (key) => caches.delete(key),
  }).catch((error: unknown) => {
    console.warn("QuKi native service worker cleanup failed unexpectedly:", error);
  });
}

// basicSetup's defaultHighlightStyle (from @codemirror/language) hardcodes
// colors tuned for a light background — most notably tags.meta at #404740,
// which is what markdown delimiter marks (the `**`, `#`, backtick, etc.
// tokens raw source reveals) are tagged with. Registered as a non-fallback
// highlighter, this mirrors defaultHighlightStyle's rules except that it ties
// the colors that were only readable on light backgrounds to the page's own
// CSS custom properties — the same fix pattern as the cursor/selection
// colors below — and does not underline headings. Its code-only rules are
// gone: code in fenced blocks is coloured by codeHighlighting.ts. A
// non-fallback syntaxHighlighting() extension fully
// supersedes basicSetup's fallback one (see @codemirror/language's
// getHighlighters), so this replaces it deterministically regardless of
// extension order.
const qukiSyntaxHighlighting = HighlightStyle.define([
  { tag: tags.meta, color: "var(--text-muted)" },
  { tag: tags.link, textDecoration: "underline" },
  { tag: tags.heading, fontWeight: "bold" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  {
    tag: [tags.atom, tags.bool, tags.url, tags.contentSeparator, tags.labelName],
    color: "var(--text-accent)",
  },
  { tag: [tags.string, tags.deleted], color: "var(--text-normal)" },
  {
    tag: [tags.regexp, tags.escape, tags.special(tags.string)],
    color: "var(--text-muted)",
  },
  { tag: tags.comment, color: "var(--text-muted)" },
]);

type IconNode = Parameters<typeof createElement>[0];

function setButtonIcon(button: HTMLButtonElement, iconNode: IconNode, label: string): void {
  button.replaceChildren(createElement(iconNode, { width: 24, height: 24, "aria-hidden": "true", focusable: "false" }));
  button.title = label;
  button.setAttribute("aria-label", label);
}

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * The Markdown Mark logo, replicated from lib/features/editor/editor_screen.dart's
 * _MarkdownMarkPainter (viewBox 208x128: a rounded-rect outline containing an
 * "M" and a down arrow) - not a Lucide icon, so it doesn't go through
 * setButtonIcon's createElement path. This is the mode toggle's rendered-mode
 * icon (BEHAVIOR_SPEC.md §4).
 */
function createMarkdownMarkIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 208 128");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "15");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const outline = document.createElementNS(SVG_NS, "rect");
  outline.setAttribute("x", "5");
  outline.setAttribute("y", "5");
  outline.setAttribute("width", "198");
  outline.setAttribute("height", "118");
  outline.setAttribute("rx", "10");
  outline.setAttribute("fill", "none");
  outline.setAttribute("stroke", "currentColor");
  outline.setAttribute("stroke-width", "10");
  outline.setAttribute("stroke-linejoin", "round");

  const letterM = document.createElementNS(SVG_NS, "path");
  letterM.setAttribute(
    "d",
    "M30,98 L30,30 L50,30 L70,55 L90,30 L110,30 L110,98 L90,98 L90,59 L70,84 L50,59 L50,98 Z",
  );
  letterM.setAttribute("fill", "currentColor");

  const arrow = document.createElementNS(SVG_NS, "path");
  arrow.setAttribute("d", "M155,98 L125,65 L145,65 L145,30 L165,30 L165,65 L185,65 Z");
  arrow.setAttribute("fill", "currentColor");

  svg.append(outline, letterM, arrow);
  return svg;
}

/**
 * BEHAVIOR_SPEC.md §3's Android paragraph: "if all-files access is already
 * granted, resolve a fixed path under the external documents directory,
 * create it, and continue. If not, send the user to the system permission
 * screen and resume the flow when the app comes back to the foreground —
 * the permission grant returns no result, so app lifecycle is the only
 * signal." createStorageAccessGate (androidStorageAccess.ts) is the pure
 * decision flow; this wires it to the real plugins and to a full-screen
 * explanatory view (screens/androidPermissionView.ts) rendered into the
 * shared overlay host, the same layer setupView.ts's Electron equivalent
 * uses. `gate`/`view` are declared before assignment so each can close
 * over the other — requestAccess needs the gate, and the gate's state
 * changes need to reach the view.
 *
 * Resolves `true` once access is granted, or `false` if the user backs out
 * via the permission view's own back button instead
 * (androidPermissionView.ts's onUseAppStorageInstead -> gate.cancel()) —
 * requestFilesystemAccess below turns that into chooseFilesystem()
 * resolving null, exactly like a dismissed native folder picker.
 */
async function ensureAndroidStorageAccess(overlayHost: HTMLElement): Promise<boolean> {
  let gate: ReturnType<typeof createStorageAccessGate>;
  const view = createAndroidPermissionView(
    overlayHost,
    () => void gate.requestAccess(),
    () => gate.cancel(),
    backDismiss,
  );
  gate = createStorageAccessGate(
    {
      isExternalStorageManager: async () => (await CapacitorStorage.isExternalStorageManager()).granted,
      requestAllFilesAccess: async () => (await CapacitorStorage.requestAllFilesAccess()).outcome,
      onAppStateChange: (callback) => {
        const handle = CapacitorApp.addListener("appStateChange", (state) => callback(state.isActive));
        return { remove: () => void handle.then((h) => h.remove()) };
      },
    },
    (state) => view.render(state),
  );
  try {
    return await gate.ready();
  } finally {
    gate.destroy();
  }
}

/**
 * Wires StoragePlugin.kt's real Context/File-backed migration primitives
 * to androidFlutterMigration.ts's platform-free deps interface — the same
 * pattern ensureAndroidStorageAccess below uses for createStorageAccessGate.
 */
const androidFlutterMigrationDeps: AndroidFlutterMigrationDeps = {
  getFlutterMigrationInfo: () => CapacitorStorage.getFlutterMigrationInfo(),
  isValidWritableDirectory: async (path) => (await CapacitorStorage.isValidWritableDirectory({ path })).valid,
  listDir: async (path) => (await CapacitorStorage.listDir({ path })).entries,
};

/**
 * Constructs androidSetupApi.ts's platform-free ElectronSetupApi
 * implementation, wiring its deps to the real Capacitor plugin calls and to
 * ensureAndroidStorageAccess above. Runs once, before the setup screen (if
 * any) is even shown — the async factory itself runs
 * androidSetupDecision.ts's precedence (settings file -> Flutter migration
 * -> first-launch), mirroring Electron's app.whenReady() resolving the
 * storage root before the renderer calls quki:setup:getState.
 */
async function createAndroidSetupApiForMain(overlayHost: HTMLElement, onLocationResolved: (path: string) => Promise<void>): Promise<ElectronSetupApi> {
  const { path: privateStoragePath } = await CapacitorStorage.getPrivateStoragePath();
  const settingsStore = new AndroidSettingsStore(
    {
      exists: async (path) => (await CapacitorStorage.exists({ path })).exists,
      readText: async (path) => (await CapacitorStorage.readText({ path })).content,
      writeTextAtomic: async (path, content) => CapacitorStorage.writeTextAtomic({ path, content }),
    },
    `${privateStoragePath}/quki_settings.json`,
  );

  return createAndroidSetupApi({
    privateStoragePath,
    settingsStore,
    // Only reached from api.chooseFilesystem() — i.e. only when the user
    // explicitly picks "Filesystem storage", not unconditionally at boot.
    requestFilesystemAccess: async () => {
      const granted = await ensureAndroidStorageAccess(overlayHost);
      if (!granted) return null;
      return (await CapacitorStorage.getExternalDocumentsPath()).path;
    },
    isValidWritableDirectory: async (path) => (await CapacitorStorage.isValidWritableDirectory({ path })).valid,
    resolveMigratedStorageRoot: () => resolveMigratedStorageRoot(androidFlutterMigrationDeps),
    onLocationResolved,
    exitApp: () => CapacitorApp.exitApp(),
  });
}

/**
 * `<external Documents>/QuKi_Notes` on the non-Android native-Capacitor
 * fallback path (no such platform is a current build target, but this
 * mirrors what was here before rather than deleting an existing branch).
 * On Android, `androidSetupApi` has already resolved the real root (setup
 * screen, settings file, or migration adoption — see main() below); this
 * just reads that outcome rather than re-deciding anything.
 */
async function createCapacitorBackend(
  onMkdirpError: (message: string) => void,
  androidSetupApi: ElectronSetupApi | undefined,
  onAndroidBackendCreated: (backend: CapacitorFsBackend) => void,
): Promise<StorageBackend> {
  const isAndroidPlatform = Capacitor.getPlatform() === "android";
  let path: string;
  if (isAndroidPlatform) {
    if (!androidSetupApi) {
      throw new Error("QuKi Android storage setup did not run before backend construction");
    }
    const state = await androidSetupApi.getState();
    if (state.path === null) {
      throw new Error("QuKi Android storage location was not resolved before backend construction");
    }
    path = state.path;
  } else {
    path = (await CapacitorStorage.getExternalDocumentsPath()).path;
  }
  const backend = new CapacitorFsBackend(CapacitorStorage, path);
  if (isAndroidPlatform) onAndroidBackendCreated(backend);
  try {
    await backend.mkdirp("");
  } catch (error) {
    console.error("QuKi Capacitor storage root could not be created:", error);
    recordFailure("capacitor-storage-root", error);
    onMkdirpError("Could not create the QuKi Notes folder — an unexpected error occurred. Your QuKis will not load or save until it is.");
  }
  return backend;
}

// #save-status's own show/hide - mirrors screens/toast.ts's ToastAction
// shape, but unlike the toast there is no auto-dismiss timer here: this
// banner stays until showSaveStatus() replaces it or hideSaveStatus()
// explicitly clears it. Built at module scope (independent of init()) so it
// stays usable even if init() itself throws or rejects - see the startup
// failure handling around `void init()` at the bottom of this file. The
// mechanism itself lives in saveStatusBanner.ts, where it's unit tested.
const saveStatusBanner = createSaveStatusBanner(document.querySelector<HTMLDivElement>("#save-status"));

function showSaveStatus(message: string, action?: ToastAction): void {
  saveStatusBanner.show(message, action);
}

/**
 * Clears the persistent conflict/error banner. Previously nothing ever
 * called this - once any save-status message showed, it stayed forever,
 * even after a later save succeeded normally. Wired into the auto-save
 * controller's onSaved handler below so a stale "could not save" message
 * doesn't linger once saving is working again.
 */
function hideSaveStatus(): void {
  saveStatusBanner.hide();
}

/**
 * STORAGE_CONTRACT.md: "navigator.storage.persist() can exempt an origin
 * [from iOS OPFS eviction] and the heuristic that most reliably grants it is
 * being installed to the home screen." This call is what actually asks for
 * that exemption; installability alone doesn't. Some engines lack the API
 * entirely and some reject the call outright — both are normal, not errors,
 * so this never throws past its own boundary. There's no settings screen to
 * surface the grant/deny outcome yet, so it's logged for now.
 */
async function requestPersistentStorage(): Promise<void> {
  if (!navigator.storage?.persist) {
    console.info("QuKi persistent storage: navigator.storage.persist() is not available in this environment.");
    return;
  }
  try {
    const granted = await navigator.storage.persist();
    console.info(`QuKi persistent storage: ${granted ? "granted" : "not granted"}.`);
  } catch (error) {
    console.warn("QuKi persistent storage: navigator.storage.persist() failed unexpectedly:", error);
  }
}

/**
 * BEHAVIOR_SPEC.md §2a: Android's system Back. Module scope because it is
 * listened for from the very start of init(), before the storage setup
 * screens: an open dialog or screen with a cancel always takes Back first
 * (backDismiss); otherwise, until init() hands over `goBackInApp`, there is
 * nowhere in the app to go back to and Back leaves it.
 */
const backDismiss = createBackDismissStack();
let goBackInApp: (() => Promise<void>) | null = null;
let backInProgress = false;

function exitApp(): void {
  void CapacitorApp.exitApp().catch((error: unknown) => {
    console.warn("QuKi exit on Back failed:", error);
  });
}

async function handleSystemBack(): Promise<void> {
  if (backDismiss.dismissTop()) return;
  if (!goBackInApp) {
    exitApp();
    return;
  }
  if (backInProgress) return;
  backInProgress = true;
  try {
    await goBackInApp();
  } finally {
    backInProgress = false;
  }
}

async function init(): Promise<void> {
  void requestPersistentStorage();

  if (Capacitor.getPlatform() === "android") {
    void CapacitorApp.addListener("backButton", () => {
      void handleSystemBack().catch((error: unknown) => {
        console.error("QuKi Back failed unexpectedly:", error);
        recordFailure("back", error);
      });
    });
  }

  const host = document.querySelector<HTMLDivElement>("#editor-host");
  if (!host) {
    throw new Error("missing #editor-host");
  }

  // Built and wired before anything storage-related, since the setup
  // screen (Electron only, see below) needs somewhere to render before a
  // backend or store can even be constructed.
  const overlayHost = document.querySelector<HTMLElement>("#overlay-host")!;
  const showToast = createToast(overlayHost);
  const confirm = createConfirmDialog(overlayHost, backDismiss);
  const aboutDialog = createAboutDialog(overlayHost, { version: __APP_VERSION__, buildInfo: __BUILD_INFO__, showToast, backDismiss, openReportForm });
  createReportForm(overlayHost, {
    version: __APP_VERSION__,
    buildInfo: __BUILD_INFO__,
    platform: window.electronPlatform ?? Capacitor.getPlatform(),
    failureLog: getFailureLogView,
    send: platformRelaySender(),
    showToast,
    backDismiss,
  });

  // Capacitor.getPlatform() reports "android" only inside the native
  // Android wrapper (Capacitor.isNativePlatform() implied) - used both to
  // build the Android setup API below and later for Send/share-in, which is
  // why it's hoisted here rather than declared closer to those later uses.
  const isAndroid = Capacitor.getPlatform() === "android";

  // Set once createCapacitorBackend (below) constructs the live Android
  // backend - androidSetupApi's onLocationResolved callback needs this to
  // update that same object's root in place when the user changes location
  // mid-session (Settings -> Change location); see capacitorBackend.ts's
  // CapacitorFsBackend.setRoot.
  let androidBackend: CapacitorFsBackend | undefined;
  const onAndroidLocationResolved = async (path: string): Promise<void> => {
    if (!androidBackend) return; // first-launch/genuine-first-run: mkdirp already runs once createCapacitorBackend constructs it below.
    androidBackend.setRoot(path);
    // Awaited (not fire-and-forget): androidSetupApi.ts's chooseFilesystem/
    // chooseAppStorage await this before resolving, and changeStorageLocation
    // reloads from the new root immediately after either resolves - the new
    // directory must already exist by then, not just be on its way.
    try {
      await androidBackend.mkdirp("");
    } catch (error) {
      console.error("QuKi Android storage root change: mkdirp failed unexpectedly:", error);
      recordFailure("android-storage-root-change-mkdirp", error);
      showSaveStatus("Could not create the QuKi Notes folder — an unexpected error occurred. Your QuKis will not load or save until it is.");
    }
  };

  // Electron's preload script (project/electron/src/preload.ts) exposes
  // window.electronAPI/window.electronSetupAPI only when this app is
  // running inside the Electron wrapper. On Android, androidSetupApi.ts
  // implements the same ElectronSetupApi contract against the real
  // Capacitor plugins. Both are absent in the plain browser/PWA build,
  // which keeps using OPFS exactly as before and has no concept of a
  // storage-location setup screen at all (STORAGE_CONTRACT.md: "the web app
  // has no storage-location onboarding step; it simply starts"). setupApi/
  // setupView stay undefined on the web build, and every use of them below
  // is gated on that.
  const setupApi =
    window.electronAPI && window.electronSetupAPI
      ? window.electronSetupAPI
      : isAndroid
        ? await createAndroidSetupApiForMain(overlayHost, onAndroidLocationResolved)
        : undefined;
  const setupView = setupApi ? createSetupView(overlayHost, setupApi, { isAndroid, backDismiss }) : undefined;

  // BEHAVIOR_SPEC.md §3: "if no storage location has ever been chosen, the
  // setup screen appears instead of the editor" - nothing below this may
  // construct a backend, a QuKiStore, or touch a file until a location is
  // known, on Electron and Android. The web build has no such gate (setupApi
  // is undefined there) and proceeds immediately, unchanged from before.
  if (setupApi && setupView) {
    const state = await setupApi.getState();
    if (!state.chosen) {
      if (state.unreachablePath !== null) {
        // [Proposed — unconfirmed] A returning user whose previously-chosen
        // folder main.ts's app.whenReady() could not validate at this
        // launch (electron/src/main.ts) - not a genuine first launch. Shown
        // cancelable, since picking a new location right now is optional:
        // the original folder may simply come back (drive reconnected,
        // network share remounted) without the user wanting to switch.
        const chosenPath = await setupView.show({
          cancelable: true,
          recovery: { unreachablePath: state.unreachablePath },
          onError: (message) => showSaveStatus(message),
        });
        if (chosenPath === null) {
          // Declining leaves no storage backend to run against - every
          // read/write would fail - so this quits rather than falling
          // through into a broken editor. The user can just relaunch once
          // the original location is reachable again, or relaunch and
          // choose a new one from this same screen.
          await setupApi.quit();
          return;
        }
      } else {
        await setupView.show({
          cancelable: false,
          onError: (message) => showSaveStatus(message),
        });
      }
    }
  }

  // The Electron main process records its own storage failures (it holds the
  // real backend), so only the other two get the logging wrapper here.
  const backend: StorageBackend = window.electronAPI
    ? new ElectronIpcBackend(window.electronAPI)
    : Capacitor.isNativePlatform()
      ? withFailureLogging(
          await createCapacitorBackend(showSaveStatus, setupApi, (b) => {
            androidBackend = b;
          }),
          recordStorageFailure,
        )
      : withFailureLogging(new OpfsBackend("quki"), recordStorageFailure);
  const store = new NotebookRouter(new QuKiStore(backend));
  const appSettings = new AppSettingsStore(window.localStorage);
  store.setCodex(appSettings.getCodexMode());
  await store.refreshNotebooks().catch((error: unknown) => {
    console.error("QuKi notebooks could not be read at startup:", error);
    recordFailure("notebook-list-startup", error);
  });

  // STORAGE_CONTRACT.md rule 14 / BEHAVIOR_SPEC.md §6: the 30-day trash
  // hold is purged automatically at app launch, before anything (the list,
  // Trash itself) needs to read trash state. Gated on rule 13's
  // "delete orphaned images" setting, same as every other orphan-cleanup
  // call site.
  await store.purgeExpiredTrash({ deleteOrphanedImages: appSettings.getDeleteOrphanedImages() }).catch((error: unknown) => {
    console.error("QuKi trash purge failed unexpectedly:", error);
    recordFailure("trash-purge", error);
  });

  // STORAGE_CONTRACT.md rule 27: a QuKi whose self-destruct time passed while
  // the app was closed goes to Trash at launch. Nothing runs while the app is
  // closed (there is no background service), so this is the first check.
  const startupSweep = await store.trashExpired().catch((error: unknown) => {
    console.error("QuKi self-destruct sweep (startup) failed unexpectedly:", error);
    recordFailure("self-destruct-sweep-startup", error);
    return null;
  });

  // STORAGE_CONTRACT.md rule 13: an image pasted into a new QuKi that is
  // cleared before its first save (createNew never writes an empty body) has no .md file that
  // ever references it, so it can never become a candidate for the
  // deletion-triggered cleanup inside purgeExpiredTrash/permanentlyDelete/
  // emptyTrash above and in trashView.ts. Sweeping media/ against every
  // active and trashed QuKi's actual references, once per app launch, is
  // what gives that image a real path to eventual cleanup regardless of
  // whether any QuKi is ever deleted or Trash is ever opened.
  if (appSettings.getDeleteOrphanedImages()) {
    await store.sweepOrphanedImagesEverywhere().catch((error: unknown) => {
      console.error("QuKi orphaned-image sweep (startup) failed unexpectedly:", error);
      recordFailure("orphaned-image-sweep-startup", error);
    });
  }

  // BEHAVIOR_SPEC.md §4: "A blank canvas on launch" - every app start opens
  // a fresh, empty QuKi. See blankInitialQuKi's own doc comment for why
  // there's nothing here to load from storage.
  const initial = blankInitialQuKi();

  // BEHAVIOR_SPEC.md §4: the mode toggle's plain-text/rendered choice
  // "persists across launches". setupApi (Electron's IPC bridge or
  // androidSetupApi.ts) already has a small per-user preferences file for
  // the storage-location choice - getPlainTextMode/setPlainTextMode reuse
  // that same file there. The plain browser/PWA build has no such file
  // (setupApi is undefined there), so it falls back to localStorage - see
  // webPlainTextModePreference.ts.
  const initialPlainTextMode = setupApi ? await setupApi.getPlainTextMode() : readPlainTextModePreference(window.localStorage);

  // Set once per editor content swap (loading a different QuKi, New QuKi,
  // clearing on delete) to suppress the change-notification below -
  // BEHAVIOR_SPEC.md §4: "Setting the editor's value programmatically...
  // does not fire the change event - this is what stops a load from
  // triggering a save."
  let suppressAutoSaveNotify = false;
  let caretMemory: CaretMemory | undefined;
  let hasSavedQuKis = false;
  // A QuKi's images are linked relative to its own notebook (`media/x.png`), so
  // the folder prefix of the notebook the editor's QuKi is in comes before them.
  // Set before the document is loaded: the images ask as it loads.
  let editorRef: string | null = null;
  const setEditorNotebook = (ref: string | null): void => {
    editorRef = ref;
  };
  const editorLinkPrefix = (): string => linkPrefix(editorRef, store.createNotebookId);

  // Forward-declared and assigned once `view` exists (just below), the same
  // pattern `autoSave` already uses in this function: the closures inside
  // `state`'s extensions capture the binding, not a value, so it's safe as
  // long as `toolbarController` is assigned before any real edit/keypress
  // reaches these callbacks - which can only happen after `init()`'s
  // synchronous setup below has finished running.
  let toolbarController: FormattingToolbarHandle | undefined;
  let findBar: FindBar | undefined;
  let statusStrip: StatusStrip | undefined;
  let welcome: Welcome | undefined;
  // Same forward-declared pattern, for the scroll-margin fix on the update
  // listener below.
  let editModeTracker: EditModeTracker | undefined;
  // Set for exactly one update once reading mode transitions to edit mode
  // (the toolbar appearing may have covered the caret - see the update
  // listener below), and consumed by the first selection change after
  // that, whenever it arrives. Deliberately NOT re-checked on every later
  // selection change while already editing - CodeMirror's own automatic
  // scroll-into-view already handles that steady-state case correctly
  // (the toolbar's been visible, and its scroll margin accounted for, the
  // whole time), and re-running this on every keystroke's caret move was
  // found to occasionally nudge the scroll position for no reason.
  let pendingToolbarScrollCheck = false;

  const editorFontSize = new Compartment();

  // BEHAVIOR_SPEC.md §12 "Indentation": "Indent and dedent act on whole
  // lines, and are bound to both the toolbar buttons and Tab / Shift-Tab."
  // `defaultKeymap` (@codemirror/commands) does not bind Tab itself - that
  // binding lives in the separate `indentWithTab` export, which this
  // project never imports - so there is no existing Tab/Shift-Tab behavior
  // here to collide with or override. Routed through the same
  // `runToolbarCommand` the toolbar buttons use (screens/formattingToolbar.ts)
  // so Tab/Shift-Tab and the Indent/Dedent buttons behave identically.
  const indentDedentKeymap: KeyBinding[] = [
    {
      key: "Tab",
      run: (v) => {
        runToolbarCommand(v, applyIndent);
        return true;
      },
      shift: (v) => {
        runToolbarCommand(v, applyDedent);
        return true;
      },
    },
  ];

  // The one image path: paste and the Insert panel's Photo both go through it.
  const imageInsertion = createImageInsertion({
    writeImage: (bytes, extension) => store.writeImage(bytes, extension, autoSave.currentId),
    onError: () => {
      showSaveStatus("Could not insert image — an unexpected error occurred.");
    },
  });
  const state = EditorState.create({
    doc: initial.body,
    extensions: [
      // Explicit stand-in for codemirror's basicSetup, trimmed to what
      // QuKi Notes actually uses (BEHAVIOR_SPEC.md §12) — no line-number
      // gutter, fold gutter, bracket matching/closing, autocomplete,
      // rectangular selection, crosshair cursor or selection-match
      // highlighting, none of which appear in the spec's editor surface.
      highlightSpecialChars(),
      resettableHistory,
      tapBelowTextStartsALine(() => focusEditorAndShowKeyboard()),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      keymap.of([...indentDedentKeymap, ...defaultKeymap, ...historyKeymap]),
      markdownEditing(),
      spellcheck(),
      syntaxHighlighting(qukiSyntaxHighlighting),
      codeHighlighting(),
      // BEHAVIOR_SPEC.md §4: the persisted plain-text/rendered choice - see
      // initialPlainTextMode above for where this comes from.
      plainTextMode.init(() => initialPlainTextMode),
      // Seeded from the same shouldFocusOnOpen check editModeTracker below
      // uses, so the very first buildDecorations call (the revealPlugin's
      // constructor, run before the tracker's own focus/keyboard listeners
      // ever fire) already agrees with it - see editModeField.ts.
      editModeField.init(() => shouldFocusOnOpen(initial.id)),
      imageResolver.of((relPath) => backend.readBinary(`${editorLinkPrefix()}${relPath}`)),
      revealPlugin,
      numbersAreTags.init(() => appSettings.getNumbersAreTags()),
      tagTap(openTagSearch),
      // Block-level widgets (e.g. a rendered table, issue #245) can only be
      // supplied by a StateField, never a ViewPlugin - see blockRevealField's
      // own comment in decorations.ts.
      blockRevealField,
      hangingIndent,
      // STORAGE_CONTRACT.md rule 12 / web-specific "images paste in the
      // same way [as text]": a pasted image is written into the shared
      // media/ folder and its link inserted at the cursor.
      createImagePasteHandler(imageInsertion),
      ...imageInsertion.extensions,
      createHtmlPastePlugin(),
      lockExtension,
      findField,
      EditorView.lineWrapping,
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !suppressAutoSaveNotify) autoSave.notifyChange();
        if (update.selectionSet) caretMemory?.noteChange();
        if (update.docChanged) updateQuKisButtonState();
        if (update.docChanged) queueMicrotask(() => findBar?.onDocChanged());
        if (update.docChanged && !suppressAutoSaveNotify) welcome?.dismiss();
        toolbarController?.onUpdate(update);
        if (update.docChanged) statusStrip?.refresh();
        if (update.geometryChanged) {
          statusStrip?.reposition();
          statusStrip?.onScroll();
        }
        // The first selection change after reading mode just switched to
        // edit mode (pendingToolbarScrollCheck, set below) may be the very
        // tap that caused the switch: the toolbar was hidden - scroll
        // margin zero - when that tap's own selection-set was processed,
        // and only became visible once focus followed a moment later, so
        // CodeMirror's own automatic scroll-into-view for that transaction
        // ran against the stale margin and left the caret hidden behind the
        // toolbar once it appeared. Becoming visible is plain DOM, not a
        // transaction, so nothing else re-checks afterward. The one-shot
        // flag (rather than reacting to every selection change, or to a
        // bare timer past focus) means this never fires for an ordinary
        // selection change made while already editing - CodeMirror's own
        // handling is already correct there, since the toolbar's margin was
        // accounted for throughout - and never acts on a stale caret
        // position from before the tap that caused this transition.
        //
        // update.selectionSet is true whenever a transaction's spec
        // explicitly supplied a selection at all, whether or not its value
        // actually differs from before - the checkbox toggle explicitly
        // re-asserts the unchanged selection to preserve the cursor
        // (checkboxTap.ts), which otherwise satisfies selectionSet without
        // the caret having actually moved. Requiring the head to have
        // genuinely changed leaves the flag pending through that (and any
        // other selection-preserving transaction) rather than consuming it
        // on the wrong one. effects-only, so it can't retrigger this check.
        const headMoved = update.startState.selection.main.head !== update.state.selection.main.head;
        if (update.selectionSet && headMoved && pendingToolbarScrollCheck) {
          pendingToolbarScrollCheck = false;
          update.view.dispatch({ effects: EditorView.scrollIntoView(update.state.selection.main.head) });
        }
      }),
      keepCaretClearOfToolbar(() => toolbarController?.scrollMarginBottom() ?? 0),
      editorFontSize.of(editorFontSizeTheme(appSettings.getFontSize())),
      EditorView.theme({
        // BEHAVIOR_SPEC.md §4: "content is inset 12px on three sides and
        // 36px at the bottom so the last line clears the toolbar." This has
        // to be set through EditorView.theme() rather than a plain rule in
        // style.css: CodeMirror ships its own `.cm-content { padding: 4px
        // 0 }` baseTheme rule under a two-class selector, which beats a
        // plain `.cm-content` selector on specificity regardless of source
        // order — confirmed on a real device that content authored the
        // plain-CSS way never actually got the intended clearance, so the
        // toolbar (style.css's .formatting-toolbar, height: 36px, pinned
        // `position: absolute` over the scroller's own bottom edge) could
        // end up covering the caret's own line (chunk 3's report has the
        // measurements). 36px here must keep matching that height; the two
        // lines on top of it are caretClearance.ts's.
        ".cm-content": { lineHeight: "1.4", padding: "12px", paddingBottom: "calc(36px + var(--quki-caret-clearance, 0px))" },
        // CodeMirror's baseTheme sets `font-family: monospace` on
        // .cm-scroller, which a plain rule in style.css cannot out-rank (same
        // reason as the padding above).
        ".cm-scroller": { fontFamily: "var(--font-text)" },
        "&.cm-quki-plain-text .cm-scroller": { fontFamily: "var(--font-monospace)" },
        // CodeMirror's default cursor/selection colors only switch
        // via the `dark: true` theme flag, which this project doesn't set —
        // the page's dark mode comes from the theme-dark/theme-light class on
        // <body> and the CSS custom properties it selects instead, so both
        // of these must be tied to those same properties rather than
        // CodeMirror's separate light/dark mechanism.
        ".cm-cursor, .cm-cursor-primary": {
          borderLeft: "1.5px solid var(--caret-color)",
        },
        ".cm-selectionBackground": {
          backgroundColor: "var(--text-selection)",
        },
        // CodeMirror's own focused-selection rule out-ranks the plain one above.
        "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
          backgroundColor: "var(--text-selection)",
        },
      }),
    ],
  });

  // On Android CodeMirror otherwise types through the EditContext API, which
  // bypasses the WebView's spellcheck. See CLAUDE.md "Android text input".
  (EditorView as unknown as { EDIT_CONTEXT: boolean }).EDIT_CONTEXT = false;
  const view = new EditorView({
    state,
    parent: host,
  });

  toolbarController = createFormattingToolbar(view, host);
  const lockIndicator = document.createElement("div");
  lockIndicator.id = "lock-indicator";
  lockIndicator.setAttribute("role", "img");
  lockIndicator.setAttribute("aria-label", "Locked");
  lockIndicator.title = "Locked";
  lockIndicator.hidden = true;
  lockIndicator.append(createElement(Lock, { width: 16, height: 16, "aria-hidden": "true", focusable: "false" }));
  host.append(lockIndicator);
  let openDogEared = false;
  let openExpiresAt: number | null = null;
  const openExpiryRetry = createOpenExpiryRetry();
  let sweeping: Promise<number> | null = null;
  let sweepTimer: number | undefined;
  let scheduledSweepAt: number | null = null;
  const dogEarCorner = createDogEarCorner(host, () => void toggleDogEarOfOpenQuKi());
  statusStrip = createStatusStrip(
    host,
    view.scrollDOM,
    {
      text: () => bodyWithoutUnusedPadding(view.state),
      title: () => {
        const line = firstContentLine(view.state.doc);
        if (line === null) return null;
        const text = previewText(line.text);
        if (text === null) return null;
        const bottom = view.lineBlockAt(line.from).bottom + view.documentPadding.top - view.scrollDOM.scrollTop;
        return { text, bottom };
      },
    },
    () => toolbarController?.scrollMarginBottom() ?? 0,
    appSettings.getShowWordCount(),
  );
  view.scrollDOM.addEventListener("scroll", () => statusStrip?.onScroll(), { passive: true });
  // The editor's view is display:none behind the list and settings and comes back at a restored scroll position without a scroll event.
  new ResizeObserver(() => {
    statusStrip?.reposition();
    statusStrip?.onScroll();
  }).observe(view.scrollDOM);

  interface EditorScroll {
    snapshot: ReturnType<EditorView["scrollSnapshot"]>;
    docLength: number;
    scrollTop: number;
  }
  const backHistory = new BackHistory<EditorScroll>();

  // PROPOSAL: a plain visible status banner is the minimal way to satisfy
  // STORAGE_CONTRACT.md rule 18 ("a failed save is surfaced, not just
  // logged") for this slice. It is not a merge UI or a real notification
  // system - just enough that a conflict, or an unexpected save error, is
  // never silently dropped.
  //
  // A conflict also offers an explicit "Overwrite" action - the only way
  // out once auto-save starts refusing to write (rule 17 forbids an
  // *automatic* overwrite, not a user-chosen one). overwritePending tracks
  // whether the next onSaved is the result of that click, since onSaved
  // alone can't tell an overwrite's success apart from a routine
  // debounce/interval save's - only the former should toast a confirmation.
  let overwritePending = false;
  const autoSave = new AutoSaveController(
    store,
    () => bodyWithoutUnusedPadding(view.state),
    (info) => {
      const detail = info.reason === "deleted" ? "it was deleted elsewhere" : "it changed elsewhere";
      showSaveStatus(`Could not save — ${detail}. Your latest edits have not been written to disk.`, {
        label: "Overwrite",
        onClick: () => {
          overwritePending = true;
          void autoSave.overwrite().finally(() => {
            overwritePending = false;
          });
        },
      });
    },
    initial,
    {
      onSaveError: () => {
        showSaveStatus("Could not save — an unexpected error occurred. Your latest edits have not been written to disk.");
      },
      onSaved: (info) => {
        backHistory.assignId(info.id);
        caretMemory?.adoptId(info.id);
        hideSaveStatus();
        if (overwritePending) {
          overwritePending = false;
          showToast("Saved.", 2000);
        }
        updateDeleteButtonState();
        void refreshQuKisButton();
      },
    },
  );
  autoSave.start();
  caretMemory = new CaretMemory({
    setCaret: (id, caret) => store.setMarks(id, { caret }),
    getOffset: () => view.state.selection.main.head,
    onError: (error) => {
      console.error("QuKi caret save failed unexpectedly:", error);
      recordFailure("caret-save", error);
    },
  });
  /** The caret is written after the text, so a QuKi saved for the first time has its id by then. */
  async function flushAutoSaveAndCaret(): Promise<SaveOutcome> {
    const result = await autoSave.flush();
    await caretMemory?.flush();
    return result;
  }

  const awayTracker = new AwayTracker(() => Date.now());
  let sharedInCount = 0;
  let locationChangeInProgress = false;

  const flushOnHide = (): void => {
    void flushAutoSaveAndCaret();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushOnHide();
  });
  window.addEventListener("pagehide", flushOnHide);

  // Electron only: visibilitychange/pagehide above are fire-and-forget, with
  // nothing holding the window open until the flush actually lands on disk
  // - fine for the web build's own lifecycle, but on the desktop app that
  // race could drop the last ~2s of typing on quit. main.ts's
  // attachQuitFlush defers the real window close until this resolves (or a
  // timeout elapses), so this one, unlike flushOnHide, must be awaited.
  window.electronLifecycleAPI?.onFlushBeforeQuit(async () => {
    await flushAutoSaveAndCaret();
  });

  // BEHAVIOR_SPEC.md §4: "a new, blank QuKi takes focus (edit mode), an
  // existing QuKi does not (reading mode)." At launch `initial` is always
  // the blank case (blankInitialQuKi) - shouldFocusOnOpen's null-id check
  // applies here exactly as it does to startNewQuKi/openQuKiInEditor below.
  editModeTracker = createEditModeTracker(view, shouldFocusOnOpen(initial.id), (isEditMode, signal) => {
    // Keeps reveal/decorations.ts's editModeField in sync with the real
    // signal (see its own comment) - reveal must react to this exact
    // tracker, not to focus/blur it might independently observe.
    view.dispatch({ effects: setEditMode.of(isEditMode) });
    toolbarController?.setVisible(isEditMode);
    statusStrip?.reposition();
    // See pendingToolbarScrollCheck's declaration and the update listener
    // above. Cleared on leaving edit mode too, so a flag left pending by a
    // focus with no following selection change (rare, but possible) can't
    // reach across into some later, unrelated edit session.
    if (!isEditMode) {
      pendingToolbarScrollCheck = false;
      return;
    }
    if (toolbarScrollCorrectionTiming(signal) === "immediate") {
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head) });
    } else {
      pendingToolbarScrollCheck = true;
    }
  }, createWindowSignals(), () => findBar?.isOpen() === true);
  function focusEditorAndShowKeyboard(): void {
    if (isLocked(view.state)) return;
    view.focus();
    // DOM focus alone doesn't reliably bring up Android's soft keyboard: not
    // on a cold launch with no preceding user gesture (confirmed on-device;
    // matches Capacitor's own issue #3115), and not when the editor already
    // has focus because the user dismissed the keyboard without blurring it.
    // Keyboard.show() asks Android's InputMethodManager directly. Other
    // platforms show the keyboard from focus() correctly already.
    if (usesKeyboardSignal(Capacitor.getPlatform(), Capacitor.isNativePlatform())) {
      void Keyboard.show();
    }
  }
  if (shouldFocusOnOpen(initial.id)) {
    focusEditorAndShowKeyboard();
  }
  welcome = createWelcome(document.querySelector<HTMLElement>("#editor-host")!, store, (id) => void openQuKiInEditor(id));
  welcome.showForBlankQuKi();
  toolbarController.setVisible(editModeTracker.isEditMode());
  statusStrip.reposition();

  // --- Navigation: list / settings / trash, and the app bar actions that open them ---

  const viewElements: Record<ViewName, HTMLElement> = {
    editor: document.querySelector<HTMLElement>("#view-editor")!,
    list: document.querySelector<HTMLElement>("#view-list")!,
    settings: document.querySelector<HTMLElement>("#view-settings")!,
    trash: document.querySelector<HTMLElement>("#view-trash")!,
  };
  const navigator_ = new Navigator(viewElements);
  navigator_.onLeaveEditor = () => findBar?.close({ restoreFocus: false });

  const quKiListBtn = document.querySelector<HTMLButtonElement>("#btn-quki-list")!;
  const modeToggleBtn = document.querySelector<HTMLButtonElement>("#btn-mode-toggle")!;
  const newQuKiBtn = document.querySelector<HTMLButtonElement>("#btn-new-quki")!;
  const helpBtn = document.querySelector<HTMLButtonElement>("#btn-help")!;
  const sendBtn = document.querySelector<HTMLButtonElement>("#btn-send")!;
  const moreBtn = document.querySelector<HTMLButtonElement>("#btn-more")!;

  setButtonIcon(quKiListBtn, FileStack, "QuKis");
  setButtonIcon(newQuKiBtn, Plus, "New QuKi");
  setButtonIcon(helpBtn, CircleHelp, "Help");
  helpBtn.addEventListener("click", () => aboutDialog.open(helpBtn));
  setButtonIcon(sendBtn, Send, "Send");
  // KNOWN DEFICIENCY, accepted deliberately, not a design decision:
  // STORAGE_CONTRACT.md calls for the real OS share sheet on Windows via
  // navigator.share(), but Electron has no bridge to it at all - the
  // Chromium code that implements Web Share on Windows lives in
  // chrome/browser, which Electron doesn't build on, and a Windows feature
  // request for it was closed "not planned" upstream. Reaching the real
  // Windows Share UI (IDataTransferManagerInterop, COM-only) would need a
  // native addon; the one existing community wrapper compiles a separate
  // unmaintained C# helper, which the project owner declined to adopt.
  // Until a native addon is built - and this may be worth publishing for
  // other Electron apps in the same position, since no clean solution
  // appears to exist anywhere in the ecosystem - both Electron desktop
  // platforms (Windows and Linux) fall back to the same clipboard behavior
  // (STORAGE_CONTRACT.md's Linux clipboard fallback, reused here as a
  // stand-in for Windows too, not a match for spec intent). See
  // sendCurrentQuKi below.
  //
  // Android is not a fallback case at all: it gets the real system share
  // sheet (androidShare.ts, via the native Share plugin), matching
  // BEHAVIOR_SPEC.md's "Send becomes one action: the system share sheet
  // where one exists" for the one platform where it already exists here.
  // (isAndroid is declared earlier in this function, for the Android setup
  // API construction above.)
  //
  // The plain web build (no Electron, no Capacitor) is the one place
  // navigator.share() actually works from a browser, so it gets the real
  // thing (webShare.ts), with the same clipboard fallback for browsers that
  // lack it (Safari without it, a non-secure context). That covers every
  // day-one target (web, Android, Windows, Linux). An Electron build on any
  // other platform (there are none shipped today) still has no destination
  // built for it and stays disabled, same as before - it is not "web" just
  // because it also lacks navigator.share.
  const isElectronDesktop = window.electronPlatform === "linux" || window.electronPlatform === "win32";
  const isUnsupportedElectronPlatform = window.electronPlatform !== undefined && !isElectronDesktop;
  sendBtn.disabled = isUnsupportedElectronPlatform;
  setButtonIcon(moreBtn, Ellipsis, "More");

  /**
   * BEHAVIOR_SPEC.md §4: the icon shows the current format, the label names
   * the mode a tap switches to.
   */
  function updateModeToggleIcon(): void {
    const isPlainText = view.state.field(plainTextMode);
    const icon =
      modeToggleIcon(isPlainText) === "code"
        ? createElement(CodeXml, { width: 24, height: 24, "aria-hidden": "true", focusable: "false" })
        : createMarkdownMarkIcon();
    modeToggleBtn.replaceChildren(icon);
    const label = modeToggleLabel(isPlainText);
    modeToggleBtn.title = label;
    modeToggleBtn.setAttribute("aria-label", label);
    modeToggleBtn.setAttribute("aria-pressed", String(isPlainText));
  }
  updateModeToggleIcon();

  // Keeps the tap from taking focus off the editor, same as the toolbar's
  // buttons: losing focus even briefly drops Android's keyboard.
  modeToggleBtn.addEventListener("mousedown", (event) => event.preventDefault());
  modeToggleBtn.addEventListener("click", () => {
    const isEditMode = editModeTracker?.isEditMode() ?? false;
    const next = !view.state.field(plainTextMode);
    view.dispatch({
      effects: [
        setPlainTextMode.of(next),
        keepVisibleTextInPlace(view, isEditMode ? view.state.selection.main.head : undefined),
      ],
    });
    updateModeToggleIcon();
    if (isEditMode) view.focus();
    // BEHAVIOR_SPEC.md §4: "persists across launches" - see
    // initialPlainTextMode above for the matching read at startup.
    if (setupApi) {
      void setupApi.setPlainTextMode(next);
    } else {
      writePlainTextModePreference(window.localStorage, next);
    }
  });

  function updateDeleteButtonState(): void {
    dogEarCorner.show({ dogEared: openDogEared, enabled: autoSave.currentId !== null });
  }
  updateDeleteButtonState();

  function updateQuKisButtonState(): void {
    quKiListBtn.disabled = !isQuKisButtonEnabled({ hasSavedQuKis, editorHasText: bodyWithoutUnusedPadding(view.state).length > 0 });
  }

  async function refreshQuKisButton(): Promise<void> {
    try {
      hasSavedQuKis = await store.hasAny();
      updateQuKisButtonState();
    } catch (error) {
      console.error("QuKi list refresh (for the QuKis button state) failed unexpectedly:", error);
      recordFailure("list-refresh-for-the-qukis-button-state", error);
    }
  }
  void refreshQuKisButton();

  /**
   * Replaces the editor's document without treating it as a user edit -
   * BEHAVIOR_SPEC.md §4's "resets the caret to the start and does not fire
   * the change event." Every caller pairs this with autoSave.resetBaseline
   * so the two never disagree about what the "last saved" body is.
   */
  function loadDocumentIntoEditor(body: string, marks: QuKiMarks = {}): void {
    suppressAutoSaveNotify = true;
    try {
      for (const spec of replaceDocumentAndForgetHistory(body, view.state.doc.length)) view.dispatch(spec);
      view.dispatch(forgetTapPadding());
    } finally {
      suppressAutoSaveNotify = false;
    }
    openDogEared = isDogEared(marks);
    applyLock(marks);
    findBar?.close({ restoreFocus: false });
  }

  /** The editor's corner follows the open QuKi's dog-ear mark (BEHAVIOR_SPEC.md §4 "Dog-ear and flipping"). */
  function applyDogEar(marks: QuKiMarks): void {
    openDogEared = isDogEared(marks);
    updateDeleteButtonState();
  }

  async function toggleDogEarOfOpenQuKi(): Promise<void> {
    const id = autoSave.currentId;
    if (id === null) return;
    try {
      const marks = await store.setMarks(id, toggleDogEarPatch({ dogEaredAt: openDogEared ? "open" : undefined }, new Date()));
      if (id === autoSave.currentId) applyDogEar(marks);
    } catch (error) {
      dogEarDeps.onError(error);
    }
  }

  async function unfoldAll(): Promise<void> {
    try {
      for (const item of await store.list()) {
        if (!isDogEared(item.marks)) continue;
        const marks = await store.setMarks(item.id, unfoldPatch());
        if (item.id === autoSave.currentId) applyDogEar(marks);
      }
    } catch (error) {
      dogEarDeps.onError(error);
    }
  }

  interface RememberedPage {
    selection: { anchor: number; head: number };
    scroll: StateEffect<unknown>;
    text: string;
  }
  const rememberedPages = new Map<string, RememberedPage>();
  let flipping = false;

  /** BEHAVIOR_SPEC.md §4 "Dog-ear and flipping": same editor, no new stop, saved first, selections kept per QuKi. */
  async function flip(direction: FlipDirection, before: { anchor: number; head: number }): Promise<boolean> {
    if (flipping) return false;
    flipping = true;
    try {
      if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before flipping."))) return false;
      const fromId = autoSave.currentId;
      let items;
      try {
        items = await store.listOfNotebookOf(fromId);
      } catch (error) {
        console.error("Flip could not read the list:", error);
        recordFailure("flip-list", error);
        showToast("Could not flip to another QuKi.", 2000);
        return false;
      }
      const target = flipTarget(flipSet(items), fromId, direction);
      if (target === null) return false;
      const leaving: RememberedPage = { selection: before, scroll: view.scrollSnapshot(), text: view.state.doc.toString() };
      if (!(await switchEditorToQuKi(target))) return false;
      if (fromId !== null) rememberedPages.set(fromId, leaving);
      showRememberedPage(rememberedPages.get(target));
      void refreshQuKisButton();
      return true;
    } finally {
      flipping = false;
    }
  }

  /**
   * The editor keeps the old page's pixel scroll across a document swap, so a
   * flipped-to page starts at its own place: where it was left this session
   * (mapped across any edit made to its text meanwhile), else at the top with
   * the caret at the start.
   */
  function showRememberedPage(remembered: RememberedPage | undefined): void {
    if (!remembered) {
      // Not visited this session: keep the caret the load placed (the stored `caret` mark, else the start).
      if (view.state.selection.main.head > 0) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
      else view.scrollDOM.scrollTop = 0;
      return;
    }
    const now = view.state.doc.toString();
    const place = (offset: number): number => mapOffsetAcrossEdit(remembered.text, now, offset);
    view.dispatch({ selection: { anchor: place(remembered.selection.anchor), head: place(remembered.selection.head) } });
    if (now === remembered.text) {
      view.dispatch({ effects: remembered.scroll });
    } else {
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
    }
  }

  /** The text a flip in that direction would reveal, read ahead so the sliding page is never blank. */
  async function peekFlipTarget(direction: FlipDirection): Promise<{ text: string } | null> {
    const fromId = autoSave.currentId;
    const target = flipTarget(flipSet(await store.listOfNotebookOf(fromId)), fromId, direction);
    return target === null ? null : { text: (await store.read(target)).body };
  }

  /** Makes the editor follow the open QuKi's lock marks (BEHAVIOR_SPEC.md §4 "Lock"). */
  function applyLock(marks: QuKiMarks): void {
    const lock = lockStateOf(marks);
    view.dispatch({ effects: setLockState.of(lock) });
    lockIndicator.hidden = !lock.locked;
    if (lock.locked) {
      view.contentDOM.blur();
      if (usesKeyboardSignal(Capacitor.getPlatform(), Capacitor.isNativePlatform())) void Keyboard.hide();
    }
    updateDeleteButtonState();
    applyExpiry(marks);
  }

  /** The editor follows the open QuKi self-destruct time: the countdown shows, and the tick below watches for it passing. */
  function applyExpiry(marks: QuKiMarks): void {
    openExpiresAt = expiresAtMs(marks);
    openExpiryRetry.reset();
    statusStrip?.setExpiresAt(openExpiresAt);
  }

  /**
   * One pass of the self-destruct check (BEHAVIOR_SPEC.md section 4): the open
   * QuKi first, through deleteQuKi so it is flushed and the editor is reset
   * before it moves to Trash, then every other expired QuKi. Returns how many
   * went to Trash.
   */
  async function sweepExpired(): Promise<number> {
    let trashed = 0;
    const openId = autoSave.currentId;
    if (openId !== null && openExpiresAt !== null && openExpiresAt <= Date.now() && openExpiryRetry.mayAttempt(openId, openExpiresAt, Date.now())) {
      const expiresAt = openExpiresAt;
      const done = await deleteQuKi(openId, { expired: true, quietIf: () => !openExpiryRetry.blocked(openId, expiresAt, Date.now()) });
      if (done) openExpiryRetry.reset();
      else if (openExpiryRetry.mayAttempt(openId, expiresAt, Date.now())) openExpiryRetry.blocked(openId, expiresAt, Date.now());
      if (autoSave.currentId !== openId) trashed += 1;
    }
    const skipIds = new Set<string>(autoSave.currentId === null ? [] : [autoSave.currentId]);
    try {
      const result = await store.trashExpired({ skipIds });
      trashed += result.trashedIds.length;
      scheduledSweepAt = null;
      requestSweepBy(result.nextExpiresAt === null ? null : Date.parse(result.nextExpiresAt));
    } catch (error) {
      console.error("QuKi self-destruct sweep failed unexpectedly:", error);
      recordFailure("self-destruct-sweep", error);
    }
    if (trashed > 0) void refreshQuKisButton();
    return trashed;
  }

  /** Never two passes at once; a caller that arrives meanwhile waits for the running one. */
  function runExpirySweep(): Promise<number> {
    sweeping ??= sweepExpired().finally(() => {
      sweeping = null;
    });
    return sweeping;
  }

  async function sweepAndRefreshList(): Promise<void> {
    if ((await runExpirySweep()) > 0 && navigator_.current === "list") await listView.reload();
  }

  /** Wakes the sweep when the earliest known self-destruct time passes; a later time than one already scheduled changes nothing. */
  function requestSweepBy(atMs: number | null): void {
    if (atMs === null || Number.isNaN(atMs)) return;
    if (scheduledSweepAt !== null && scheduledSweepAt <= atMs) return;
    window.clearTimeout(sweepTimer);
    scheduledSweepAt = atMs;
    const wait = sweepWaitMs(atMs, Date.now());
    sweepTimer = window.setTimeout(() => {
      scheduledSweepAt = null;
      void sweepAndRefreshList();
    }, wait);
  }

  window.setInterval(() => {
    const now = Date.now();
    statusStrip?.tick(now);
    if (navigator_.current === "list") listView.tick(now);
    if (openExpiresAt !== null && openExpiresAt <= now) void sweepAndRefreshList();
  }, 1000);

  if (startupSweep !== null) requestSweepBy(startupSweep.nextExpiresAt === null ? null : Date.parse(startupSweep.nextExpiresAt));

  /**
   * Flushes auto-save and reports whether it's safe for the caller to go on
   * to replace the editor's document / reset the baseline. STORAGE_CONTRACT.md
   * rule 18: a failed save must be surfaced, not just logged - and a conflict
   * or thrown error means the current QuKi's latest edit was never actually
   * written, so switching away from it now (openQuKiInEditor, startNewQuKi,
   * deleteQuKi, handleSharedText, changeStorageLocation all do this
   * immediately after flushing) would silently discard it. On "conflict" or
   * "error" this blocks the caller (returns false) and leaves the editor
   * exactly as it was - the existing onConflict/onSaveError banner (already
   * shown by the callbacks passed to AutoSaveController below) stays up and
   * still correctly describes the QuKi that's still open, since nothing
   * navigated away from it. On any other outcome ("saved", "skipped-empty",
   * "skipped-unchanged", "stale" - all of which mean nothing is at risk of
   * being lost) it hides any leftover banner before returning true, so a
   * stale message from an earlier, since-resolved problem can't linger on
   * screen describing a QuKi that's about to be replaced.
   */
  async function flushAutoSaveOrBlock(blockedMessage: string, quietIf?: () => boolean): Promise<boolean> {
    const result = await flushAutoSaveAndCaret();
    if (result.status === "conflict" || result.status === "error") {
      if (quietIf?.() !== true) showToast(blockedMessage, 3000);
      return false;
    }
    hideSaveStatus();
    return true;
  }

  /**
   * Shared by the editor's own Delete button and the QuKi list's per-row
   * delete affordance. BEHAVIOR_SPEC.md §4: flush is one of the explicit
   * auto-save triggers ("before switching QuKis, opening the list,
   * deleting"); if the QuKi being deleted is the one open in the editor,
   * the editor is cleared and the save baseline reset to blank *before*
   * store.moveToTrash() runs - load-bearing ordering, see §4's own
   * explanation of why (the debounce/interval timers could otherwise
   * resave the still-displayed body back under the id that was just
   * trashed).
   */
  /** Resolves to false when the delete did not happen. `quietIf` is asked only when the save is blocked, and true keeps the notice from showing again. */
  async function deleteQuKi(id: string, options: { expired?: boolean; quietIf?: () => boolean } = {}): Promise<boolean> {
    if (options.expired !== true && autoSave.currentId === id && isLocked(view.state)) return false;
    // Only the "deleting the currently open QuKi" branch below discards
    // anything (it's the only one that replaces the editor/resets the
    // baseline) - deleting a different QuKi from the list doesn't touch what's
    // on screen, so a flush failure there has nothing of the open QuKi's to
    // protect and must not block deleting an unrelated one.
    if (autoSave.currentId === id) {
      if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before deleting this QuKi.", options.quietIf))) {
        return false;
      }
      setEditorNotebook(null);
      loadDocumentIntoEditor("");
      autoSave.resetBaseline({ id: null, body: "", modifiedAt: null });
      caretMemory?.setQuKi(null, 0);
      updateDeleteButtonState();
      welcome?.showForBlankQuKi();
      if (navigator_.current === "editor") backHistory.visitQuKi(null);
      else backHistory.holdInEditor(null);
    } else {
      await autoSave.flush();
    }
    try {
      await store.moveToTrash(id);
    } catch (error) {
      console.error("QuKi delete (moveToTrash) failed unexpectedly:", error);
      recordFailure("delete-movetotrash", error);
      showSaveStatus("Could not move QuKi to Trash — an unexpected error occurred.");
      return false;
    }
    showToast("QuKi moved to Trash.", 1500);
    void refreshQuKisButton();
    return true;
  }

  /**
   * BEHAVIOR_SPEC.md §4 "Send": flush is one of the explicit auto-save
   * triggers ("before switching QuKis, opening the list, deleting, and
   * sending"), so it runs first regardless of whether the body turns out
   * to be empty - matching deleteQuKi's ordering above. The body is then
   * read straight from the live editor (not re-read from disk), so a
   * keystroke landing during the flush's own await is still what gets
   * sent, never a stale pre-flush copy.
   */
  async function sendCurrentQuKi(): Promise<void> {
    await autoSave.flush();
    const body = bodyWithoutUnusedPadding(view.state);
    const clipboardTransport = createClipboardTransport((text) => navigator.clipboard.writeText(text));
    const webShareApi = typeof navigator.share === "function" ? (data: ShareData) => navigator.share(data) : undefined;
    const webTransport = createWebShareTransport(webShareApi, clipboardTransport);
    const transport = selectShareTransport(isAndroid, isElectronDesktop, shareTextViaAndroid, clipboardTransport, webTransport);
    awayTracker.noteSend();
    const result = await sendQuKi(body, transport);
    if (result.message !== undefined) {
      showToast(result.message, result.durationMs, result.retryable ? { label: "Retry", onClick: () => void sendCurrentQuKi() } : undefined);
    }
  }

  /**
   * Settings -> Export (STORAGE_CONTRACT.md's "Export everything"): flush
   * first for the same reason Send does - the archive should include the
   * edit sitting in the editor right now, not a stale pre-debounce copy.
   * Delivery is the one genuinely per-platform part, matching how
   * sendCurrentQuKi above branches on the same platform signals:
   *  - Electron: a native Save As dialog (electronExportAPI.saveExport),
   *    the same `dialog` module main.ts's storage-location picker already
   *    uses, just its sibling "save" method instead of "open".
   *  - Android: no save-file picker exists in the native Storage plugin
   *    (StoragePlugin.kt has no such method, and adding one is real new
   *    native surface, not "follow existing patterns"), so this reuses the
   *    exact write path every other Android write already goes through
   *    (CapacitorFsBackend.writeBinaryAtomic) and reports the real absolute
   *    path it landed at, so it's findable even in the app-private-storage
   *    case (settingsView.ts already surfaces that same path today).
   *  - Web: the standard Blob + temporary <a download> trick - the only
   *    way a browser tab can hand the person a file at all, and precisely
   *    the "web-app users on OPFS move to a desktop folder this way"
   *    migration path STORAGE_CONTRACT.md's core API section describes.
   */
  async function exportQuKiLibrary(): Promise<void> {
    await autoSave.flush();
    const result = await store.exportLibrary();
    const fileName = buildExportFileName();

    if (window.electronExportAPI) {
      const savedPath = await window.electronExportAPI.saveExport(result.bytes, fileName);
      if (savedPath !== null) showToast(`Exported to ${savedPath}.`, 3000);
      return;
    }

    if (isAndroid) {
      await backend.writeBinaryAtomic(fileName, result.bytes);
      showToast(`Exported to ${backend.resolvePath(fileName)}.`, 4000);
      return;
    }

    // TypeScript's Uint8Array<ArrayBufferLike> vs. BlobPart's
    // ArrayBufferView<ArrayBuffer> mismatch (same cast core/src/export.ts's
    // own gzip() needs, for the same reason) - at runtime a Uint8Array is a
    // perfectly valid BlobPart regardless of which ArrayBuffer flavor its
    // .buffer happens to be typed as.
    const blob = new Blob([result.bytes as unknown as BlobPart], { type: "application/gzip" });
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
    showToast("Export downloaded.", 2000);
  }

  /** Shared by opening from the list and by Back: false (editor untouched) if the open QuKi won't save or the new one can't be read. */
  async function switchEditorToQuKi(id: string): Promise<boolean> {
    if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before switching QuKis."))) {
      return false;
    }
    let detail;
    try {
      detail = await store.read(id);
    } catch (error) {
      console.error("QuKi open (read) failed unexpectedly:", error);
      recordFailure("open-read", error);
      showSaveStatus("Could not open that QuKi — an unexpected error occurred.");
      return false;
    }
    setEditorNotebook(detail.id);
    loadDocumentIntoEditor(detail.body, detail.marks);
    const caret = clampCaret(detail.marks.caret, view.state.doc.length);
    if (caret > 0) view.dispatch({ selection: { anchor: caret } });
    caretMemory?.setQuKi(detail.id, caret);
    autoSave.resetBaseline({ id: detail.id, body: detail.body, modifiedAt: detail.modifiedAt });
    updateDeleteButtonState();
    welcome?.hideForLoadedQuKi();
    return true;
  }

  async function openQuKiInEditor(id: string): Promise<void> {
    if (!(await switchEditorToQuKi(id))) return;
    backHistory.visitQuKi(id);
    navigator_.popToRoot();
  }

  function rememberEditorScroll(): void {
    if (navigator_.current !== "editor") return;
    backHistory.rememberScroll({
      snapshot: view.scrollSnapshot(),
      docLength: view.state.doc.length,
      scrollTop: view.scrollDOM.scrollTop,
    });
  }

  // The snapshot holds a document position, so it only applies to the same
  // text; if the file changed since, fall back to the raw pixel offset.
  function restoreEditorScroll(scroll: EditorScroll | undefined): void {
    if (!scroll) return;
    if (view.state.doc.length === scroll.docLength) {
      view.dispatch({ effects: scroll.snapshot });
      return;
    }
    view.requestMeasure({
      read: () => null,
      write: () => {
        view.scrollDOM.scrollTop = scroll.scrollTop;
      },
    });
  }

  async function quKiExists(id: string): Promise<boolean> {
    try {
      await store.read(id);
      return true;
    } catch (error) {
      if (error instanceof NotFoundError) return false;
      // Not proof it's gone: let the switch's own read report the failure.
      console.error("QuKi Back (existence check) failed unexpectedly:", error);
      recordFailure("back-existence-check", error);
      return true;
    }
  }

  /** BEHAVIOR_SPEC.md §2a. */
  async function goBack(): Promise<void> {
    if (navigator_.current === "settings" || navigator_.current === "trash") {
      while (navigator_.current === "settings" || navigator_.current === "trash") popView();
      return;
    }
    const plan = await backHistory.planBack(quKiExists);
    if (plan.target === "exit") {
      if (await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before leaving.")) exitApp();
      return;
    }
    if (plan.target === "list") {
      rememberEditorScroll();
      if (backHistory.commit(plan)) showList();
      return;
    }
    if (plan.target === "blank") {
      if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before switching QuKis."))) return;
      if (!backHistory.commit(plan)) return;
      setEditorNotebook(null);
      loadDocumentIntoEditor("");
      autoSave.resetBaseline(blankInitialQuKi());
      caretMemory?.setQuKi(null, 0);
      updateDeleteButtonState();
      welcome?.showForBlankQuKi();
      navigator_.popToRoot();
      focusEditorAndShowKeyboard();
      void refreshQuKisButton();
      return;
    }
    if (autoSave.currentId !== plan.id && !(await switchEditorToQuKi(plan.id))) return;
    if (!backHistory.commit(plan)) backHistory.visitQuKi(plan.id);
    navigator_.popToRoot();
    view.contentDOM.blur();
    restoreEditorScroll(plan.scroll);
    void refreshQuKisButton();
  }

  async function startNewQuKi(): Promise<void> {
    if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before starting a new QuKi."))) {
      return;
    }
    showBlankQuKi();
    view.focus();
  }

  function showBlankQuKi(): void {
    rememberEditorScroll();
    const blank: InitialQuKi = { id: null, body: "", modifiedAt: null };
    setEditorNotebook(null);
    loadDocumentIntoEditor("");
    autoSave.resetBaseline(blank);
    caretMemory?.setQuKi(null, 0);
    updateDeleteButtonState();
    welcome?.showForBlankQuKi();
    backHistory.visitQuKi(null);
    navigator_.popToRoot();
  }

  /**
   * BEHAVIOR_SPEC.md §4 "Coming back after being away". A share that arrives
   * while this waits for the flush opens its own QuKi instead.
   */
  async function startNewQuKiAfterAway(): Promise<void> {
    const sharesBefore = sharedInCount;
    if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before starting a new QuKi."))) {
      return;
    }
    if (sharedInCount !== sharesBefore) return;
    showBlankQuKi();
    focusEditorAndShowKeyboard();
    void refreshQuKisButton();
  }

  function onAppReturned(): void {
    void sweepAndRefreshList();
    const minutes = locationChangeInProgress ? null : appSettings.getNewQuKiAfterAway();
    if (awayTracker.shown(minutes)) void startNewQuKiAfterAway();
  }

  /**
   * BEHAVIOR_SPEC.md §8: text shared in from another app becomes a new QuKi
   * immediately and opens in the editor - no screen is ever pushed. Follows
   * openQuKiInEditor/startNewQuKi's exact shape (flush, then load, then
   * reset the auto-save baseline), except the "load" step is a real,
   * immediate, persisted create via store.save({ id: null, ... }) rather
   * than a blank QuKi waiting for input - matching lib/app.dart's
   * _ShareAwareHome, which calls storage.create(text) directly rather than
   * just loading the text into an unsaved editor.
   *
   * Flushing first (as every other entry point into the editor already
   * does) matters here specifically for the "already running" path
   * BEHAVIOR_SPEC.md §8 requires: whatever was open and unsaved before the
   * share arrived must be written to disk before the editor's content is
   * replaced with the shared text, or that edit would be lost.
   */
  async function handleSharedText(text: string): Promise<void> {
    sharedInCount++;
    awayTracker.noteShareIn();
    if (!(await flushAutoSaveOrBlock("Could not save your changes — the shared text was not opened."))) {
      return;
    }
    let result;
    try {
      result = await store.save({ id: null, body: text });
    } catch (error) {
      console.error("QuKi share-in (save) failed unexpectedly:", error);
      recordFailure("share-in-save", error);
      showToast("Failed to save shared content.", 4000);
      return;
    }
    if (result.status !== "saved") {
      // QuKiStore.save({ id: null, ... }) only ever returns "saved" or
      // "skipped-empty" (quKiStore.ts's createNew) - "conflict" is not
      // reachable when creating. "skipped-empty" means the shared text was
      // the empty string, so there is nothing to open; reported the same
      // way as a thrown save error since nothing was persisted either way.
      showToast("Failed to save shared content.", 4000);
      return;
    }
    rememberEditorScroll();
    setEditorNotebook(result.id);
    loadDocumentIntoEditor(text);
    autoSave.resetBaseline({ id: result.id, body: text, modifiedAt: result.modifiedAt });
    caretMemory?.setQuKi(result.id, 0);
    welcome?.hideForLoadedQuKi();
    updateDeleteButtonState();
    void refreshQuKisButton();
    backHistory.visitQuKi(result.id);
    navigator_.popToRoot();
  }

  /**
   * BEHAVIOR_SPEC.md §5 only says the list "refreshes from the folder each
   * time it opens," describing the editor->list push. It doesn't address
   * the nested case this app's stack navigation introduces: Settings and
   * Trash can also be reached *from* the list (§2's "plain push"), and an
   * action taken there - restoring a QuKi, most notably - changes what the
   * list should show once its child screens close back onto it. Popping
   * back onto the list re-opens it (refreshing from the folder) for that
   * reason; popping onto any other view is a no-op beyond the transition.
   */
  function popView(): void {
    navigator_.pop();
    if (navigator_.current === "list") void listView.open();
    if (navigator_.current === "editor") {
      backHistory.returnToEditor();
      void refreshQuKisButton();
    }
  }

  /** Opening the list from the editor, or Back landing on it. */
  function showList(query = ""): void {
    // Push the screen transition immediately so it feels responsive, but
    // flush first and wait for it before the list actually reads the
    // folder - otherwise a note typed seconds ago, still sitting behind the
    // debounce, hasn't been written yet and the list reads a stale snapshot
    // that simply doesn't have it. Not lost (the pending save still lands),
    // just not yet visible here. Unlike openQuKiInEditor/startNewQuKi/
    // deleteQuKi, going to the list never replaces the editor's own content,
    // so there's nothing here for a flush conflict/error to discard - no
    // need for flushAutoSaveOrBlock's blocking behavior, just the flush.
    navigator_.push("list");
    void (async () => {
      await flushAutoSaveAndCaret();
      await listView.open(query);
    })();
  }

  /**
   * Wired into Settings -> Change location (Electron only; settingsView's
   * `storage` callbacks are undefined on the web build, so this is never
   * reachable there). BEHAVIOR_SPEC.md §4's "a blank canvas on launch"
   * applies here too: the new folder gets exactly the same fresh, empty,
   * focused editor a real launch would, not whatever was open against the
   * old folder.
   */
  async function changeStorageLocation(): Promise<void> {
    if (!setupView) return;
    // The currently open QuKi still belongs to the *old* folder - flush it
    // there before the root swaps underneath this same store/backend, or a
    // pending edit would otherwise get written into the new folder instead.
    if (!(await flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before changing storage location."))) {
      return;
    }
    // Android's all-files permission screen takes the user out of the app.
    locationChangeInProgress = true;
    let chosenPath: string | null;
    try {
      chosenPath = await setupView.show({
        cancelable: true,
        onError: (message) => showSaveStatus(message),
      });
    } finally {
      locationChangeInProgress = false;
      awayTracker.forget();
    }
    if (chosenPath === null) return; // cancelled; nothing changed

    const blank = blankInitialQuKi();
    setEditorNotebook(null);
    store.setCurrentNotebook("");
    void store.refreshNotebooks();
    loadDocumentIntoEditor(blank.body);
    autoSave.resetBaseline(blank);
    caretMemory?.setQuKi(null, 0);
    updateDeleteButtonState();
    welcome?.showForBlankQuKi();
    void refreshQuKisButton();
    // Like a launch: the earlier stops belong to the old folder.
    backHistory.reset();
  }

  // The QuKi menu, Properties and the list's tray are each a registry that
  // later features add to (BEHAVIOR_SPEC.md §4, §5); this is the only place
  // that knows what is registered today.
  const dogEarDeps = {
    setMarks: (id: string, patch: MarksPatch) => store.setMarks(id, patch),
    onChanged: (id: string, marks: QuKiMarks): void => {
      if (id === autoSave.currentId) applyDogEar(marks);
    },
    onError: (error: unknown): void => {
      console.error("Dog-ear could not be changed:", error);
      recordFailure("dog-ear-set-marks", error);
      showToast("Could not change the dog-ear.", 2000);
    },
  };
  const lockDeps = {
    setMarks: (id: string, patch: MarksPatch) => store.setMarks(id, patch),
    onChanged: (id: string, marks: QuKiMarks): void => {
      if (id === autoSave.currentId) applyLock(marks);
      if (marks.lockedAt === undefined) void sweepAndRefreshList();
    },
    onError: (error: unknown): void => {
      console.error("Lock could not be changed:", error);
      recordFailure("lock-set-marks", error);
      showToast("Could not change the lock.", 2000);
    },
  };
  const selfDestructDeps = {
    setMarks: (id: string, patch: MarksPatch) => store.setMarks(id, patch),
    onChanged: (id: string, marks: QuKiMarks): void => {
      if (id === autoSave.currentId) applyExpiry(marks);
      requestSweepBy(expiresAtMs(marks));
    },
    onError: (error: unknown): void => {
      console.error("Self-destruct could not be changed:", error);
      recordFailure("self-destruct-set-marks", error);
      showToast("Could not change the self-destruct.", 2000);
    },
  };
  const pinDeps = {
    setMarks: (id: string, patch: MarksPatch) => store.setMarks(id, patch),
    onError: (error: unknown): void => {
      console.error("Pin could not be changed:", error);
      recordFailure("pin-set-marks", error);
      showToast("Could not change the pin.", 2000);
    },
  };
  // Codex mode: notebooks (BEHAVIOR_SPEC.md sections 5 and 7). The router makes
  // every screen follow the right notebook; what is here is the UI around it.
  const notebookDialogs = createNotebookDialogs(overlayHost, backDismiss);

  /** Resets the editor to a blank QuKi without leaving the screen it is on, for a QuKi whose notebook was removed under it. */
  function clearEditorInPlace(): void {
    setEditorNotebook(null);
    loadDocumentIntoEditor("");
    autoSave.resetBaseline(blankInitialQuKi());
    updateDeleteButtonState();
    welcome?.showForBlankQuKi();
    if (navigator_.current === "editor") backHistory.visitQuKi(null);
    else backHistory.holdInEditor(null);
  }

  const pickFolderToImport: (() => Promise<FolderFiles | null>) | null = window.electronNotebookAPI
    ? () => window.electronNotebookAPI!.pickFolder()
    : isAndroid
      ? async () => {
          if (!(await CapacitorStorage.isExternalStorageManager()).granted && !(await ensureAndroidStorageAccess(overlayHost))) return null;
          const { path } = await CapacitorStorage.pickFolder();
          if (path === null) return null;
          const name = path.split("/").filter(Boolean).pop() ?? "Imported";
          return readFolderThrough(new CapacitorFsBackend(CapacitorStorage, path), name);
        }
      : null;

  const notebookTabs = createNotebookTabs({
    router: store,
    dialogs: notebookDialogs,
    host: overlayHost,
    backDismiss,
    showToast,
    importFolder:
      pickFolderToImport === null
        ? null
        : async () => {
            try {
              const picked = await pickFolderToImport();
              if (picked === null) return;
              const created = await importFolderAsNotebook({ backend, router: store }, picked);
              if (created === null) {
                showToast("That folder has no QuKis to import.", 3500);
                return;
              }
              await notebookTabs.showNotebook(created.id);
            } catch (error) {
              console.error("QuKi folder import failed unexpectedly:", error);
              recordFailure("notebook-import", error);
              showToast("Could not import the folder.", 3500);
            }
          },
    onSelect: () => void listView.reload(),
    beforeRemove: async (notebookId) => {
      const open = autoSave.currentId;
      if (open !== null && notebookOfRef(open) === notebookId) {
        return flushAutoSaveOrBlock("Could not save your changes — resolve the save issue before removing this notebook.");
      }
      return true;
    },
    afterRemove: (notebookId) => {
      const open = autoSave.currentId;
      if (open !== null && notebookOfRef(open) === notebookId) clearEditorInPlace();
    },
  });

  const notebookActionDeps = {
    router: store,
    dialogs: notebookDialogs,
    showToast,
    beforeChange: async (ref: string): Promise<boolean> => {
      if (ref === autoSave.currentId) return flushAutoSaveOrBlock("Could not save your changes — resolve the save issue first.");
      await autoSave.flush();
      return true;
    },
    afterMove: async (oldRef: string, newRef: string): Promise<void> => {
      if (autoSave.currentId !== oldRef) return;
      const detail = await store.read(newRef);
      setEditorNotebook(newRef);
      autoSave.resetBaseline({ id: newRef, body: detail.body, modifiedAt: detail.modifiedAt });
      if (navigator_.current === "editor") backHistory.visitQuKi(newRef);
      else backHistory.holdInEditor(newRef);
    },
  };
  const changeNotebook = createNotebookChange(notebookActionDeps);

  const propertiesSections = createActionRegistry<PropertiesSection>();
  propertiesSections.register(createDogEarSection(dogEarDeps));
  propertiesSections.register(createPinSection(pinDeps));
  propertiesSections.register(createLockSection(lockDeps));
  propertiesSections.register(createSelfDestructSection(selfDestructDeps));
  propertiesSections.register(createNotebookSection(notebookActionDeps, changeNotebook));
  propertiesSections.register(createDetailsSection());
  const propertiesDialog = createPropertiesDialog(overlayHost, {
    read: (id) => store.read(id),
    sections: propertiesSections,
    backDismiss,
    onError: (error) => {
      console.error("Properties could not read the QuKi:", error);
      recordFailure("properties-read", error);
      showToast("Could not open Properties.", 2000);
    },
  });

  const menuEntries = createActionRegistry<QuKiMenuEntry>();
  menuEntries.register({
    id: "properties",
    order: MENU_ORDER.properties,
    label: "Properties",
    icon: SlidersHorizontal,
    disabled: ({ id }) => id === null,
    run: async ({ id }) => {
      if (id === null) return;
      if (id === autoSave.currentId) await autoSave.flush();
      await store.refreshNotebooks().catch(() => []);
      await propertiesDialog.open(id);
    },
  });
  menuEntries.register({
    id: "settings",
    order: MENU_ORDER.settings,
    label: "Settings",
    icon: Settings,
    sources: ["editor"],
    run: () => {
      rememberEditorScroll();
      navigator_.push("settings");
    },
  });
  menuEntries.register({
    id: "delete",
    order: MENU_ORDER.delete,
    label: "Delete",
    icon: Trash2,
    sources: ["editor"],
    separatorBefore: true,
    disabled: ({ id }) => id === null || isLocked(view.state),
    run: ({ id }) => {
      if (id !== null) void deleteQuKi(id);
    },
  });
  const quKiMenu = createQuKiMenu(overlayHost, { entries: menuEntries, backDismiss });

  // Whether the editor was in edit mode when More was pressed: the menu takes
  // focus, so an insert gives it back (and the keyboard) afterwards.
  let editModeWhenMenuOpened = false;
  function restoreEditModeAfterInsert(): void {
    if (editModeWhenMenuOpened) focusEditorAndShowKeyboard();
  }
  const photoInput = document.createElement("input");
  photoInput.type = "file";
  photoInput.accept = "image/*";
  photoInput.hidden = true;
  photoInput.setAttribute("aria-hidden", "true");
  photoInput.tabIndex = -1;
  photoInput.dataset.insertPhoto = "";
  document.body.append(photoInput);
  photoInput.addEventListener("change", () => {
    const file = photoInput.files?.[0];
    photoInput.value = "";
    if (file === undefined || isLocked(view.state)) return;
    if (!(file.type in IMAGE_MIME_TO_EXTENSION)) {
      showToast("That photo's format isn't supported. Use a PNG, JPEG, GIF or WebP image.", 3000);
      restoreEditModeAfterInsert();
      return;
    }
    imageInsertion.insertFile(view, file, file.type);
    restoreEditModeAfterInsert();
  });
  const openLinkDialog = createLinkDialog(overlayHost, backDismiss);
  async function runLinkAction(): Promise<void> {
    const selection = view.state.selection.main;
    const target = findLinkAt(view.state);
    const result = await openLinkDialog(
      target !== null
        ? { mode: "edit", text: target.text, address: target.address }
        : { mode: "insert", text: view.state.sliceDoc(selection.from, selection.to), address: "" },
    );
    if (result !== null && !isLocked(view.state)) {
      const current = findLinkAt(view.state);
      const spec =
        result.kind === "remove"
          ? current !== null && current.from === target?.from
            ? linkRemoveSpec(view.state, current)
            : null
          : target === null
            ? linkInsertSpec(view.state, result.text, result.address)
            : current !== null && current.from === target.from
              ? linkEditSpec(view.state, current, result.text, result.address)
              : null;
      if (spec !== null) view.dispatch(spec);
    }
    restoreEditModeAfterInsert();
  }
  const insertEntries = createActionRegistry<QuKiMenuEntry>();
  registerInsertActions(insertEntries, {
    isLocked: () => isLocked(view.state),
    now: () => new Date(),
    insertText: (text) => {
      view.dispatch(insertTextSpec(view.state, text));
      restoreEditModeAfterInsert();
    },
    pickPhoto: () => photoInput.click(),
    isEditingLink: () => findLinkAt(view.state) !== null,
    openLink: () => void runLinkAction(),
  });
  const insertPanel = createQuKiMenu(overlayHost, { entries: insertEntries, backDismiss, label: "Insert" });
  menuEntries.register({
    id: "insert",
    order: MENU_ORDER.insert,
    label: "Insert",
    icon: SquareArrowLeftEnter,
    sources: ["editor"],
    disabled: () => isLocked(view.state),
    run: (context) => insertPanel.open(context, moreBtn),
  });

  findBar = createFindBar({
    view,
    place: (bar) => viewElements.editor.querySelector(".app-header")!.after(bar),
    backDismiss,
    isEditMode: () => editModeTracker?.isEditMode() ?? false,
    focusEditor: focusEditorAndShowKeyboard,
    hideKeyboard: () => {
      if (usesKeyboardSignal(Capacitor.getPlatform(), Capacitor.isNativePlatform())) void Keyboard.hide();
    },
  });
  function openFind(wasEditMode?: boolean): void {
    const selected = view.state.selection.main;
    const text = view.state.sliceDoc(selected.from, selected.to);
    const multiline = text.includes("\n");
    findBar?.open(multiline ? undefined : text, wasEditMode);
  }
  menuEntries.register({
    id: "find",
    order: MENU_ORDER.find,
    label: "Find",
    icon: Search,
    sources: ["editor"],
    run: () => openFind(editModeWhenMenuOpened),
  });
  // Ctrl+F / Cmd+F: the browser's own find cannot see text the editor has not drawn, so the app takes the key.
  window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "f" || event.altKey || event.shiftKey || event.ctrlKey === event.metaKey) return;
    if (isAndroid || navigator_.current !== "editor") return;
    event.preventDefault();
    openFind();
  });

  const trayActions = createActionRegistry<TrayAction>();
  trayActions.register(createDogEarTrayAction(dogEarDeps));
  trayActions.register(createPinTrayAction(pinDeps));
  trayActions.register(createLockTrayAction(lockDeps));
  trayActions.register(createMoveToNotebookTrayAction(notebookActionDeps, changeNotebook));
  trayActions.register(createCopyToNotebookTrayAction(notebookActionDeps, changeNotebook));
  trayActions.register({
    id: "more",
    order: TRAY_ORDER.more,
    label: "More",
    icon: Ellipsis,
    run: ({ item, opener }) => quKiMenu.open({ source: "list", id: item.id }, opener),
  });
  trayActions.register({
    id: "delete",
    order: TRAY_ORDER.delete,
    label: "Delete",
    icon: Trash2,
    danger: true,
    changesList: true,
    disabled: (item) => item.marks.lockedAt !== undefined,
    run: async ({ item }) => {
      await deleteQuKi(item.id);
    },
  });

  const listView = createListView(store, viewElements.list, {
    onOpenQuKi: openQuKiInEditor,
    onUnfoldAll: unfoldAll,
    onReorderError: (error) => {
      console.error("The list could not be reordered:", error);
      recordFailure("list-reorder", error);
      showToast("Could not move the QuKi.", 2000);
    },
    onNewQuKi: startNewQuKi,
    onOpenSettings: () => navigator_.push("settings", { plain: true }),
    onOpenHelp: (opener) => aboutDialog.open(opener),
    trayActions,
    notebookTabs,
    beforeOpen: async () => {
      await runExpirySweep();
    },
    onBack: popView,
  });

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const slide = createSlideController({
    page: view.dom,
    host: view.dom.parentElement!,
    resolve: peekFlipTarget,
    flip,
    reducedMotion: () => reducedMotionQuery.matches,
  });

  const applyTextSize = (value: FontSize): void => {
    appSettings.setFontSize(value);
    view.dispatch({ effects: editorFontSize.reconfigure(editorFontSizeTheme(value)) });
  };
  attachTextZoom({
    view,
    host: view.dom.parentElement!,
    enabled: () => navigator_.current === "editor",
    current: () => appSettings.getFontSize(),
    commit: (size) => {
      applyTextSize(size);
      settingsView.refreshFontSize();
    },
    settled: (size) => showToast(`Text size: ${stepLabel(size)}`, 1200),
  });
  window.addEventListener("keydown", (event) => {
    const key = zoomKeyOf(event);
    if (!key || navigator_.current !== "editor") return;
    event.preventDefault();
    const size = applyZoomKey(appSettings.getFontSize(), key);
    applyTextSize(size);
    settingsView.refreshFontSize();
    showToast(`Text size: ${stepLabel(size)}`, 1200);
  });

  attachFlipGesture(view.dom.parentElement!, {
    startsOn: (target) => target instanceof Element && (view.dom.contains(target) || target.closest(".welcome") !== null),
    snapshot: () => {
      const { anchor, head } = view.state.selection.main;
      return { anchor, head };
    },
    hasSelection: () => !view.state.selection.main.empty,
    enabled: () => navigator_.current === "editor" && !flipping && !slide.busy(),
    onFlip: (direction, before) => void flip(direction, before),
    slide: {
      enabled: slide.enabled,
      begin: slide.begin,
      move: slide.move,
      release: (direction, commit, before) => void slide.release(direction, commit, before),
      cancel: slide.cancel,
    },
  });

  const settingsView = createSettingsView(viewElements.settings, {
    onBack: popView,
    onOpenTrash: () => {
      navigator_.push("trash");
      void trashView.open();
    },
    showToast,
    storage: setupApi
      ? {
          getCurrentPath: async () => {
            const state = await setupApi.getState();
            return { path: state.path ?? "Unknown", isAppStorage: state.isAppStorage };
          },
          onChangeLocation: changeStorageLocation,
        }
      : undefined,
    deleteOrphanedImages: {
      get: () => appSettings.getDeleteOrphanedImages(),
      set: (value) => appSettings.setDeleteOrphanedImages(value),
    },
    fontSize: {
      get: () => appSettings.getFontSize(),
      set: (value) => applyTextSize(value),
    },
    showWordCount: {
      get: () => appSettings.getShowWordCount(),
      set: (value) => {
        appSettings.setShowWordCount(value);
        statusStrip?.setShowWordCount(value);
      },
    },
    numbersAreTags: {
      get: () => appSettings.getNumbersAreTags(),
      set: (value) => {
        appSettings.setNumbersAreTags(value);
        view.dispatch({ effects: setNumbersAreTags.of(value) });
      },
    },
    newQuKiAfterAway: {
      get: () => appSettings.getNewQuKiAfterAway(),
      set: (value) => appSettings.setNewQuKiAfterAway(value),
    },
    codexMode: {
      get: () => appSettings.getCodexMode(),
      set: (value) => {
        appSettings.setCodexMode(value);
        store.setCodex(value);
        void store.refreshNotebooks().catch(() => []);
      },
    },
    listOrder: { get: () => store.getListOrder(), set: (value) => store.setListOrder(value) },
    onExport: exportQuKiLibrary,
    failureLog: getFailureLogView(),
    onReportProblem: openReportForm,
  });

  const trashView = createTrashView(store, viewElements.trash, {
    onBack: popView,
    showToast,
    confirm,
    getDeleteOrphanedImages: () => appSettings.getDeleteOrphanedImages(),
    getOpenEditorText: () => view.state.doc.toString(),
  });

  quKiListBtn.addEventListener("click", () => {
    rememberEditorScroll();
    backHistory.visitList();
    showList();
  });
  function openTagSearch(tag: string): void {
    rememberEditorScroll();
    backHistory.visitList();
    showList(tag);
  }
  newQuKiBtn.addEventListener("click", () => {
    void startNewQuKi();
  });
  // Pressing More must not take focus from the editor: losing it drops Android's keyboard.
  moreBtn.addEventListener("mousedown", (event) => event.preventDefault());
  moreBtn.addEventListener("click", () => {
    editModeWhenMenuOpened = editModeTracker?.isEditMode() ?? false;
    quKiMenu.open({ source: "editor", id: autoSave.currentId }, moreBtn);
  });
  sendBtn.addEventListener("click", () => {
    void sendCurrentQuKi();
  });

  // BEHAVIOR_SPEC.md §4/§5: "Keyboard shortcuts — Windows and Linux only.
  // Ctrl+T sends. Ctrl+N creates a new QuKi." window.electronPlatform is
  // only set inside the Electron wrapper (electron/src/preload.ts) - the
  // plain browser/PWA build has no way to override the browser's own
  // reserved Ctrl+T/Ctrl+N, so this is a no-op there, matching sendBtn's
  // own win32/linux gate above. A global keydown listener rather than a
  // CodeMirror keymap entry (indentDedentKeymap above) because these fire
  // regardless of whether the editor has focus, not just while editing.
  if (window.electronPlatform === "win32" || window.electronPlatform === "linux") {
    window.addEventListener("keydown", (event) => {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "t") {
        event.preventDefault();
        void sendCurrentQuKi();
      } else if (key === "n") {
        event.preventDefault();
        void startNewQuKi();
      }
    });
  }

  // BEHAVIOR_SPEC.md §8, Android only - same isAndroid gate already used
  // above for Send. Registered once for the life of the app, the same way
  // editModeTracker's Keyboard listeners above are never removed.
  if (isAndroid) {
    void onSharedTextReceived((text) => {
      void handleSharedText(text);
    });
  }

  // Page visibility covers every platform; on Android the native lifecycle
  // is listened to as well, and the tracker ignores the repeat.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") awayTracker.hidden();
    else onAppReturned();
  });
  if (isAndroid) {
    void CapacitorApp.addListener("pause", () => {
      void flushAutoSaveAndCaret();
      awayTracker.hidden();
    });
    void CapacitorApp.addListener("resume", () => onAppReturned());
  }

  goBackInApp = goBack;
  // Chromium can't fire Capacitor's backButton, so the e2e tests press Back through this.
  (window as unknown as { qukiSystemBack: () => Promise<void> }).qukiSystemBack = handleSystemBack;

  // Exposed for interactive debugging from the browser console while proving
  // the mechanism out — not part of the reveal engine itself.
  (window as unknown as { qukiView: EditorView; qukiPlainTextMode: typeof plainTextMode }).qukiView = view;
  (window as unknown as { qukiView: EditorView; qukiPlainTextMode: typeof plainTextMode }).qukiPlainTextMode = plainTextMode;
}

// A startup failure (OPFS unavailable in a private browsing window, an
// Electron IPC failure, a corrupted preferences file, etc.) used to become
// an unhandled promise rejection with no user-visible feedback at all - the
// app just looked broken (a blank window). init() itself is untouched here;
// this only makes its failure visible, reusing the same #save-status banner
// mechanism every other unexpected-error path in this file already shows.
void init().catch((error: unknown) => {
  console.error("QuKi startup failed unexpectedly:", error);
  recordFailure("startup", error);
  showSaveStatus("QuKi Notes could not start — an unexpected error occurred. Try reloading.");
});
