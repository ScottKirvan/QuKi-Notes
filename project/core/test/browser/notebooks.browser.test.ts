import { afterEach } from 'vitest';

import { OpfsBackend } from '../../src/opfsBackend.js';
import { describeNotebooks } from '../notebooksSuite.js';

const roots: string[] = [];

afterEach(async () => {
  const opfsRoot = await navigator.storage.getDirectory();
  for (const name of roots.splice(0)) await opfsRoot.removeEntry(name, { recursive: true }).catch(() => undefined);
});

describeNotebooks('OPFS', async () => {
  const name = `opfs-notebooks-${crypto.randomUUID()}`;
  roots.push(name);
  return new OpfsBackend(name);
});
