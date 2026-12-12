import type { BackDismissStack } from "../backDismissStack";

export interface LinkDialogRequest {
  mode: "insert" | "edit";
  text: string;
  address: string;
}

export type LinkDialogResult = { kind: "ok"; text: string; address: string } | { kind: "remove" } | null;

export type OpenLinkDialog = (request: LinkDialogRequest) => Promise<LinkDialogResult>;

/**
 * The Link / Edit link dialog (BEHAVIOR_SPEC.md §4, Insert). Resolves with the
 * text and address on OK, "remove" on Remove link (edit only), or null when
 * cancelled by Cancel, Escape, a tap outside or Android Back. OK stays disabled
 * until the address has something in it.
 */
export function createLinkDialog(container: HTMLElement, backDismiss?: BackDismissStack): OpenLinkDialog {
  return (request) =>
    new Promise<LinkDialogResult>((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "confirm-overlay link-overlay";
      const dialog = document.createElement("div");
      dialog.className = "confirm-dialog link-dialog";
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      dialog.setAttribute("aria-labelledby", "link-dialog-title");

      const heading = document.createElement("h2");
      heading.className = "confirm-title";
      heading.id = "link-dialog-title";
      heading.textContent = request.mode === "edit" ? "Edit link" : "Link";
      dialog.append(heading);

      const field = (label: string, input: HTMLInputElement): void => {
        const wrap = document.createElement("div");
        wrap.className = "report-field";
        const labelEl = document.createElement("label");
        labelEl.className = "report-label";
        const name = document.createElement("span");
        name.textContent = label;
        labelEl.append(name, input);
        wrap.append(labelEl);
        dialog.append(wrap);
      };
      const input = (className: string, value: string): HTMLInputElement => {
        const el = document.createElement("input");
        el.type = "text";
        el.className = `report-input ${className}`;
        el.value = value;
        el.autocomplete = "off";
        el.spellcheck = false;
        return el;
      };

      const textInput = input("link-text-input", request.text);
      textInput.autocapitalize = "off";
      const addressInput = input("link-address-input", request.address);
      addressInput.inputMode = "url";
      addressInput.autocapitalize = "off";
      addressInput.setAttribute("autocorrect", "off");
      addressInput.enterKeyHint = "done";
      field("Link text", textInput);
      field("Web address", addressInput);

      const actions = document.createElement("div");
      actions.className = "confirm-actions";
      const button = (className: string, label: string): HTMLButtonElement => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = className;
        el.textContent = label;
        return el;
      };
      const removeBtn = button("link-remove", "Remove link");
      removeBtn.hidden = request.mode !== "edit";
      const cancelBtn = button("link-cancel", "Cancel");
      const okBtn = button("link-ok", "OK");
      actions.append(removeBtn, cancelBtn, okBtn);
      dialog.append(actions);
      overlay.append(dialog);

      const syncOk = (): void => {
        okBtn.disabled = addressInput.value.trim() === "";
      };
      syncOk();
      addressInput.addEventListener("input", syncOk);

      const finish = (result: LinkDialogResult): void => {
        unregisterBack();
        document.removeEventListener("keydown", onKeyDown, true);
        overlay.remove();
        resolve(result);
      };
      const accept = (): void => {
        if (okBtn.disabled) return;
        finish({ kind: "ok", text: textInput.value, address: addressInput.value });
      };
      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        } else if (e.key === "Enter" && (e.target === textInput || e.target === addressInput)) {
          e.preventDefault();
          accept();
        } else if (e.key === "Tab") {
          const order = [textInput, addressInput, ...(removeBtn.hidden ? [] : [removeBtn]), cancelBtn, okBtn].filter((el) => !el.disabled);
          const at = order.indexOf(document.activeElement as HTMLInputElement);
          const next = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length];
          if (next !== undefined) {
            e.preventDefault();
            next.focus();
          }
        }
      };

      okBtn.addEventListener("click", accept);
      cancelBtn.addEventListener("click", () => finish(null));
      removeBtn.addEventListener("click", () => finish({ kind: "remove" }));
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) finish(null);
      });
      document.addEventListener("keydown", onKeyDown, true);
      const unregisterBack = backDismiss?.push(() => finish(null)) ?? ((): void => {});

      container.append(overlay);
      (request.text !== "" ? addressInput : textInput).focus();
    });
}
