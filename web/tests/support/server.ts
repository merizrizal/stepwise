// A real Stepwise server for a test. Each worker keeps a port and a preview server
// that sends /api/v1 and /healthz to it. Each test gets a new process and a new
// database, so that its limits are full and its rows are its own.
//
// Nothing stays behind: the end of a test stops the server and removes its files, the
// end of a worker does it for a test that never came to its end, and the end of the
// run (build-commands.ts) for a worker that was killed.

import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { mergeTests } from "@playwright/test";
import { commandFolder, repository } from "./build-commands.ts";
import { type Preview, startPreview } from "./preview.ts";
import { test as pageTest, testWithoutPage as plainTest } from "./test.ts";

export { expect } from "./test.ts";

// One level for each pathway.
const validLevels = join(repository, "internal/levelset/testdata/trees/valid");

// Both take a few hundredths of a second. The server itself waits up to 15 s for a
// request that still runs, which no test leaves behind.
const startLimit = 10_000;
const usualStopLimit = 10_000;

// The server does not say which port it has, so a port is chosen before the start and
// can be taken in between. This is what the server writes then.
const portAttempts = 5;
const listenRefusal = "stepwiseserver: the server stopped with an error\n";

// The preview server of a worker, and the port that it sends the calls to.
export interface Place extends Preview {
  readonly port: number;
  // Takes another port. The origin changes as well.
  move(): Promise<void>;
}

export interface StepwiseServer {
  // The address of the page, which passes the calls on.
  readonly origin: string;
  readonly database: string;
  readonly pid: number;
  // Ends the server and removes its files. It fails when the server had ended by
  // itself or does not end well. The end of the test calls it as well.
  stop(): Promise<void>;
}

export interface ServerOptions {
  // The level tree, as an absolute path.
  levels?: string;
  // How long a stop may take, in milliseconds.
  stopLimit?: number;
}

export async function freePort(): Promise<number> {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address() as AddressInfo;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

// Only a test of this file gives a way of its own to choose a port.
export async function openPlace(directory: string, choosePort = freePort): Promise<Place> {
  const start = async () => {
    const port = await choosePort();
    return { port, preview: await startPreview({ directory, api: `http://127.0.0.1:${port}` }) };
  };
  let now = await start();
  return {
    get port() {
      return now.port;
    },
    get origin() {
      return now.preview.origin;
    },
    async move() {
      // The new one first, so that there is always one to close.
      const { preview } = now;
      now = await start();
      await preview.close();
    },
    close: () => now.preview.close(),
  };
}

interface Running {
  readonly child: ChildProcess;
  // Aborted when the process has ended and its output was read.
  readonly ended: AbortSignal;
  // Whether it has written a line to its log, which it does for each request.
  hasAnswered(): boolean;
  errorOutput(): string;
  // How it ended, for the text of an error.
  report(): string;
}

function launch(program: string, options: string[]): Running {
  const child = spawn(program, options, {
    env: plainEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const ending = new AbortController();
  let errorOutput = "";
  let hasAnswered = false;
  // Read all the time, because a full pipe would stop the server. Nothing is kept.
  child.stdout.on("data", () => {
    hasAnswered = true;
  });
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    errorOutput += text;
  });
  child.on("error", (error) => {
    errorOutput += `${error.message}\n`;
  });
  child.on("close", () => ending.abort());
  return {
    child,
    ended: ending.signal,
    hasAnswered: () => hasAnswered,
    errorOutput: () => errorOutput,
    report: () => `exit ${child.exitCode ?? child.signalCode}, error output: ${errorOutput}`,
  };
}

// The server takes these variables in place of an option.
function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("STEPWISE_")),
  );
}

// Waits until this very process answers. An answer alone does not prove that, because
// another program can have the port. False when the process has ended.
async function isServing({ ended, hasAnswered }: Running, port: number): Promise<boolean> {
  const limit = AbortSignal.timeout(startLimit);
  while (!ended.aborted) {
    if (limit.aborted) {
      throw new Error(`The server did not answer within ${startLimit} ms.`);
    }
    try {
      const signal = AbortSignal.any([ended, limit]);
      const answer = await fetch(`http://127.0.0.1:${port}/healthz`, { signal });
      await answer.arrayBuffer();
      if (answer.status === 200 && hasAnswered()) {
        return true;
      }
    } catch {
      // Nobody listens yet.
    }
    await delay(5);
  }
  return false;
}

