import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

import { isSameFile, serialQueue } from '../src/serialize.js';

const serverPath = fileURLToPath(new URL('../dist/server.js', import.meta.url));

describe('serialQueue', () => {
  it('runs overlapping tasks one at a time, in the order they were submitted', async () => {
    const run = serialQueue();
    const events: string[] = [];
    const task = (name: string, ms: number) => () =>
      new Promise<string>((resolve) => {
        events.push(`start ${name}`);
        setTimeout(() => {
          events.push(`end ${name}`);
          resolve(name);
        }, ms);
      });
    const results = await Promise.all([run(task('a', 30)), run(task('b', 1)), run(task('c', 10))]);
    expect(results).toEqual(['a', 'b', 'c']);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('a rejected task rejects its own caller and does not stall the queue', async () => {
    const run = serialQueue();
    const failing = run(() => Promise.reject(new Error('boom')));
    const next = run(() => Promise.resolve('after'));
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('after');
  });
});

describe('isSameFile', () => {
  it('compares real paths, so a symlink to the file counts as the file', async () => {
    const dir = await fsp.mkdtemp(path.join(tmpdir(), 'quki-mcp-link-'));
    try {
      const link = path.join(dir, 'quki-mcp');
      try {
        fs.symlinkSync(serverPath, link);
      } catch {
        return; // this machine may not allow creating symlinks
      }
      expect(isSameFile(link, serverPath)).toBe(true);
      expect(isSameFile(serverPath, serverPath)).toBe(true);
      expect(isSameFile(path.join(dir, 'other'), serverPath)).toBe(false);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });

  it('tolerates a path that does not exist', () => {
    expect(isSameFile('/no/such/file.js', '/no/such/file.js')).toBe(true);
    expect(isSameFile('/no/such/file.js', serverPath)).toBe(false);
  });
});

describe('quki-mcp started through a symlink', () => {
  it('starts and answers the MCP handshake', async () => {
    const dir = await fsp.mkdtemp(path.join(tmpdir(), 'quki-mcp-link-'));
    try {
      const link = path.join(dir, 'quki-mcp.js');
      try {
        fs.symlinkSync(serverPath, link);
      } catch {
        return; // this machine may not allow creating symlinks
      }
      const store = path.join(dir, 'store');
      await fsp.mkdir(store);
      const client = new Client({ name: 'test', version: '0' });
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [link, store] }));
      try {
        expect((await client.listTools()).tools.length).toBeGreaterThan(0);
      } finally {
        await client.close();
      }
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});
