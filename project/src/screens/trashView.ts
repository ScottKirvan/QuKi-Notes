import { ArrowLeft, Trash2 } from "lucide";
import type { DeleteOptions, TrashedQuKiSummary } from "quki-core";

import type { RoutedStore } from "../notebookRouter";

import { readRowPreview } from "../preview";
import { formatRelativeTime } from "../relativeTime";
import type { Confirm } from "./confirmDialog";
import { createIcon, setIconButton } from "./icons";
import { attachSwipeToDelete } from "./swipeToDelete";
import type { ShowToast } from "./toast";
import { recordFailure } from "../failureLog";

export interface TrashViewCallbacks {
  onBack: () => void;
  showToast: ShowToast;
  confirm: Confirm;
  /** STORAGE_CONTRACT.md rule 13's user-facing "delete orphaned images" setting. */
  getDeleteOrphanedImages: () => boolean;
  /**
   * The open editor's current text, saved or not. STORAGE_CONTRACT.md rule
   * 13: an image it links is referenced, so orphan cleanup must keep it.
   */
  getOpenEditorText: () => string;
}

export interface TrashView {
  element: HTMLElement;
  /** BEHAVIOR_SPEC.md §6: "Refreshes on open." */
  open: () => Promise<void>;
}

/**
 * Runs a Trash action (restore, permanent delete, empty) and, on rejection,
 * surfaces `failureMessage` via the same toast every other one-off action
 * result in this app already uses (main.ts's handleSharedText/deleteQuKi),
 * rather than letting the rejection become an unhandled promise rejection
 * with nothing shown to the user at all. STORAGE_CONTRACT.md rule 18: "a
 * failed save is surfaced, not just logged" - these are writes/deletes, not
 * saves, but the same requirement applies. Returns the action's own result
 * on success, or `null` on failure - callers that need to inspect what the
 * action actually did (e.g. restore()'s `{renamed}`) can, and a bare success/
 * failure check (permanentlyDelete, emptyTrash) just checks for `null`.
 */
export async function performTrashAction<T>(action: () => Promise<T>, showToast: ShowToast, failureMessage: string): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    console.error(`QuKi trash action failed: ${failureMessage}`, error);
    recordFailure("trash-action", error);
    showToast(failureMessage, 4000);
    return null;
  }
}

/**
 * PROPOSAL: the permanent-delete confirmation copy ("Delete forever?" /
 * "This permanently deletes the QuKi. This can't be undone.") is not given
 * verbatim anywhere in the spec - only "Restore note?" is. This is a
 * reasonable placeholder, not settled copy.
 *
 * PROPOSAL: "Empty Trash" also gets a confirmation, on the same reasoning
 * as permanent single delete - it's irreversible and bulk. The spec is
 * silent on whether this one needs a confirmation at all.
 */
