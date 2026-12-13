import type { StorageBackend } from '../src/index.js';

export type FailableOp = 'writeTextAtomic' | 'rename' | 'remove';

/** Wraps a backend so every call of `op` whose first path matches `pathPattern` throws, as a full or read-only disk would. */
export function failing(backend: StorageBackend, op: FailableOp, pathPattern: RegExp): StorageBackend {
  return new Proxy(backend, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (prop !== op || typeof value !== 'function') return typeof value === 'function' ? value.bind(target) : value;
      return (path: string, ...rest: unknown[]) => {
        if (pathPattern.test(path)) return Promise.reject(new Error(`injected ${op} failure: ${path}`));
        return (value as (...a: unknown[]) => unknown).call(target, path, ...rest);
      };
    },
  });
}
