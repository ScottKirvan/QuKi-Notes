import type { FolderFiles } from "./folderImport";

/**
 * Renderer-side type for Codex mode's "Import a folder" IPC bridge (see
 * project/electron/src/main.ts and preload.ts for the main-process half).
 * Kept independent of that package's own types, as electronExportApi.ts is.
 */
export interface ElectronNotebookApi {
  /** Opens the native folder picker and reads that folder's QuKi files. Resolves to null if the dialog was cancelled. */
  pickFolder(): Promise<FolderFiles | null>;
}

declare global {
  interface Window {
    /** Present only inside the Electron wrapper (see preload.ts). */
    electronNotebookAPI?: ElectronNotebookApi;
  }
}