export function createTrashView(store: RoutedStore, container: HTMLElement, callbacks: TrashViewCallbacks): TrashView {
  container.innerHTML = `
    <header class="view-header">
      <button type="button" class="back-btn"></button>
      <h1>Trash</h1>
      <div class="view-actions">
        <button type="button" class="empty-trash-btn">Empty Trash</button>
      </div>
    </header>
    <div class="list-body"></div>
  `;

  const backBtn = container.querySelector<HTMLButtonElement>(".back-btn")!;
  const emptyTrashBtn = container.querySelector<HTMLButtonElement>(".empty-trash-btn")!;
  const listBody = container.querySelector<HTMLDivElement>(".list-body")!;

  setIconButton(backBtn, ArrowLeft, "Back to Settings");

  function imageCleanupOptions(): DeleteOptions {
    return {
      deleteOrphanedImages: callbacks.getDeleteOrphanedImages(),
      keepImagesReferencedBy: [callbacks.getOpenEditorText()],
    };
  }

  async function refresh(): Promise<void> {
    // Trash is where a user goes to reason about deleted/cleaned-up state,
    // and every entry point here (opening Trash, restoring, permanently
    // deleting, emptying) already calls this - so this is also where a full
    // media/ sweep runs for images an active/trashed QuKi never referenced
    // in the first place (e.g. pasted into a new QuKi that was cleared
    // before its first save), which the candidate-based cleanup below
    // can never catch on its own. Gated on the same setting as the rest of
    // orphan cleanup (rule 13).
    const cleanup = imageCleanupOptions();
    if (cleanup.deleteOrphanedImages) {
      await store.sweepOrphanedImages(cleanup).catch((error: unknown) => {
        console.error("QuKi orphaned-image sweep (Trash refresh) failed unexpectedly:", error);
        recordFailure("orphaned-image-sweep-trash-refresh", error);
      });
    }
    let items: TrashedQuKiSummary[];
    try {
      items = await store.listTrash();
    } catch (error) {
      console.error("QuKi Trash load failed unexpectedly");
      recordFailure("trash-load", error);
      const failed = document.createElement("p");
      failed.className = "empty-state list-load-error";
      failed.setAttribute("role", "alert");
      failed.textContent = "Could not load Trash.";
      listBody.replaceChildren(failed);
      return;
    }
    render(items);
  }

  function render(items: TrashedQuKiSummary[]): void {
    listBody.innerHTML = "";
    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No notes in Trash.";
      listBody.appendChild(empty);
      return;
    }
    for (const item of items) listBody.appendChild(renderRow(item));
  }

  function renderRow(item: TrashedQuKiSummary): HTMLElement {
    const row = document.createElement("div");
    row.className = "list-row";

    const swipeBg = document.createElement("div");
    swipeBg.className = "list-row-swipe-bg";
    swipeBg.setAttribute("aria-hidden", "true");
    swipeBg.append(createIcon(Trash2, 20));

    const content = document.createElement("div");
    content.className = "list-row-content";
    content.setAttribute("role", "button");
    content.tabIndex = 0;

    const main = document.createElement("div");
    main.className = "list-row-main";

    const preview = document.createElement("div");
    preview.className = "list-row-preview";
    preview.textContent = "…";

    const time = document.createElement("div");
    time.className = "list-row-time";
    time.textContent = formatRelativeTime(item.modifiedAt);

    main.append(preview, time);
    content.append(main);
    row.append(swipeBg, content);

    void readRowPreview(() => store.readTrash(item.id), "trash-preview-read").then((result) => {
      preview.textContent = result.text;
      if (result.unreadable) {
        preview.classList.add("list-row-preview-unreadable");
        content.dataset.state = "unreadable";
      }
    });

    const restore = async (): Promise<void> => {
      const confirmed = await callbacks.confirm({
        title: "Restore note?",
        confirmLabel: "Restore",
        cancelLabel: "Cancel",
      });
      if (!confirmed) return;
      const result = await performTrashAction(
        () => store.restore(item.id),
        callbacks.showToast,
        "Could not restore — an unexpected error occurred.",
      );
      if (result?.renamed) {
        callbacks.showToast("Restored as a new QuKi - the original name was already in use.", 4000);
      }
      await refresh();
      if (result) callbacks.onBack();
    };

    content.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        void restore();
      }
    });

    // BEHAVIOR_SPEC.md §6: "Swipe → confirmation, then permanent deletion"
    // - unlike the list, the swipe alone doesn't delete; it leads to the
    // same confirmation the row's permanent-delete affordance always used.
    // Declining re-renders the list, which puts the row back since nothing
    // was actually deleted.
    attachSwipeToDelete(content, {
      onTap: () => void restore(),
      onCommit: () => {
        void (async () => {
          const confirmed = await callbacks.confirm({
            title: "Delete forever?",
            message: "This permanently deletes the QuKi. This can't be undone.",
            confirmLabel: "Delete",
            cancelLabel: "Cancel",
            danger: true,
          });
          if (!confirmed) {
            await refresh();
            return;
          }
          await performTrashAction(
            () => store.permanentlyDelete(item.id, imageCleanupOptions()),
            callbacks.showToast,
            "Could not delete — an unexpected error occurred.",
          );
          await refresh();
        })();
      },
    });

    return row;
  }

  backBtn.addEventListener("click", () => callbacks.onBack());
  emptyTrashBtn.addEventListener("click", () => {
    void (async () => {
      const confirmed = await callbacks.confirm({
        title: "Empty Trash?",
        message: "This permanently deletes everything in Trash. This can't be undone.",
        confirmLabel: "Empty Trash",
        cancelLabel: "Cancel",
        danger: true,
      });
      if (!confirmed) return;
      await performTrashAction(
        () => store.emptyTrash(imageCleanupOptions()),
        callbacks.showToast,
        "Could not empty Trash — an unexpected error occurred.",
      );
      await refresh();
    })();
  });

  return {
    element: container,
    open: refresh,
  };
}
