import { NotFoundError } from "quki-core";

/** The stored offset, kept inside the text; no stored offset opens at the start. */
export function clampCaret(stored: number | undefined, textLength: number): number {
  if (stored === undefined || !Number.isFinite(stored) || stored < 0) return 0;
  return Math.min(Math.trunc(stored), textLength);
}

export interface CaretMemoryOptions {
  setCaret: (id: string, offset: number) => Promise<unknown>;
  getOffset: () => number;
  onError?: (error: unknown) => void;
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 1000;

/**
 * Saves the open QuKi's caret as its `caret` mark (STORAGE_CONTRACT.md rule
 * 24), debounced so typing doesn't write the sidecar on every keystroke, and
 * never when the offset equals what is already stored. The offset is read
 * when the write happens, not when the change was noted.
 */
export class CaretMemory {
  private id: string | null = null;
  private savedOffset = 0;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private readonly debounceMs: number;

  constructor(private readonly options: CaretMemoryOptions) {
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  }

  /** The editor now shows this QuKi (null: a QuKi not saved yet), whose stored caret is `storedOffset`. */
  setQuKi(id: string | null, storedOffset: number): void {
    this.cancelTimer();
    this.id = id;
    this.savedOffset = storedOffset;
    this.dirty = false;
  }

  /** The QuKi on screen got its id (its first save). A caret moved before that still gets written. */
  adoptId(id: string): void {
    if (this.id === id) return;
    this.id = id;
    this.savedOffset = 0;
    if (this.dirty) this.schedule();
  }

  get currentId(): string | null {
    return this.id;
  }

  noteChange(): void {
    this.dirty = true;
    this.schedule();
  }

  /** Writes a pending caret now. Resolves once it has been written (or failed, which is reported, not thrown). */
  flush(): Promise<void> {
    this.cancelTimer();
    this.writing = this.writing.then(() => this.write());
    return this.writing;
  }

  private schedule(): void {
    if (this.id === null) return;
    this.cancelTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  private cancelTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private async write(): Promise<void> {
    const id = this.id;
    if (id === null || !this.dirty) return;
    const offset = this.options.getOffset();
    if (offset === this.savedOffset) {
      this.dirty = false;
      return;
    }
    try {
      await this.options.setCaret(id, offset);
    } catch (error) {
      if (error instanceof NotFoundError) {
        if (this.id === id) this.dirty = false;
        return;
      }
      this.options.onError?.(error);
      return;
    }
    if (this.id !== id) return;
    this.savedOffset = offset;
    if (this.options.getOffset() === offset) this.dirty = false;
  }
}
