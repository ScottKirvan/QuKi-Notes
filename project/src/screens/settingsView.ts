import { ArrowLeft } from "lucide";

import type { ListOrder } from "quki-core";
import { AWAY_CHOICES, parseAwayMinutes, serializeAwayMinutes, type AwayMinutes } from "../awayTimeout";
import { FONT_SIZES, fontSizePx, type FontSize } from "../fontSize";
import { stepBy, stepLabel } from "../textZoom";
import { setIconButton } from "./icons";
import type { FailureLogView } from "../failureLog";
import type { ShowToast } from "./toast";
import { recordFailure } from "../failureLog";

export interface StorageLocationInfo {
  path: string;
  isAppStorage: boolean;
}

export interface SettingsStorageCallbacks {
  /** Reads the current storage location fresh each time (main.ts's setup IPC is the source of truth, not a value cached at construction). */
  getCurrentPath: () => Promise<StorageLocationInfo>;
  /**
   * Reopens the setup screen in its cancelable mode and, if the user
   * actually changes the location, does whatever the app needs to do to
   * reflect that (BEHAVIOR_SPEC.md §3: "Returning from it refreshes the
   * QuKi list"). Resolves once that's all settled, whether or not the
   * user actually changed anything.
   */
  onChangeLocation: () => Promise<void>;
}

export interface DeleteOrphanedImagesCallbacks {
  get: () => boolean;
  set: (value: boolean) => void;
}

export interface FontSizeCallbacks {
  get: () => FontSize;
  set: (value: FontSize) => void;
}

export interface SettingsViewCallbacks {
  onBack: () => void;
  onOpenTrash: () => void;
  showToast: ShowToast;
  /**
   * Present only on Electron, where there's a real folder to show and
   * change. Absent entirely on the web build - per STORAGE_CONTRACT.md the
   * web app is OPFS-only with no folder picker and no storage-location
   * onboarding at all, so that build keeps showing the generic STORAGE_NOTE
   * below unchanged.
   */
  storage?: SettingsStorageCallbacks;
  /**
   * STORAGE_CONTRACT.md rule 13: "delete orphaned images" is a user-facing
   * setting, defaulting to delete. Present on every platform, unlike
   * `storage` above.
   */
  deleteOrphanedImages: DeleteOrphanedImagesCallbacks;
  /** The editor's text size; applied as soon as it changes. */
  fontSize: FontSizeCallbacks;
  /** Whether the editor shows its word and character count; applied as soon as it changes. */
  showWordCount: { get: () => boolean; set: (value: boolean) => void };
  numbersAreTags: { get: () => boolean; set: (value: boolean) => void };
  /** How long the app must be out of sight before coming back starts a new QuKi. */
  newQuKiAfterAway: { get: () => AwayMinutes; set: (value: AwayMinutes) => void };
  /** Codex mode (BEHAVIOR_SPEC.md section 7): the notebook tabs and Move/Copy to notebook. Kept on this device. */
  codexMode: { get: () => boolean; set: (value: boolean) => void };
  /** The list order of the current notebook (the main list with Codex mode off), kept in that folder's `.quki/` configuration rather than on this device. */
  listOrder: { get: () => Promise<ListOrder>; set: (value: ListOrder) => Promise<void> };
  /**
   * Settings -> Export (STORAGE_CONTRACT.md "The core API": "a single call
   * that produces the complete library... the backup story, and... also the
   * migration path"). Present on every platform, unlike `storage` above -
   * building the archive and delivering it is main.ts's job (a browser
   * download on web, a native Save As dialog on Electron, a write into the
   * current storage root on Android); this view only triggers it and shows
   * a generic failure toast if the returned promise rejects unexpectedly.
   */
  onExport: () => Promise<void>;
  /**
   * The local failure log (failureLog.ts), or null when the device gave the
   * app nowhere to keep one. It is read only when the user opens it here,
   * and nothing in this view sends it anywhere.
   */
  failureLog: FailureLogView | null;
  /** Opens the "Report a problem" form (screens/reportDialog.ts). */
  onReportProblem: () => void;
}

