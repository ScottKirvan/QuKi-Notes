import { BookCopy, FolderInput } from "lucide";
import { LockedError } from "quki-core";

import { notebookTitle } from "../notebookLogic";
import { notebookOfRef, type NotebookRouter } from "../notebookRouter";
import { recordFailure } from "../failureLog";
import { paintNotebookChip, type NotebookDialogs } from "./notebookDialogs";
import { PROPERTIES_ORDER, type PropertiesSection } from "./propertiesDialog";
import type { ShowToast } from "./toast";
import { TRAY_ORDER, type TrayAction } from "./trayActions";

export type NotebookChangeKind = "move" | "copy";

export interface NotebookActionDeps {
  router: NotebookRouter;
  dialogs: NotebookDialogs;
  showToast: ShowToast;
  /** Saves the editor if it holds this QuKi, so a move or copy takes the latest text. False stops it. */
  beforeChange: (ref: string) => Promise<boolean>;
  /** A QuKi moved: the editor follows it if it holds it. */
  afterMove: (oldRef: string, newRef: string) => Promise<void>;
}

const TITLES: Record<NotebookChangeKind, string> = { move: "Move to notebook", copy: "Copy to notebook" };

/**
 * Move to notebook and Copy to notebook (BEHAVIOR_SPEC.md section 5 "Notebooks"): pick one
 * of the other notebooks, do it, and say so in a snackbar with no undo. Resolves
 * to the QuKi's new ref after a move, its own ref after a copy, null when
 * nothing happened.
 */
export function createNotebookChange(deps: NotebookActionDeps): (ref: string, kind: NotebookChangeKind) => Promise<string | null> {
  return async (ref, kind) => {
    const others = deps.router.notebooks.filter((b) => b.id !== notebookOfRef(ref));
    if (others.length === 0) return null;
    const target = await deps.dialogs.pickNotebook({ title: TITLES[kind], notebooks: others });
    if (target === null) return null;
    if (!(await deps.beforeChange(ref))) return null;
    try {
      if (kind === "move") {
        const { id } = await deps.router.moveToNotebook(ref, target.id);
        await deps.afterMove(ref, id);
        deps.showToast(`Moved to ${target.label}.`, 2500);
        return id;
      }
      await deps.router.copyToNotebook(ref, target.id);
      deps.showToast(`Copied to ${target.label}.`, 2500);
      return ref;
    } catch (error) {
      if (error instanceof LockedError) {
        deps.showToast("A locked QuKi cannot be moved. Unlock it first.", 3500);
        return null;
      }
      console.error(`QuKi ${kind} to notebook failed unexpectedly:`, error);
      recordFailure(`${kind}-to-notebook`, error);
      deps.showToast(kind === "move" ? "Could not move the QuKi." : "Could not copy the QuKi.", 3000);
      return null;
    }
  };
}

const onlyWithCodex = (router: NotebookRouter) => (): boolean => !router.codexOn;

export function createMoveToNotebookTrayAction(deps: NotebookActionDeps, change: ReturnType<typeof createNotebookChange>): TrayAction {
  return {
    id: "move-to-notebook",
    order: TRAY_ORDER.moveToNotebook,
    label: "Move to notebook",
    icon: FolderInput,
    hidden: onlyWithCodex(deps.router),
    disabled: (item) => item.marks.lockedAt !== undefined || deps.router.notebooks.length < 2,
    changesList: true,
    run: async ({ item }) => {
      await change(item.id, "move");
    },
  };
}

export function createCopyToNotebookTrayAction(deps: NotebookActionDeps, change: ReturnType<typeof createNotebookChange>): TrayAction {
  return {
    id: "copy-to-notebook",
    order: TRAY_ORDER.copyToNotebook,
    label: "Copy to notebook",
    icon: BookCopy,
    hidden: onlyWithCodex(deps.router),
    disabled: () => deps.router.notebooks.length < 2,
    changesList: true,
    run: async ({ item }) => {
      await change(item.id, "copy");
    },
  };
}

/** The QuKi's notebook, with Move to notebook and Copy to notebook; there only with Codex mode on. */
export function createNotebookSection(deps: NotebookActionDeps, change: ReturnType<typeof createNotebookChange>): PropertiesSection {
  return {
    id: "notebook",
    order: PROPERTIES_ORDER.notebook,
    title: "Notebook",
    icon: FolderInput,
    render: ({ detail }) => {
      if (!deps.router.codexOn) return null;
      let ref = detail.id;
      const locked = detail.marks.lockedAt !== undefined;

      const wrap = document.createElement("div");
      wrap.className = "properties-notebook";
      const current = document.createElement("div");
      current.className = "properties-notebook-current";
      const chip = document.createElement("span");
      chip.className = "notebook-chip";
      const name = document.createElement("span");
      current.append(chip, name);
      const buttons = document.createElement("div");
      buttons.className = "properties-notebook-actions";
      const move = document.createElement("button");
      move.type = "button";
      move.className = "properties-notebook-move";
      move.textContent = TITLES.move;
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "properties-notebook-copy";
      copy.textContent = TITLES.copy;
      buttons.append(move, copy);
      wrap.append(current, buttons);

      function show(): void {
        const notebook = deps.router.notebooks.find((b) => b.id === notebookOfRef(ref));
        if (notebook) {
          paintNotebookChip(chip, notebook);
          name.textContent = notebookTitle(notebook);
        } else {
          chip.textContent = "";
          name.textContent = "";
        }
        const nowhere = deps.router.notebooks.length < 2;
        move.disabled = nowhere || locked;
        copy.disabled = nowhere;
        move.title = locked ? "A locked QuKi cannot be moved." : "";
      }
      move.addEventListener("click", () => {
        void change(ref, "move").then((moved) => {
          if (moved !== null) {
            ref = moved;
            show();
          }
        });
      });
      copy.addEventListener("click", () => void change(ref, "copy"));
      show();
      return wrap;
    },
  };
}
