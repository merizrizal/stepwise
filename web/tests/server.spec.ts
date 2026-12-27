// The app's client against a real Stepwise server, and the proof that each test has a
// server of its own that is gone after it, whatever happens.
//
// The IDs and codes here are real ones of temporary databases. No test gives one to
// expect(), which would print it.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ApiClient, apiClient } from "../src/api/client.ts";
import type { Outcome } from "../src/api/outcome.ts";
import type { ProfileHandle } from "../src/storage/profiles.ts";
import { commandFolder } from "./support/build-commands.ts";
import {
  directoryPrefix,
  expect,
  freePort,
  openPlace,
  type Place,
  type StepwiseServer,
  startServer,
  test,
  testWithoutPage,
} from "./support/server.ts";

const web = fileURLToPath(new URL("..", import.meta.url));

// The client of the app. In a page the browser puts the origin before an address.
function clientOf(origin: string): { client: ApiClient; asked: string[] } {
  const asked: string[] = [];
  const client = apiClient({
    clock: globalThis,
    send: (address, options) => {
      asked.push(`${options.method} ${address}`);
      return fetch(origin + address, options);
    },
  });
  return { client, asked };
}

function dataOf<T>(outcome: Outcome<T>): T {
  if (outcome.kind !== "success") {
    throw new Error(`Not a success but "${outcome.kind}".`);
  }
  return outcome.data;
}

const newProfile = async (client: ApiClient) => dataOf(await client.createProfile("id")).profile;

// The one level of each pathway in the server's own tree. A straight way leads from the
// upper left cell to the goal, and neither level has a star target.
const ownLevels = {
  explorer: { side: 5, wall: { x: 2, y: 1 }, maxBlocks: 12 },
  builder: { side: 6, wall: { x: 3, y: 1 }, maxBlocks: 20 },
} as const;

const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const isGone = ({ pid, database }: StepwiseServer) =>
  !isRunning(pid) && !existsSync(dirname(database));

async function listenAnywhere(server: Server): Promise<number> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

// The directories of the servers that this worker has now.
const directories = () =>
  readdirSync(commandFolder()).filter((name) => name.startsWith(directoryPrefix));

// Uses up all creations that a new server allows from one address.
async function reachTheLimit(client: ApiClient): Promise<void> {
  for (let count = 1; count <= 60; count += 1) {
    expect((await client.createProfile("id")).kind, `creation ${count}`).toBe("success");
  }
  const refused = await client.createProfile("id");
  expect(refused).toMatchObject({ kind: "refused", code: "rate_limited" });
}

testWithoutPage(
  "server: every call of the client has its real answer, with one request each",
  async ({ server }) => {
    const { client, asked } = clientOf(server.origin);
    const used = new Set<string>();
    const call = <Name extends keyof ApiClient>(name: Name): ApiClient[Name] => {
      used.add(name);
      return client[name];
    };

    expect(dataOf(await call("checkHealth")())).toBe("ok");
    const { profile, nickname, avatar } = dataOf(await call("createProfile")("en"));
    expect(await call("readProfile")(profile)).toEqual({
      kind: "success",
      data: { nickname, avatar, language: "en" },
    });
    const changed = { kind: "success", data: { nickname, avatar, language: "id" } };
    expect(await call("saveLanguage")(profile, "id")).toEqual(changed);
    expect(await call("readProfile")(profile)).toEqual(changed);
    for (const pathway of ["explorer", "builder"] as const) {
      const level = { version: 1, position: 1, state: "current", star: false, bestBlocks: null };
      // The list comes before the run, because a run changes the progress.
      expect(await call("readLevels")(profile, pathway)).toEqual({
        kind: "success",
        data: { pathway, levels: [{ id: `${pathway}-straight-run`, ...level }] },
      });
      const { side, wall, maxBlocks } = ownLevels[pathway];
      const read = dataOf(await call("readLevel")(profile, `${pathway}-straight-run`));
      expect(read).toEqual({
        id: `${pathway}-straight-run`,
        version: 1,
        pathway,
        grid: { width: side, height: side },
        walls: [wall],
        start: { x: 0, y: 0, direction: "east" },
        goal: { x: side - 1, y: 0 },
        allowedBlocks: ["move", "turn_left", "turn_right"],
        nestingAllowed: false,
        maxBlocks,
        starTarget: null,
      });
      const moves = side - 1;
      const blocks = Array.from({ length: moves }, () => ({ type: "move" as const }));
      expect(await call("runProgram")(profile, read, { blocks })).toEqual({
        kind: "success",
        data: {
          outcome: "reached_goal",
          star: false,
          blockCount: moves,
          steps: blocks.map((_, at) => ({
            step: at + 1,
            block: [at],
            event: at === moves - 1 ? "reached_goal" : "moved",
            position: { x: at + 1, y: 0 },
            direction: "east",
          })),
        },
      });
    }
    const { recoveryCode } = dataOf(await call("makeNewCode")(profile));
    const recovered = dataOf(await call("recoverProfile")(recoveryCode));
    // One ID has one handle, so this compares the IDs.
    expect(recovered.profile === profile).toBe(true);
    expect(dataOf(await call("deleteProfile")(profile))).toBe("deleted");

    expect([...used].sort()).toEqual(Object.keys(client).sort());
    expect(asked).toEqual([
      "GET /healthz",
      "POST /api/v1/players",
      "GET /api/v1/players/me",
      "PATCH /api/v1/players/me",
      "GET /api/v1/players/me",
      "GET /api/v1/pathways/explorer/levels",
      "GET /api/v1/levels/explorer-straight-run",
      "POST /api/v1/runs",
      "GET /api/v1/pathways/builder/levels",
      "GET /api/v1/levels/builder-straight-run",
      "POST /api/v1/runs",
      "POST /api/v1/players/me/recovery-code",
      "POST /api/v1/players/recover",
      "DELETE /api/v1/players/me",
    ]);
  },
);

