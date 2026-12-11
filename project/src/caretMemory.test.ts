import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { NotFoundError } from "quki-core";

import { CaretMemory, clampCaret } from "./caretMemory";

describe("clampCaret", () => {
  it("opens at the start with nothing stored", () => {
    expect(clampCaret(undefined, 10)).toBe(0);
  });
  it("keeps an offset inside the text", () => {
    expect(clampCaret(4, 10)).toBe(4);
    expect(clampCaret(10, 10)).toBe(10);
  });
  it("clamps an offset past the end of a shorter text", () => {
    expect(clampCaret(50, 10)).toBe(10);
    expect(clampCaret(5, 0)).toBe(0);
  });
  it("treats a bad offset as the start", () => {
    expect(clampCaret(-3, 10)).toBe(0);
    expect(clampCaret(Number.NaN, 10)).toBe(0);
  });
});

describe("CaretMemory", () => {
  let offset = 0;
  let setCaret: Mock<(id: string, offset: number) => Promise<unknown>>;
  let onError: Mock<(error: unknown) => void>;
  let memory: CaretMemory;

  beforeEach(() => {
    vi.useFakeTimers();
    offset = 0;
    setCaret = vi.fn(async (_id: string, _offset: number): Promise<unknown> => ({}));
    onError = vi.fn((_error: unknown) => {});
    memory = new CaretMemory({ setCaret, getOffset: () => offset, onError, debounceMs: 1000 });
  });
  afterEach(() => vi.useRealTimers());

  it("writes once after typing stops, not on every change", async () => {
    memory.setQuKi("a", 0);
    for (let i = 1; i <= 5; i++) {
      offset = i;
      memory.noteChange();
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(setCaret).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(setCaret).toHaveBeenCalledTimes(1);
    expect(setCaret).toHaveBeenCalledWith("a", 5);
  });

  it("flush writes at once and cancels the pending timer", async () => {
    memory.setQuKi("a", 0);
    offset = 7;
    memory.noteChange();
    await memory.flush();
    expect(setCaret).toHaveBeenCalledWith("a", 7);
    await vi.advanceTimersByTimeAsync(5000);
    expect(setCaret).toHaveBeenCalledTimes(1);
  });

  it("does not write an offset equal to the stored one", async () => {
    memory.setQuKi("a", 3);
    offset = 3;
    memory.noteChange();
    await memory.flush();
    expect(setCaret).not.toHaveBeenCalled();
  });

  it("does not write after switching to another QuKi without a change", async () => {
    memory.setQuKi("a", 0);
    offset = 4;
    memory.noteChange();
    memory.setQuKi("b", 2);
    await memory.flush();
    expect(setCaret).not.toHaveBeenCalled();
  });

  it("holds a caret moved in an unsaved QuKi until it has an id", async () => {
    memory.setQuKi(null, 0);
    offset = 6;
    memory.noteChange();
    await vi.advanceTimersByTimeAsync(5000);
    expect(setCaret).not.toHaveBeenCalled();
    memory.adoptId("new");
    await vi.advanceTimersByTimeAsync(1000);
    expect(setCaret).toHaveBeenCalledWith("new", 6);
  });

  it("reports a failed write and retries on the next flush", async () => {
    memory.setQuKi("a", 0);
    offset = 2;
    setCaret.mockRejectedValueOnce(new Error("disk"));
    memory.noteChange();
    await memory.flush();
    expect(onError).toHaveBeenCalledTimes(1);
    await memory.flush();
    expect(setCaret).toHaveBeenCalledTimes(2);
  });

  it("drops the write quietly when the QuKi is gone", async () => {
    memory.setQuKi("a", 0);
    offset = 2;
    setCaret.mockRejectedValueOnce(new NotFoundError("gone"));
    memory.noteChange();
    await memory.flush();
    expect(onError).not.toHaveBeenCalled();
    await memory.flush();
    expect(setCaret).toHaveBeenCalledTimes(1);
  });
});
