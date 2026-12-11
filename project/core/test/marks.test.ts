import { afterEach } from 'vitest';

import { NodeFsBackend } from '../src/node.js';
import { cleanupTempDir, makeTempQuKiDir } from './helpers.js';
import { describeMarks } from './marksSuite.js';

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map(cleanupTempDir));
});

describeMarks('Node fs', async () => {
  const dir = await makeTempQuKiDir();
  dirs.push(dir);
  return new NodeFsBackend(dir);
});