export interface SettingsView {
  element: HTMLElement;
  /** Shows the current Text size again, for a change made elsewhere (a pinch in the editor). */
  refreshFontSize: () => void;
}

/**
 * PROPOSAL: the web build's Storage section copy. The original app's
 * "current location" / "Change location" language doesn't apply there -
 * per STORAGE_CONTRACT.md, the web app is OPFS-only with no folder picker
 * and no storage-location onboarding at all. This wording is adapted, not
 * spec'd verbatim.
 */
const STORAGE_NOTE =
  "QuKis are stored in this browser, not in a folder you choose. Clearing this site's browser data will delete them.";

// Ported verbatim from lib/features/settings/settings_screen.dart's Storage
// ListTile, which switches title and (colour-coded) subtitle on isAppStorage
// rather than always showing a plain path.
//
// isAppStorage reflects the resolved storage path's actual guarantees
// (survives uninstall or not, visible outside the app or not), not which
// setup-screen card the user happened to click - see electron/src/main.ts's
// getState handler (always false: Electron has no private storage tier at
// all) and androidSetupApi.ts's isUnderPrivateStorage (true for any path
// inside the app's real private data directory, including one reached via
// Flutter migration rather than the "Use app storage" card). So the
// private/uninstall-removal copy below only ever renders where it's
// actually true.
const FILESYSTEM_STORAGE_TITLE = "Filesystem storage";
const APP_STORAGE_TITLE = "App storage (private)";
const APP_STORAGE_SUBTITLE = "Files will be removed on uninstall. Change location.";

const CODEX_HELP_URL = "https://www.scottkirvan.com/QuKi-Notes/user-guide/notebooks#turning-codex-mode-on-and-off";