// What this worker has written into the folder of the commands begins with this.
export const directoryPrefix = `test-${process.pid}-`;

// What is there at this moment for the servers of this worker.
const held = new Set<{ readonly directory: string; running?: Running }>();

// A test that runs out of time while its server starts is not cleaned up by its
// fixture. A worker ends after each failed test, so this comes soon.
process.on("exit", () => {
  for (const { directory, running } of held) {
    running?.child.kill("SIGKILL");
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  }
});

// Stores a level tree, before the start or beside the running server. It fails with
// the reasons of the program. A database that is not there is made.
export async function importTree(levels: string, database: string): Promise<void> {
  await promisify(execFile)(join(commandFolder(), "levelimport"), [levels, database], {
    env: plainEnvironment(),
    timeout: startLimit,
  });
}

export async function startServer(
  place: Place,
  { levels = validLevels, stopLimit = usualStopLimit }: ServerOptions = {},
): Promise<StepwiseServer> {
  const directory = mkdtempSync(join(commandFolder(), directoryPrefix));
  const own: { readonly directory: string; running?: Running } = { directory };
  held.add(own);
  const release = () => {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
    held.delete(own);
  };
  const kill = async ({ child, ended }: Running) => {
    child.kill("SIGKILL");
    if (!ended.aborted) {
      await once(ended, "abort");
    }
  };

  const database = join(directory, "stepwise.db");
  try {
    await importTree(levels, database);
    for (let attempt = 1; ; attempt += 1) {
      const running = launch(join(commandFolder(), "stepwiseserver"), [
        ...["-db", database],
        ...["-levels", levels],
        ...["-addr", `127.0.0.1:${place.port}`],
      ]);
      own.running = running;
      if (await isServing(running, place.port)) {
        break;
      }
      if (attempt === portAttempts || running.errorOutput() !== listenRefusal) {
        throw new Error(`The server did not start (attempt ${attempt}): ${running.report()}`);
      }
      await place.move();
    }
  } catch (error) {
    if (own.running) {
      await kill(own.running);
    }
    release();
    throw error;
  }

  const { running } = own;
  const end = async () => {
    try {
      if (running.ended.aborted) {
        throw new Error(`The server ended by itself: ${running.report()}`);
      }
      running.child.kill("SIGTERM");
      try {
        await once(running.ended, "abort", { signal: AbortSignal.timeout(stopLimit) });
      } catch {
        await kill(running);
        throw new Error(`The server did not end within ${stopLimit} ms and was killed.`);
      }
      if (running.child.exitCode !== 0) {
        throw new Error(`The server did not end well: ${running.report()}`);
      }
    } finally {
      release();
    }
  };
  let ending: Promise<void> | undefined;
  return {
    origin: place.origin,
    database,
    pid: Number(running.child.pid),
    stop() {
      ending ??= end();
      return ending;
    },
  };
}

interface ServerFixtures {
  server: StepwiseServer;
}

interface PlaceFixtures {
  place: Place;
}

// For a test that opens no page. It starts no browser.
export const testWithoutPage = plainTest.extend<ServerFixtures, PlaceFixtures>({
  place: [
    async ({ servedDirectory }, use) => {
      const place = await openPlace(servedDirectory);
      await use(place);
      await place.close();
    },
    { scope: "worker" },
  ],
  // The one without a server is not started, so no test can take it by mistake.
  preview: async ({ place }, use) => {
    await use(place);
  },
  server: async ({ place }, use) => {
    const server = await startServer(place);
    await use(server);
    await server.stop();
  },
  // A page needs its origin, so the server is there before the first page.
  origin: async ({ server }, use) => {
    await use(server.origin);
  },
});

// The base of a browser test with a server. All checks of the shared base apply.
export const test = mergeTests(pageTest, testWithoutPage);