testWithoutPage(
  "server: a deleted profile is not known to any call that needs one, and to no other profile",
  async ({ server }) => {
    const { client } = clientOf(server.origin);
    const [profile, other] = [await newProfile(client), await newProfile(client)];
    expect((await client.deleteProfile(profile)).kind).toBe("success");
    // The level of the run, read by the profile that is still there.
    const level = dataOf(await client.readLevel(other, "explorer-straight-run"));
    const calls: Record<string, (one: ProfileHandle) => Promise<Outcome<unknown>>> = {
      readProfile: client.readProfile,
      saveLanguage: (one) => client.saveLanguage(one, "en"),
      readLevels: (one) => client.readLevels(one, "explorer"),
      readLevel: (one) => client.readLevel(one, level.id),
      // An empty program can be run as well (task 01 R-P7).
      runProgram: (one) => client.runProgram(one, level, { blocks: [] }),
      makeNewCode: client.makeNewCode,
      deleteProfile: client.deleteProfile,
    };
    for (const [name, call] of Object.entries(calls)) {
      expect((await call(profile)).kind, name).toBe("not-known");
      expect((await call(other)).kind, name).toBe("success");
    }
  },
);

testWithoutPage(
  "server: a used code and a replaced code give recovery_failed",
  async ({ server }) => {
    const { client } = clientOf(server.origin);
    const profile = await newProfile(client);
    const replaced = dataOf(await client.makeNewCode(profile)).recoveryCode;
    const { recoveryCode } = dataOf(await client.makeNewCode(profile));
    const failed = { kind: "refused", code: "recovery_failed" };
    expect(await client.recoverProfile(replaced)).toEqual(failed);
    expect((await client.recoverProfile(recoveryCode)).kind).toBe("success");
    expect(await client.recoverProfile(recoveryCode)).toEqual(failed);
  },
);

// Usually in two workers at the same time. If they shared a server, one would fail.
for (const one of ["one", "another"]) {
  testWithoutPage(`server: ${one} worker has all 60 creations for itself`, async ({ server }) => {
    await reachTheLimit(clientOf(server.origin).client);
  });
}

testWithoutPage(
  "server: two servers side by side share neither players nor limits",
  async ({ server, servedDirectory }) => {
    const place = await openPlace(servedDirectory);
    const second = await startServer(place);
    const [here, there] = [clientOf(server.origin).client, clientOf(second.origin).client];
    const [mine, theirs] = [await newProfile(here), await newProfile(there)];
    expect((await there.readProfile(mine)).kind).toBe("not-known");
    expect((await here.readProfile(theirs)).kind).toBe("not-known");
    // With the one above these are the 60 that a new server allows.
    for (let count = 1; count <= 59; count += 1) {
      await newProfile(here);
    }
    expect((await here.createProfile("id")).kind).toBe("refused");
    expect((await there.createProfile("id")).kind).toBe("success");
    await second.stop();
    await place.close();
  },
);

testWithoutPage.describe(() => {
  // In turn and in one worker.
  testWithoutPage.describe.configure({ mode: "serial" });
  let before: { server: StepwiseServer; place: Place; profile: ProfileHandle } | undefined;

  testWithoutPage("server: a test leaves a profile on its server", async ({ server, place }) => {
    before = { server, place, profile: await newProfile(clientOf(server.origin).client) };
  });

  testWithoutPage(
    "server: the next test of the worker has a new process, an empty database and full limits, and the one before is gone",
    async ({ server, place }) => {
      if (before === undefined) {
        throw new Error("The test before did not run in this worker.");
      }
      expect(isGone(before.server)).toBe(true);
      expect(server.pid).not.toBe(before.server.pid);
      expect(place === before.place).toBe(true);
      const { client } = clientOf(server.origin);
      expect((await client.readProfile(before.profile)).kind).toBe("not-known");
      await reachTheLimit(client);
    },
  );
});

