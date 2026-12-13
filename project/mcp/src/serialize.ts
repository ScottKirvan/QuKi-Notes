import { realpathSync } from 'node:fs';
import * as path from 'node:path';

/** Returns a runner that executes the tasks it is given one at a time, in order; a failed task does not hold up the next. */
export function serialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

function realOrResolved(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/** True when both paths name the same file once symlinks are followed; a path that cannot be resolved is compared as given. */
export function isSameFile(a: string, b: string): boolean {
  return realOrResolved(a) === realOrResolved(b);
}
