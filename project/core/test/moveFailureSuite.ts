import { beforeEach, describe, expect, it } from 'vitest';

import { QuKiStore, type StorageBackend } from '../src/index.js';
import { failing, type FailableOp } from './failingBackend.js';

async function snapshot(backend: StorageBackend, paths: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const p of paths) out[p] = (await backend.exists(p)) ? await backend.readText(p) : null;
  return out;
}

const PATHS = [
  'a.md',
  '.meta/a.json',
  '.trash/a.md',
  '.trash/.meta/a.json',
  'Work/a.md',
  'Work/.meta/a.json',
];

/** Each cross-file move, with one chosen step failing, leaves the folder exactly as it was (never half moved). */
export function describeMoveFailures(label: string, makeBackend: () => Promise<StorageBackend>): void {
  describe(`a failed move leaves a consistent folder (${label})`, () => {
    let backend: StorageBackend;

    beforeEach(async () => {
      backend = await makeBackend();
      await backend.writeTextAtomic('Work/.quki/notebook.json', '{}');
    });

    const steps: Array<[string, FailableOp, RegExp]> = [
      ['the destination sidecar write fails', 'writeTextAtomic', /\.meta\/a\.json$/],
      ['the rename fails', 'rename', /\.md$/],
      ['removing the source sidecar fails', 'remove', /\.meta\/a\.json$/],
    ];

    async function seed(): Promise<void> {
      await backend.writeTextAtomic('a.md', 'body');
      await backend.writeTextAtomic('.meta/a.json', JSON.stringify({ createdAt: '2020-01-01T00:00:00.000Z', pinnedAt: '2021-01-01T00:00:00.000Z' }));
    }

    for (const [name, op, pattern] of steps) {
      it(`trash: ${name}`, async () => {
        await seed();
        const before = await snapshot(backend, PATHS);
        const target = op === 'writeTextAtomic' ? /^\.trash\/\.meta\/a\.json$/ : op === 'remove' ? /^\.meta\/a\.json$/ : pattern;
        const failingStore = new QuKiStore(failing(backend, op, target));
        await expect(failingStore.moveToTrash('a')).rejects.toThrow(/injected/);
        expect(await snapshot(backend, PATHS)).toEqual(before);
      });

      it(`restore: ${name}`, async () => {
        await backend.writeTextAtomic('.trash/a.md', 'body');
        await backend.writeTextAtomic(
          '.trash/.meta/a.json',
          JSON.stringify({ createdAt: '2020-01-01T00:00:00.000Z', pinnedAt: '2021-01-01T00:00:00.000Z', deletedAt: '2022-01-01T00:00:00.000Z', originalId: 'a' }),
        );
        const before = await snapshot(backend, PATHS);
        const target = op === 'writeTextAtomic' ? /^\.meta\/a\.json$/ : op === 'remove' ? /^\.trash\/\.meta\/a\.json$/ : pattern;
        const failingStore = new QuKiStore(failing(backend, op, target));
        await expect(failingStore.restore('a')).rejects.toThrow(/injected/);
        expect(await snapshot(backend, PATHS)).toEqual(before);
      });

      it(`move to another notebook: ${name}`, async () => {
        await seed();
        const before = await snapshot(backend, PATHS);
        const target = op === 'writeTextAtomic' ? /^Work\/\.meta\/a\.json$/ : op === 'remove' ? /^\.meta\/a\.json$/ : pattern;
        const failingStore = new QuKiStore(failing(backend, op, target));
        await expect(failingStore.moveToNotebook('a', '', 'Work')).rejects.toThrow(/injected/);
        expect(await snapshot(backend, PATHS)).toEqual(before);
      });
    }

    it('a successful move to Trash and back still carries the sidecar and notebook move keeps the marks', async () => {
      await seed();
      const store = new QuKiStore(backend);
      await store.moveToTrash('a');
      const trashed = JSON.parse((await backend.readText('.trash/.meta/a.json')) as string) as Record<string, unknown>;
      expect(trashed).toMatchObject({ pinnedAt: '2021-01-01T00:00:00.000Z', originalId: 'a' });
      expect(await backend.exists('.meta/a.json')).toBe(false);
      await store.restore('a');
      expect(await backend.exists('.trash/.meta/a.json')).toBe(false);
      await store.moveToNotebook('a', '', 'Work');
      expect(JSON.parse(await backend.readText('Work/.meta/a.json'))).toMatchObject({ createdAt: '2020-01-01T00:00:00.000Z' });
      expect(await backend.exists('.meta/a.json')).toBe(false);
    });

    it('moving between two spellings of one notebook folder is refused', async () => {
      await seed();
      const store = new QuKiStore(backend);
      await expect(store.moveToNotebook('a', 'Work', 'work')).rejects.toThrow(/already in that notebook/);
      await expect(store.copyToNotebook('a', 'Work', 'WORK')).rejects.toThrow(/already in that notebook/);
    });
  });
}
