// Builds the Go commands once for each run of the browser tests. The configuration
// names this file as the global set-up, so it runs in the main process before the
// first worker, and what it returns runs there after the last one.
//
// Everything that the tests write for a server is in the folder of the commands. So
// what a worker left behind, because it was killed, can be found and removed here.

import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

export const repository = fileURLToPath(new URL("../../..", import.meta.url));

// The workers are other processes. They get the environment of the main one.
const folderVariable = "BROWSER_TEST_COMMANDS";

export function commandFolder(): string {
  const folder = process.env[folderVariable];
  if (folder === undefined) {
    throw new Error("The Go commands are not built: the global set-up did not run.");
  }
  return folder;
}

export default async function buildCommands(): Promise<() => Promise<void>> {
  const folder = await mkdtemp(join(tmpdir(), "stepwise-commands-"));
  try {
    // Go gets the environment as it is, so whoever starts the tests decides whether
    // it may load modules.
    await run("go", ["build", "-o", folder + sep, "./cmd/levelimport", "./cmd/stepwiseserver"], {
      cwd: repository,
    });
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error('The browser tests build the server, and the command "go" was not found.');
    }
    throw error;
  }
  process.env[folderVariable] = folder;

  return async () => {
    try {
      const left = await endProcessesOf(folder);
      if (left > 0) {
        throw new Error(`${left} process(es) of the tests still ran at the end and were ended.`);
      }
    } finally {
      // A process that was ended just now can still have written a file.
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  };
}

// Gives the number of processes that had to be ended. When it returns, they are gone.
async function endProcessesOf(folder: string): Promise<number> {
  // A worker that ends takes its server with it, and that can still be on its way out.
  const left = await processesAfter(1000, folder);
  for (const pid of left) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It has ended meanwhile.
    }
  }
  if (left.length > 0 && (await processesAfter(5000, folder)).length > 0) {
    throw new Error("A process of the tests cannot be ended.");
  }
  return left.length;
}

// Those that still run after a time, or none as soon as there is none.
async function processesAfter(milliseconds: number, folder: string): Promise<number[]> {
  const end = performance.now() + milliseconds;
  for (;;) {
    const found = await processesOf(folder);
    if (found.length === 0 || performance.now() > end) {
      return found;
    }
    await delay(20);
  }
}

// The folder has a name of its own in each run, so a process that was started with a
// program in it belongs to this run and to nobody else.
async function processesOf(folder: string): Promise<number[]> {
  const { stdout } = await run("ps", ["-A", "-ww", "-o", "pid=", "-o", "args="], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.split("\n").flatMap((line) => {
    const [, pid, program] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? [];
    return program?.startsWith(folder + sep) ? [Number(pid)] : [];
  });
}
