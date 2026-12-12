import { describeWriteImage } from './writeImageSuite.js';
import { NodeFsBackend } from '../src/node.js';
import { afterEach } from 'vitest';
import { cleanupTempDir, makeTempQuKiDir } from './helpers.js';

const dirs: string[] = [];

afterEach(async () => {
  for (const d of dirs.splice(0)) await cleanupTempDir(d);
});

describeWriteImage('Node', async () => {
  const dir = await makeTempQuKiDir();
  dirs.push(dir);
  return new NodeFsBackend(dir);
});