testWithoutPage(
  "server: on a taken port the server gets another one, and the calls follow it",
  async ({ servedDirectory }) => {
    // It says that it is healthy, and still nobody may take it for the server.
    const asked: string[] = [];
    const other = createServer((request, response) => {
      asked.push(`${request.method} ${request.url}`);
      response.end('{"status":"ok"}');
    });
    const taken = await listenAnywhere(other);
    const ports = [taken];
    const place = await openPlace(servedDirectory, async () => ports.pop() ?? freePort());
    expect(place.port).toBe(taken);

    const server = await startServer(place);
    expect(place.port).not.toBe(taken);
    expect(server.origin).toBe(place.origin);
    await newProfile(clientOf(server.origin).client);
    expect(asked.filter((one) => one !== "GET /healthz")).toEqual([]);
    await server.stop();
    await place.close();
    other.closeAllConnections();
    other.close();
  },
);

testWithoutPage(
  "server: a start that fails says why and leaves nothing",
  async ({ servedDirectory }) => {
    const other = createServer((_, response) => response.end());
    const port = await listenAnywhere(other);
    let chosen = 0;
    const place = await openPlace(servedDirectory, async () => {
      chosen += 1;
      return port;
    });
    await expect(startServer(place)).rejects.toThrow(
      /attempt 5\): exit 1, error output: stepwiseserver: the server stopped with an error/,
    );
    expect(chosen).toBe(5);
    expect(directories()).toEqual([]);
    // The import refuses before there is a server.
    await expect(startServer(place, { levels: join(web, "no-levels") })).rejects.toThrow(
      /levelimport: stat .*no-levels/,
    );
    expect(directories()).toEqual([]);
    await place.close();
    other.closeAllConnections();
    other.close();
  },
);

testWithoutPage(
  "server: a stopped server has ended, and its files are gone",
  async ({ server, place }) => {
    expect(isRunning(server.pid)).toBe(true);
    expect(existsSync(server.database)).toBe(true);
    expect(directories()).toHaveLength(1);
    await server.stop();
    expect(isGone(server)).toBe(true);
    expect(directories()).toEqual([]);
    await expect(fetch(`http://127.0.0.1:${place.port}/healthz`)).rejects.toThrow();
  },
);

testWithoutPage(
  "server: a server that ended by itself or does not end is reported, and nothing is left",
  async ({ place }) => {
    const dead = await startServer(place);
    process.kill(dead.pid, "SIGKILL");
    await expect(dead.stop()).rejects.toThrow(/SIGKILL/);
    expect(isGone(dead)).toBe(true);

    const stuck = await startServer(place, { stopLimit: 200 });
    process.kill(stuck.pid, "SIGSTOP");
    await expect(stuck.stop()).rejects.toThrow("did not end within 200 ms and was killed");
    expect(isGone(stuck)).toBe(true);
  },
);

// Tests that end badly, for a run of their own.
const plantedTests = `
import { appendFileSync } from "node:fs";
import { startServer, testWithoutPage as test } from ${JSON.stringify(join(web, "tests/support/server.ts"))};

const forEver = new Promise(() => {});
const note = ({ pid, database }) =>
  appendFileSync(new URL("servers.txt", import.meta.url), pid + " " + database + "\\n");
const stuck = test.extend({
  server: async ({ place }, use) => {
    note(await startServer(place));
    test.setTimeout(1);
    await forEver;
    await use();
  },
});

test("passes", ({ server }) => note(server));
test("fails", ({ server }) => {
  note(server);
  throw new Error("planted");
});
test("has no time", async ({ server }) => {
  note(server);
  test.setTimeout(1);
  await forEver;
});
stuck("has no time during the start", ({ server }) => note(server));
test("loses its server", ({ server }) => {
  note(server);
  process.kill(server.pid, "SIGKILL");
});
test("loses its worker", ({ server }) => {
  note(server);
  process.kill(process.pid, "SIGKILL");
});
`;

interface Report {
  suites: {
    specs: {
      title: string;
      tests: { results: { status: string; errors: { message: string }[] }[] }[];
    }[];
  }[];
  errors: { message: string }[];
}