export function createSettingsView(container: HTMLElement, callbacks: SettingsViewCallbacks): SettingsView {
  const storageSectionHtml = callbacks.storage
    ? `
      <section class="settings-section">
        <h2>Storage</h2>
        <div class="settings-row settings-row-stacked storage-status">
          <span class="storage-status-title"></span>
          <span class="storage-status-subtitle storage-location-value">…</span>
        </div>
        <button type="button" class="settings-row settings-link change-location-btn">
          <span>Change location</span>
        </button>
        <button type="button" class="settings-row settings-link export-btn">
          <span>Export</span>
        </button>
      </section>
    `
    : `
      <section class="settings-section">
        <h2>Storage</h2>
        <p class="settings-note">${STORAGE_NOTE}</p>
        <button type="button" class="settings-row settings-link export-btn">
          <span>Export</span>
        </button>
      </section>
    `;

  container.innerHTML = `
    <header class="view-header">
      <button type="button" class="back-btn"></button>
      <h1>Settings</h1>
    </header>
    <div class="settings-body">
      <section class="settings-section">
        <h2>Appearance</h2>
        <div class="settings-row">
          <span>Theme</span>
          <span class="settings-value">System</span>
        </div>
        <label class="settings-row">
          <span>Text size</span>
          <select class="settings-select font-size-select">
            ${FONT_SIZES.map((size) => `<option value="${size.id}">${size.label}</option>`).join("")}
          </select>
        </label>
        <div class="settings-row font-size-stepper" role="group" aria-label="Text size steps">
          <button type="button" class="font-size-step font-size-smaller" aria-label="Smaller text">A&minus;</button>
          <span class="font-size-readout" aria-live="polite"></span>
          <button type="button" class="font-size-step font-size-larger" aria-label="Larger text">A+</button>
        </div>
        <div class="font-size-preview" role="group" aria-label="Text size preview">
          <p class="font-size-preview-heading">A heading</p>
          <p class="font-size-preview-text">This is how your QuKis read at this size.</p>
          <p class="font-size-preview-item"><span class="font-size-preview-bullet" aria-hidden="true">&bull;</span>A list line, wrapped under its own text when it runs long enough to need a second row</p>
          <p class="font-size-preview-code"><code>const size = "this one";</code></p>
        </div>
        <label class="settings-row">
          <span>Word and character count</span>
          <input type="checkbox" class="word-count-toggle" />
        </label>
      </section>
      ${storageSectionHtml}
      <section class="settings-section">
        <h2>Notes</h2>
        <button type="button" class="settings-row settings-link trash-btn">
          <span>Trash</span>
        </button>
        <label class="settings-row">
          <span>Delete orphaned images</span>
          <input type="checkbox" class="delete-orphaned-images-toggle" />
        </label>
        <label class="settings-row">
          <span>Treat numbers like #2026 as tags</span>
          <input type="checkbox" class="numbers-are-tags-toggle" />
        </label>
        <p class="settings-note numbers-are-tags-note">A #tag in a QuKi is drawn as a tag and opens the QuKi list's search when tapped. With this on, #2026 is a tag too; with it off, only a # followed by a word is.</p>
        <label class="settings-row">
          <span>New QuKi after being away</span>
          <select class="settings-select away-select">
            ${AWAY_CHOICES.map((c) => `<option value="${serializeAwayMinutes(c.minutes)}">${c.label}</option>`).join("")}
          </select>
        </label>
        <label class="settings-row">
          <span>List order</span>
          <select class="settings-select list-order-select">
            <option value="newest">Newest first</option>
            <option value="manual">Manual</option>
          </select>
        </label>
      </section>
      <section class="settings-section">
        <h2>Codex mode</h2>
        <label class="settings-row">
          <span>Codex mode</span>
          <input type="checkbox" class="codex-mode-toggle" />
        </label>
        <p class="settings-note codex-mode-note">
          Group your QuKis into notebooks, each with its own tab along the top of the QuKi list, and move or copy a QuKi between them.
          With it off, the list shows every QuKi from every notebook, and nothing is hidden or deleted.
          <a class="codex-mode-help" href="${CODEX_HELP_URL}" target="_blank" rel="noopener noreferrer">Learn more</a>
        </p>
      </section>
      <section class="settings-section">
        <h2>Diagnostics</h2>
        ${
          callbacks.failureLog
            ? `<button type="button" class="settings-row settings-link failure-log-btn" aria-expanded="false">
          <span>Failure log</span>
        </button>
        <div class="failure-log-panel" hidden>
          <p class="settings-note">Errors and failed saves are recorded here, on this device only. Nothing is sent unless you tick it in a problem report and see it there. It holds no QuKi text or file names.</p>
          <pre class="failure-log-text" tabindex="0"></pre>
          <button type="button" class="settings-row settings-link failure-log-copy-btn"><span>Copy</span></button>
          <button type="button" class="settings-row settings-link failure-log-clear-btn"><span>Clear</span></button>
        </div>`
            : ""
        }
        <button type="button" class="settings-row settings-link report-problem-btn">
          <span>Report a problem</span>
        </button>
      </section>
      <section class="settings-section">
        <h2>About</h2>
        <div class="settings-row">
          <span>QuKi Notes</span>
        </div>
        <button type="button" class="settings-row settings-link version-btn">
          <span>Version</span>
          <span class="settings-value">${__APP_VERSION__}</span>
        </button>
      </section>
    </div>
  `;

  const backBtn = container.querySelector<HTMLButtonElement>(".back-btn")!;
  setIconButton(backBtn, ArrowLeft, "Back");
  const trashBtn = container.querySelector<HTMLButtonElement>(".trash-btn")!;
  const versionBtn = container.querySelector<HTMLButtonElement>(".version-btn")!;

  backBtn.addEventListener("click", () => callbacks.onBack());
  trashBtn.addEventListener("click", () => callbacks.onOpenTrash());

  const deleteOrphanedImagesToggle = container.querySelector<HTMLInputElement>(".delete-orphaned-images-toggle")!;
  deleteOrphanedImagesToggle.checked = callbacks.deleteOrphanedImages.get();
  deleteOrphanedImagesToggle.addEventListener("change", () => {
    callbacks.deleteOrphanedImages.set(deleteOrphanedImagesToggle.checked);
  });

  const fontSizeSelect = container.querySelector<HTMLSelectElement>(".font-size-select")!;
  const smallerBtn = container.querySelector<HTMLButtonElement>(".font-size-smaller")!;
  const largerBtn = container.querySelector<HTMLButtonElement>(".font-size-larger")!;
  const readout = container.querySelector<HTMLElement>(".font-size-readout")!;
  const preview = container.querySelector<HTMLElement>(".font-size-preview")!;
  const showFontSize = (size: FontSize): void => {
    fontSizeSelect.value = size;
    readout.textContent = `${stepLabel(size)} (${fontSizePx(size)}px)`;
    preview.style.fontSize = `${fontSizePx(size)}px`;
    smallerBtn.disabled = stepBy(size, -1) === size;
    largerBtn.disabled = stepBy(size, 1) === size;
  };
  const chooseFontSize = (size: FontSize): void => {
    callbacks.fontSize.set(size);
    showFontSize(size);
  };
  showFontSize(callbacks.fontSize.get());
  fontSizeSelect.addEventListener("change", () => chooseFontSize(fontSizeSelect.value as FontSize));
  smallerBtn.addEventListener("click", () => chooseFontSize(stepBy(callbacks.fontSize.get(), -1)));
  largerBtn.addEventListener("click", () => chooseFontSize(stepBy(callbacks.fontSize.get(), 1)));

  const wordCountToggle = container.querySelector<HTMLInputElement>(".word-count-toggle")!;
  wordCountToggle.checked = callbacks.showWordCount.get();
  wordCountToggle.addEventListener("change", () => {
    callbacks.showWordCount.set(wordCountToggle.checked);
  });

  const numbersAreTagsToggle = container.querySelector<HTMLInputElement>(".numbers-are-tags-toggle")!;
  numbersAreTagsToggle.checked = callbacks.numbersAreTags.get();
  numbersAreTagsToggle.addEventListener("change", () => {
    callbacks.numbersAreTags.set(numbersAreTagsToggle.checked);
  });

  const codexModeToggle = container.querySelector<HTMLInputElement>(".codex-mode-toggle")!;
  codexModeToggle.checked = callbacks.codexMode.get();
  codexModeToggle.addEventListener("change", () => {
    callbacks.codexMode.set(codexModeToggle.checked);
    loadListOrder();
  });

  const awaySelect = container.querySelector<HTMLSelectElement>(".away-select")!;
  awaySelect.value = serializeAwayMinutes(callbacks.newQuKiAfterAway.get());
  awaySelect.addEventListener("change", () => {
    callbacks.newQuKiAfterAway.set(parseAwayMinutes(awaySelect.value));
  });

  const listOrderSelect = container.querySelector<HTMLSelectElement>(".list-order-select")!;
  const loadListOrder = (): void => {
    void callbacks.listOrder.get().then(
      (order) => {
        listOrderSelect.value = order;
      },
      () => {
        listOrderSelect.value = "newest";
      },
    );
  };
  listOrderSelect.addEventListener("change", () => {
    const chosen: ListOrder = listOrderSelect.value === "manual" ? "manual" : "newest";
    void callbacks.listOrder.set(chosen).catch((error: unknown) => {
      console.error("QuKi list order could not be saved:", error);
      recordFailure("list-order-save", error);
      callbacks.showToast("Could not change the list order.", 3000);
      loadListOrder();
    });
  });
  loadListOrder();
  new MutationObserver(() => {
    if (!container.hidden) loadListOrder();
  }).observe(container, { attributes: true, attributeFilter: ["hidden"] });

  if (callbacks.storage) {
    const storage = callbacks.storage;
    const statusTitleEl = container.querySelector<HTMLElement>(".storage-status-title")!;
    const locationValueEl = container.querySelector<HTMLElement>(".storage-location-value")!;
    const changeLocationBtn = container.querySelector<HTMLButtonElement>(".change-location-btn")!;

    const refreshLocation = (): void => {
      void storage.getCurrentPath().then(
        ({ path, isAppStorage }) => {
          statusTitleEl.textContent = isAppStorage ? APP_STORAGE_TITLE : FILESYSTEM_STORAGE_TITLE;
          locationValueEl.textContent = isAppStorage ? APP_STORAGE_SUBTITLE : path;
          locationValueEl.classList.toggle("storage-status-warning", isAppStorage);
        },
        () => {
          statusTitleEl.textContent = FILESYSTEM_STORAGE_TITLE;
          locationValueEl.textContent = "Unknown";
          locationValueEl.classList.remove("storage-status-warning");
        },
      );
    };
    refreshLocation();

    changeLocationBtn.addEventListener("click", () => {
      void (async () => {
        changeLocationBtn.disabled = true;
        try {
          await storage.onChangeLocation();
        } finally {
          changeLocationBtn.disabled = false;
        }
        refreshLocation();
      })();
    });
  }

  const failureLog = callbacks.failureLog;
  if (failureLog) {
    const toggleBtn = container.querySelector<HTMLButtonElement>(".failure-log-btn")!;
    const panel = container.querySelector<HTMLElement>(".failure-log-panel")!;
    const textEl = container.querySelector<HTMLElement>(".failure-log-text")!;
    const loadLog = async (): Promise<void> => {
      try {
        textEl.textContent = await failureLog.readText();
      } catch {
        textEl.textContent = "The failure log could not be read.";
      }
    };
    const setOpen = (open: boolean): void => {
      panel.hidden = !open;
      toggleBtn.setAttribute("aria-expanded", String(open));
      if (open) void loadLog();
    };
    toggleBtn.addEventListener("click", () => setOpen(panel.hidden !== false));
    // The log is read when the user opens it, never in the background: leaving
    // Settings closes it, so coming back shows nothing stale.
    new MutationObserver(() => {
      if (container.hidden && !panel.hidden) setOpen(false);
    }).observe(container, { attributes: true, attributeFilter: ["hidden"] });
    container.querySelector(".failure-log-copy-btn")!.addEventListener("click", () => {
      void (async () => {
        try {
          await navigator.clipboard.writeText(textEl.textContent ?? "");
          callbacks.showToast("Copied to clipboard.", 2000);
        } catch {
          callbacks.showToast("Could not copy the failure log.", 3000);
        }
      })();
    });
    container.querySelector(".failure-log-clear-btn")!.addEventListener("click", () => {
      void (async () => {
        try {
          await failureLog.clear();
          callbacks.showToast("Failure log cleared.", 2000);
        } catch {
          callbacks.showToast("Could not clear the failure log.", 3000);
        }
        await loadLog();
      })();
    });
  }

  container.querySelector(".report-problem-btn")!.addEventListener("click", () => callbacks.onReportProblem());

  const exportBtn = container.querySelector<HTMLButtonElement>(".export-btn")!;
  exportBtn.addEventListener("click", () => {
    void (async () => {
      exportBtn.disabled = true;
      try {
        await callbacks.onExport();
      } catch (error) {
        console.error("QuKi export failed unexpectedly:", error);
        recordFailure("export", error);
        callbacks.showToast("Export failed — unexpected error.", 4000);
      } finally {
        exportBtn.disabled = false;
      }
    })();
  });

  // BEHAVIOR_SPEC.md §7: "Tapping copies the version string to the
  // clipboard and confirms with 'Copied to clipboard.'" (the same copy
  // used by the Help dialog's version tap, which is out of scope here).
  versionBtn.addEventListener("click", () => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(__APP_VERSION__);
        callbacks.showToast("Copied to clipboard.", 2000);
      } catch (error) {
        console.error("QuKi version copy-to-clipboard failed:", error);
      }
    })();
  });

  return { element: container, refreshFontSize: () => showFontSize(callbacks.fontSize.get()) };
}
