import { describe, expect, it } from "vitest";

import { AppSettingsStore, type AppSettingsStorage } from "./appSettings";

class FakeStorage implements AppSettingsStorage {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe("AppSettingsStore", () => {
  it("defaults deleteOrphanedImages to true when nothing has been stored (STORAGE_CONTRACT.md rule 13)", () => {
    const store = new AppSettingsStore(new FakeStorage());
    expect(store.getDeleteOrphanedImages()).toBe(true);
  });

  it("persists an explicit false and reads it back", () => {
    const storage = new FakeStorage();
    const store = new AppSettingsStore(storage);
    store.setDeleteOrphanedImages(false);
    expect(store.getDeleteOrphanedImages()).toBe(false);
  });

  it("persists across separate AppSettingsStore instances sharing the same storage", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setDeleteOrphanedImages(false);
    expect(new AppSettingsStore(storage).getDeleteOrphanedImages()).toBe(false);
  });

  it("can be flipped back to true after having been set false", () => {
    const storage = new FakeStorage();
    const store = new AppSettingsStore(storage);
    store.setDeleteOrphanedImages(false);
    store.setDeleteOrphanedImages(true);
    expect(store.getDeleteOrphanedImages()).toBe(true);
  });

  it("falls back to the default when the underlying storage throws on read", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string {
        throw new Error("boom");
      },
      setItem(): void {},
    };
    expect(new AppSettingsStore(throwing).getDeleteOrphanedImages()).toBe(true);
  });

  it("does not throw when the underlying storage throws on write", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string | null {
        return null;
      },
      setItem(): void {
        throw new Error("boom");
      },
    };
    expect(() => new AppSettingsStore(throwing).setDeleteOrphanedImages(false)).not.toThrow();
  });
});

describe("AppSettingsStore new QuKi after being away", () => {
  it("defaults to 2 minutes when nothing has been stored", () => {
    expect(new AppSettingsStore(new FakeStorage()).getNewQuKiAfterAway()).toBe(2);
  });

  it("persists a chosen time, and Off, across instances", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setNewQuKiAfterAway(15);
    expect(new AppSettingsStore(storage).getNewQuKiAfterAway()).toBe(15);
    new AppSettingsStore(storage).setNewQuKiAfterAway(null);
    expect(new AppSettingsStore(storage).getNewQuKiAfterAway()).toBe(null);
  });

  it("falls back to 2 minutes when the underlying storage throws on read, and does not throw on write", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string {
        throw new Error("boom");
      },
      setItem(): void {
        throw new Error("boom");
      },
    };
    const store = new AppSettingsStore(throwing);
    expect(store.getNewQuKiAfterAway()).toBe(2);
    expect(() => store.setNewQuKiAfterAway(null)).not.toThrow();
  });
});

describe("AppSettingsStore numbers as tags", () => {
  it("is off when nothing has been stored", () => {
    expect(new AppSettingsStore(new FakeStorage()).getNumbersAreTags()).toBe(false);
  });

  it("persists being turned on and off across instances", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setNumbersAreTags(true);
    expect(new AppSettingsStore(storage).getNumbersAreTags()).toBe(true);
    new AppSettingsStore(storage).setNumbersAreTags(false);
    expect(new AppSettingsStore(storage).getNumbersAreTags()).toBe(false);
  });

  it("does not share its key with word count", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setNumbersAreTags(true);
    expect(new AppSettingsStore(storage).getShowWordCount()).toBe(false);
  });

  it("is off when the underlying storage throws, and does not throw on write", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string {
        throw new Error("boom");
      },
      setItem(): void {
        throw new Error("boom");
      },
    };
    const store = new AppSettingsStore(throwing);
    expect(store.getNumbersAreTags()).toBe(false);
    expect(() => store.setNumbersAreTags(true)).not.toThrow();
  });
});

describe("AppSettingsStore word count", () => {
  it("is off when nothing has been stored", () => {
    expect(new AppSettingsStore(new FakeStorage()).getShowWordCount()).toBe(false);
  });

  it("persists being turned on and off across instances", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setShowWordCount(true);
    expect(new AppSettingsStore(storage).getShowWordCount()).toBe(true);
    new AppSettingsStore(storage).setShowWordCount(false);
    expect(new AppSettingsStore(storage).getShowWordCount()).toBe(false);
  });

  it("is off when the underlying storage throws on read, and does not throw on write", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string {
        throw new Error("boom");
      },
      setItem(): void {
        throw new Error("boom");
      },
    };
    const store = new AppSettingsStore(throwing);
    expect(store.getShowWordCount()).toBe(false);
    expect(() => store.setShowWordCount(true)).not.toThrow();
  });
});

describe("AppSettingsStore font size", () => {
  it("defaults to Normal when nothing has been stored", () => {
    expect(new AppSettingsStore(new FakeStorage()).getFontSize()).toBe("normal");
  });

  it("persists a chosen size across separate instances sharing the same storage", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setFontSize("extra-large");
    expect(new AppSettingsStore(storage).getFontSize()).toBe("extra-large");
  });

  it("persists the Teeny and Huge steps", () => {
    const storage = new FakeStorage();
    new AppSettingsStore(storage).setFontSize("teeny");
    expect(new AppSettingsStore(storage).getFontSize()).toBe("teeny");
    new AppSettingsStore(storage).setFontSize("huge");
    expect(new AppSettingsStore(storage).getFontSize()).toBe("huge");
  });

  it("does not disturb the orphaned-images setting", () => {
    const storage = new FakeStorage();
    const store = new AppSettingsStore(storage);
    store.setDeleteOrphanedImages(false);
    store.setFontSize("small");
    expect(store.getDeleteOrphanedImages()).toBe(false);
    expect(store.getFontSize()).toBe("small");
  });

  it("falls back to Normal when the underlying storage throws on read, and does not throw on write", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string {
        throw new Error("boom");
      },
      setItem(): void {
        throw new Error("boom");
      },
    };
    const store = new AppSettingsStore(throwing);
    expect(store.getFontSize()).toBe("normal");
    expect(() => store.setFontSize("large")).not.toThrow();
  });

  it("keeps Codex mode off until it is switched on, and remembers the choice", () => {
    const storage = new FakeStorage();
    expect(new AppSettingsStore(storage).getCodexMode()).toBe(false);
    new AppSettingsStore(storage).setCodexMode(true);
    expect(new AppSettingsStore(storage).getCodexMode()).toBe(true);
    new AppSettingsStore(storage).setCodexMode(false);
    expect(new AppSettingsStore(storage).getCodexMode()).toBe(false);
  });

  it("reads Codex mode as off when the storage throws", () => {
    const throwing: AppSettingsStorage = {
      getItem(): string {
        throw new Error("boom");
      },
      setItem(): void {
        throw new Error("boom");
      },
    };
    expect(new AppSettingsStore(throwing).getCodexMode()).toBe(false);
    expect(() => new AppSettingsStore(throwing).setCodexMode(true)).not.toThrow();
  });
});