testWithoutPage(
  "server: a test that fails, has no time or loses its server or its worker leaves no process and no file",
  async () => {
    // It builds the commands again and waits for the server of the killed worker.
    testWithoutPage.setTimeout(90_000);
    // Everything of that run is in the folder of this one, so it goes in any case.
    const directory = await mkdtemp(join(commandFolder(), "planted-"));
    const surroundings = {
      cwd: web,
      env: { ...process.env, TMPDIR: directory },
      timeout: 60_000,
      killSignal: "SIGINT",
    } as const;
    try {
      await writeFile(join(directory, "planted.spec.mjs"), plantedTests);
      const config = {
        testDir: directory,
        testMatch: "planted.spec.mjs",
        outputDir: join(directory, "results"),
        globalSetup: join(web, "tests/support/build-commands.ts"),
        fullyParallel: true,
        workers: 2,
        reporter: [["json", { outputFile: join(directory, "report.json") }]],
      };
      await writeFile(join(directory, "run.mjs"), `export default ${JSON.stringify(config)};`);
      const code = await new Promise((resolve) => {
        const program = join(web, "node_modules/@playwright/test/cli.js");
        const options = [program, "test", "--config", join(directory, "run.mjs")];
        execFile(process.execPath, options, surroundings, (error) => resolve(error?.code ?? 0));
      });
      expect(code).toBe(1);

      const report: Report = JSON.parse(await readFile(join(directory, "report.json"), "utf8"));
      const ends = report.suites.flatMap(({ specs }) =>
        specs.map(({ title, tests }) => {
          const [result] = tests.flatMap(({ results }) => results);
          return [title, result?.status, result?.errors.map(({ message }) => message).join(" ")];
        }),
      );
      expect(ends).toEqual([
        ["passes", "passed", ""],
        ["fails", "failed", expect.stringContaining("planted")],
        ["has no time", "timedOut", expect.stringContaining("Test timeout of 1ms")],
        [
          "has no time during the start",
          "timedOut",
          expect.stringMatching(/timeout of 1ms .*setting up "server"/),
        ],
        ["loses its server", "failed", expect.stringMatching(/The server .*SIGKILL/)],
        ["loses its worker", "failed", expect.stringContaining("exited unexpectedly")],
      ]);
      // Only the killed worker could not clean up itself, so the end of the run did.
      expect(report.errors.map(({ message }) => message)).toEqual([
        expect.stringContaining("1 process(es) of the tests still ran"),
      ]);

      const servers = (await readFile(join(directory, "servers.txt"), "utf8")).trim().split("\n");
      expect(servers).toHaveLength(ends.length);
      for (const line of servers) {
        const [, pid, database = ""] = /^(\d+) (.*)$/.exec(line) ?? [];
        // A number stays taken until the system has taken note of the end.
        await expect.poll(() => isRunning(Number(pid)), line).toBe(false);
        // The folder of the commands of that run.
        expect(existsSync(dirname(dirname(database))), line).toBe(false);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test("server: a page reaches the server through its own origin, and the log has method, path and body, but no header", async ({
  page,
  recorder,
}) => {
  await page.goto("/");
  const id = await page.evaluate(async () => {
    const answer = await fetch("/api/v1/players", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"language":"en"}',
    });
    const { player_id } = await answer.json();
    await fetch("/api/v1/players/me", { headers: { Authorization: `Bearer ${player_id}` } });
    return String(player_id);
  });
  expect(recorder.sent("POST", "/api/v1/players")).toEqual(['{"language":"en"}']);
  expect(recorder.sent("GET", "/api/v1/players/me")).toEqual([""]);
  expect(recorder.sent("POST", "/api/v1/players/me")).toEqual([]);
  expect(id.length).toBe(32);
  expect(JSON.stringify(recorder.requests).includes(id)).toBe(false);
});

test("server: the build reads a stored profile from the real server", async ({
  page,
  server,
  recorder,
}) => {
  await page.goto("/");
  expect(recorder.sent("GET", "/api/v1/players/me")).toEqual([]);
  await page.evaluate(async (origin) => {
    const answer = await fetch(`${origin}/api/v1/players`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"language":"id"}',
    });
    const { player_id: id } = await answer.json();
    const list = JSON.stringify({ version: 1, profiles: [{ id, mark: 1 }] });
    window.localStorage.setItem("stepwise.profiles", list);
  }, server.origin);
  const reading = page.waitForResponse((one) => one.url().endsWith("/api/v1/players/me"));
  await page.reload();
  expect((await reading).status()).toBe(200);
  expect(recorder.sent("GET", "/api/v1/players/me")).toEqual([""]);
  expect(recorder.sent("POST", "/api/v1/players")).toHaveLength(1);
  expect(recorder.consoleLines).toEqual([]);
});
