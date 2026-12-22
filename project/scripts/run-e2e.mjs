// Runs every web e2e file in e2e/ (`*.e2e.ts`), so a new test file needs no
// list to be registered in. Files that drive the Electron app (they use
// Playwright's `_electron`) are left to `npm run test:e2e:electron`.
//
// Flags:
//   --list           Print the selected files without running them.
//   --shard=i/n      Run 1-based shard i of n (round-robin over sorted files).
//   --jobs=k         Max concurrent test processes (default: min(4, CPUs), or E2E_JOBS).
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const e2eDir = fileURLToPath(new URL("../e2e/", import.meta.url));

const allFiles = readdirSync(e2eDir)
  .filter((name) => name.endsWith(".e2e.ts"))
  .filter((name) => !readFileSync(join(e2eDir, name), "utf8").includes("_electron"))
  .sort();

function parseFlag(prefix) {
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

const shardArg = parseFlag("--shard=");
let files = allFiles;
if (shardArg !== undefined) {
  const match = /^(\d+)\/(\d+)$/.exec(shardArg);
  if (!match) {
    console.error(`Invalid --shard=${shardArg} (expected i/n, e.g. 1/4)`);
    process.exit(2);
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index < 1 || index > total) {
    console.error(`Invalid --shard=${shardArg}: shard index must be 1..${total}`);
    process.exit(2);
  }
  files = allFiles.filter((_, idx) => idx % total === index - 1);
}

if (process.argv.includes("--list")) {
  for (const name of files) console.log(name);
  process.exit(0);
}

const jobsArg = parseFlag("--jobs=") ?? process.env.E2E_JOBS;
const cpuCount = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
const jobs = jobsArg !== undefined ? Math.max(1, Number(jobsArg) || 1) : Math.min(4, Math.max(1, cpuCount));

function runFile(name) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(e2eDir, name)], { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    child.on("close", (code) => {
      resolve({ name, ok: code === 0, output: Buffer.concat(chunks).toString("utf8") });
    });
  });
}

const queue = [...files];
const failed = [];

async function worker() {
  while (queue.length > 0) {
    const name = queue.shift();
    if (name === undefined) break;
    const res = await runFile(name);
    process.stdout.write(`\n=== ${res.name} (${res.ok ? "PASS" : "FAIL"})\n${res.output}`);
    if (!res.ok) failed.push(res.name);
  }
}

await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, () => worker()));

console.log(`\n${files.length - failed.length}/${files.length} e2e files passed (jobs=${jobs}${shardArg ? `, shard=${shardArg}` : ""}).`);
if (failed.length > 0) {
  console.log(`Failed: ${failed.join(", ")}`);
  process.exit(1);
}
