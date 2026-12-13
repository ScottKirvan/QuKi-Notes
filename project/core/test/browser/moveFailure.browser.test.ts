import { afterEach } from 'vitest';

import { OpfsBackend } from '../../src/opfsBackend.js';
import { describeMoveFailures } from '../moveFailureSuite.js';

const roots: string[] = [];

afterEach(async () => {
  const opfsRoot = await navigator.storage.getDirectory();
  for (const name of roots.splice(0)) await opfsRoot.removeEntry(name, { recursive: true }).catch(() => undefined);
});

describeMoveFailures('OPFS', async () => {
  const name = `opfs-movefail-${crypto.randomUUID()}`;
  roots.push(name);
  return new OpfsBackend(name);
});
