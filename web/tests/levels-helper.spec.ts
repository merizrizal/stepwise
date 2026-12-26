// The helpers that make level trees, solve levels and read rows, against real servers.
// What the server can show is made here once: no level, one and fifteen, several current
// ones and none, an open level that is locked again, and a new version of a solved one.
//
// No test gives the ID of a profile to expect(), which would print it.

import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { inspect } from "node:util";
import type { Pathway } from "../src/keys.ts";
import { commandFolder } from "./support/build-commands.ts";
import {
  importLevels,
  listLevels,
  numberedLevels,
  solveLevel,
  type TreeLevel,
  type TreePlan,
  writeTree,
} from "./support/levels.ts";
import { countRows, isIdInRows } from "./support/rows.ts";
import {
  expect,
  type Place,
  type StepwiseServer,
  startServer,
  testWithoutPage as test,
} from "./support/server.ts";

const serverWith = (place: Place, plan: TreePlan) =>
  startServer(place, { levels: writeTree(plan) });

// Every ID that the tests of this worker were given.
const givenIds = new Set<string>();

async function newPlayer({ origin }: StepwiseServer): Promise<string> {
  const answer = await fetch(`${origin}/api/v1/players`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"language":"id"}',
  });
  // The error of a body that is no JSON would show the beginning of it.
  const id = (await answer.json().catch(() => undefined))?.player_id;
  if (typeof id !== "string" || id.length !== 32) {
    throw new Error(`No new player: ${answer.status}`);
  }
  givenIds.add(id);
  return id;
}

// The list of the server in short, for example "explorer-1 v1 solved star".
async function shown(server: StepwiseServer, player: string, pathway: Pathway) {
  const levels = await listLevels(server, player, pathway);
  expect(levels.map(({ position }) => position)).toEqual(levels.map((_, index) => index + 1));
  return levels.map(
    ({ id, version, state, star }) => `${id} v${version} ${state}${star ? " star" : ""}`,
  );
}

// The text of an error, after a look for an ID in everything that it holds.
async function refusalOf(attempt: () => unknown): Promise<string> {
  try {
    await attempt();
  } catch (error) {
    // The middle of an ID, so that a changed or shortened one is found as well.
    const whole = inspect(error, { depth: null, showHidden: true }).toLowerCase();
    expect(
      [...givenIds].some((id) => whole.includes(id.slice(8, 24))),
      "an error holds an ID",
    ).toBe(false);
    return (error as Error).message;
  }
  throw new Error("It was not refused.");
}

test("levels: trees with 0, 1 and 15 levels are accepted, and the list has them in order", async ({
  place,
}) => {
  for (const [explorer, builder] of [
    [0, 15],
    [15, 1],
    [1, 0],
  ] as const) {
    const server = await serverWith(place, {
      explorer: numberedLevels("explorer", explorer),
      builder: numberedLevels("builder", builder),
    });
    const player = await newPlayer(server);
    for (const [pathway, count] of [
      ["explorer", explorer],
      ["builder", builder],
    ] as const) {
      expect(await listLevels(server, player, pathway)).toEqual(
        Array.from({ length: count }, (_, index) => ({
          id: `${pathway}-${index + 1}`,
          version: 1,
          position: index + 1,
          state: index === 0 ? "current" : "locked",
          star: false,
          best_blocks: null,
        })),
      );
    }
    await server.stop();
  }
});

test("levels: a tree has a file for every version, and only a level with a target has one", () => {
  const tree = writeTree({
    explorer: [{ id: "second", version: 3, hasStarTarget: false }, { id: "first" }],
    retired: { explorer: [{ id: "old", version: 2 }] },
  });
  const read = (name: string) => readFileSync(join(tree, "explorer", name), "utf8");
  expect(readdirSync(join(tree, "explorer")).sort()).toEqual([
    "first.v1.json",
    "old.v1.json",
    "old.v2.json",
    "order.txt",
    "retired.txt",
    "second.v1.json",
    "second.v2.json",
    "second.v3.json",
  ]);
  expect(read("order.txt")).toBe("second\nfirst\n");
  expect(read("retired.txt")).toBe("old\n");
  expect(readFileSync(join(tree, "builder", "order.txt"), "utf8")).toBe("");
  expect(JSON.parse(read("first.v1.json")).star_target).toBe(4);
  expect(JSON.parse(read("second.v3.json"))).not.toHaveProperty("star_target");
  // The end of the run removes it with the folder of the commands.
  expect(dirname(tree)).toBe(commandFolder());
});

test("levels: a tree that the product does not take is an error with its reason", async ({
  place,
}) => {
  const refused = (plan: TreePlan) => refusalOf(() => serverWith(place, plan));
  expect(await refused({ explorer: numberedLevels("explorer", 16) })).toMatch(
    /16 IDs listed in order\.txt; at most 15 allowed/,
  );
  expect(await refused({})).toMatch(/no level file found/);
  expect(await refused({ explorer: [{ id: "same" }], builder: [{ id: "same" }] })).toMatch(
    /level ID same/,
  );

  const first = { id: "first", version: 2 };
  const second = { id: "second", version: 2 };
  const server = await serverWith(place, { explorer: [first, second] });
  const player = await newPlayer(server);
  const before = await shown(server, player, "explorer");
  const changes: [TreeLevel[], RegExp][] = [
    // A level that is left out, an earlier version, and another content.
    [[first], /second version 1: the stored version has no file in the tree/],
    [[first, { id: "second" }], /second version 2: the stored version has no file in the tree/],
    [[first, { ...second, hasStarTarget: false }], /second version 1: the file bytes differ/],
  ];
  for (const [explorer, reason] of changes) {
    expect(await refusalOf(() => importLevels(server, { explorer }))).toMatch(reason);
  }
  expect(await shown(server, player, "explorer")).toEqual(before);
  await server.stop();
});

test("levels: a run earns the star that was asked for, or it is an error", async ({ place }) => {
  const server = await serverWith(place, {
    explorer: [{ id: "e-star" }, { id: "e-turns" }, { id: "e-plain", hasStarTarget: false }],
    builder: [{ id: "b-star" }, { id: "b-turns" }],
  });
  const player = await newPlayer(server);
  await solveLevel(server, player, { pathway: "explorer", id: "e-star", star: true });
  expect(await shown(server, player, "explorer")).toEqual([
    "e-star v1 solved star",
    "e-turns v1 current",
    "e-plain v1 locked",
  ]);
  await solveLevel(server, player, { pathway: "explorer", id: "e-turns", star: false });
  await solveLevel(server, player, { pathway: "explorer", id: "e-plain", star: false });
  await solveLevel(server, player, { pathway: "builder", id: "b-star", star: true });
  await solveLevel(server, player, { pathway: "builder", id: "b-turns", star: false });
  // No level has a star without a target.
  expect(
    await refusalOf(() =>
      solveLevel(server, player, { pathway: "explorer", id: "e-plain", star: true }),
    ),
  ).toBe('The run of e-plain ended with "reached_goal" and star false, not as asked.');
  // All are solved, so none is current.
  const [explorer, builder] = [
    await listLevels(server, player, "explorer"),
    await listLevels(server, player, "builder"),
  ];
  expect([...explorer, ...builder].map((one) => [one.id, one.state, one.star, one.best_blocks]))
    // The blocks prove which way was sent.
    .toEqual([
      ["e-star", "solved", true, 4],
      ["e-turns", "solved", false, 6],
      ["e-plain", "solved", false, 4],
      ["b-star", "solved", true, 5],
      ["b-turns", "solved", false, 7],
    ]);
  await server.stop();
});

test("levels: an import beside the running server changes the next list", async ({ place }) => {
  const one = { id: "one" };
  const two = { id: "two" };
  const three = { id: "three" };
  const four = { id: "four" };
  const server = await serverWith(place, { explorer: [one, two, three, four] });
  const player = await newPlayer(server);
  await solveLevel(server, player, { pathway: "explorer", id: "one", star: true });
  await solveLevel(server, player, { pathway: "explorer", id: "two", star: false });
  const next = async (plan: TreePlan) => {
    await importLevels(server, plan);
    return shown(server, player, "explorer");
  };
  expect(await shown(server, player, "explorer")).toEqual([
    "one v1 solved star",
    "two v1 solved",
    "three v1 current",
    "four v1 locked",
  ]);
  // The open level is locked again.
  const between = { id: "between" };
  expect(await next({ explorer: [one, two, between, three, four] })).toEqual([
    "one v1 solved star",
    "two v1 solved",
    "between v1 current",
    "three v1 locked",
    "four v1 locked",
  ]);
  // Another order, with several current levels, and one level taken out.
  const retired = { explorer: [four] };
  expect(await next({ explorer: [three, between, two, one], retired })).toEqual([
    "three v1 current",
    "between v1 current",
    "two v1 solved",
    "one v1 solved star",
  ]);
  // A new version of a solved level.
  const newOne = { ...one, version: 2 };
  expect(await next({ explorer: [newOne, two, between, three], retired })).toEqual([
    "one v2 solved star",
    "two v1 solved",
    "between v1 current",
    "three v1 locked",
  ]);
  // Only the latest one can be run, and a star stays after a run without one.
  const again = { pathway: "explorer", id: "one", star: false } as const;
  expect(await refusalOf(() => solveLevel(server, player, again))).toBe(
    "POST /api/v1/runs was refused: 409 level_version_outdated",
  );
  await solveLevel(server, player, { ...again, version: 2 });
  expect((await shown(server, player, "explorer"))[0]).toBe("one v2 solved star");
  await server.stop();
});

test("levels: all 15 levels of a pathway can be solved in turn, and a run past the limit is an error", async ({
  place,
}) => {
  const levels = numberedLevels("builder", 15);
  const server = await serverWith(place, { builder: levels });
  const player = await newPlayer(server);
  for (const { id } of levels) {
    await solveLevel(server, player, { pathway: "builder", id, star: true });
  }
  expect(await shown(server, player, "builder")).toEqual(
    levels.map(({ id }) => `${id} v1 solved star`),
  );
  expect(countRows(server)).toEqual({ players: 1, progress: 15 });
  // The server gives one run back each second, so the exact number depends on the speed.
  let runs = levels.length;
  const reason = await refusalOf(async () => {
    for (; runs < 60; runs += 1) {
      await solveLevel(server, player, { pathway: "builder", id: "builder-1", star: true });
    }
  });
  expect(reason).toBe("POST /api/v1/runs was refused: 429 rate_limited (run_player)");
  expect(runs).toBeGreaterThanOrEqual(20);
  // The limit belongs to the profile, not to the server.
  const other = await newPlayer(server);
  await solveLevel(server, other, { pathway: "builder", id: "builder-1", star: false });
  await server.stop();
});

test("levels: a refused run or list is an error without the ID, and leaves no row", async ({
  place,
}) => {
  const server = await serverWith(place, { explorer: numberedLevels("explorer", 2) });
  const player = await newPlayer(server);
  const first = { pathway: "explorer", id: "explorer-1", star: true } as const;
  const run = (playerId: string, change = {}) =>
    refusalOf(() => solveLevel(server, playerId, { ...first, ...change }));
  const refused = "POST /api/v1/runs was refused:";
  expect(await run(player, { id: "explorer-2" })).toBe(`${refused} 403 level_locked`);
  expect(await run(player, { id: "nowhere" })).toBe(`${refused} 404 unknown_level`);
  expect(await run("0".repeat(32))).toBe(`${refused} 401 unauthorized`);
  // The error of fetch itself would show this header.
  expect(await run(`${player}\n.`)).toBe("POST /api/v1/runs has no answer.");
  expect(await refusalOf(() => listLevels(server, "0".repeat(32), "explorer"))).toBe(
    "GET /api/v1/pathways/explorer/levels was refused: 401 unauthorized",
  );
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
  await server.stop();
});

test("levels: an answer that solves nothing is an error, after one request", async () => {
  // The real server gives none of these to the runs that the helper sends.
  const answers: [status: number, body: string, reason: string | RegExp][] = [
    [200, '{"outcome":"out_of_blocks","star":false}', /ended with "out_of_blocks"/],
    [200, '{"outcome":"reached_goal","star":true}', /ended with "reached_goal" and star true/],
    [200, "<p>Hello</p>", "refused: 200 no code"],
    [200, "null", "refused: 200 no code"],
    [500, "<p>Hello</p>", "refused: 500 no code"],
    [429, '{"error":{"code":"rate_limited","limit":"run_ip"}}', "429 rate_limited (run_ip)"],
  ];
  let asked: string[] = [];
  let next: { status: number; body: string } | undefined;
  const replaced = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    response.writeHead(next?.status ?? 404, { "Retry-After": "0" }).end(next?.body);
  }).listen(0, "127.0.0.1");
  await once(replaced, "listening");
  const origin = `http://127.0.0.1:${(replaced.address() as AddressInfo).port}`;
  const solving = { pathway: "explorer", id: "explorer-1", star: false } as const;
  for (const [status, body, reason] of answers) {
    asked = [];
    next = { status, body };
    const message = await refusalOf(() => solveLevel({ origin }, "0".repeat(32), solving));
    if (typeof reason === "string") {
      expect(message).toContain(reason);
    } else {
      expect(message).toMatch(reason);
    }
    expect(asked, message).toEqual(["POST /api/v1/runs"]);
  }
  for (const body of ['{"pathway":"builder","levels":[]}', '{"pathway":"explorer"}']) {
    next = { status: 200, body };
    expect(await refusalOf(() => listLevels({ origin }, "0".repeat(32), "explorer")), body).toBe(
      "The answer is no list of this pathway.",
    );
  }
  replaced.closeAllConnections();
  replaced.close();
});

test("levels: nothing is stored for a server that was stopped, and no row is read", async ({
  server,
}) => {
  const player = await newPlayer(server);
  expect(isIdInRows(server, player)).toBe(true);
  await server.stop();
  expect(await refusalOf(() => importLevels(server, { explorer: [{ id: "late" }] }))).toBe(
    "There is no database: the server was stopped.",
  );
  expect(await refusalOf(() => countRows(server))).toMatch(/unable to open database file/);
  expect(await refusalOf(() => isIdInRows(server, player))).toMatch(/unable to open database file/);
  expect(existsSync(dirname(server.database))).toBe(false);
  // Reading makes no database either, also where there is a folder for it.
  const database = join(mkdtempSync(join(commandFolder(), "rows-")), "missing");
  expect(await refusalOf(() => countRows({ database }))).toMatch(/unable to open database file/);
  expect(existsSync(database)).toBe(false);
});

test("rows: a deleted profile has no row and its ID is in no table, and another one keeps its own", async ({
  place,
}) => {
  const server = await serverWith(place, {
    explorer: numberedLevels("explorer", 2),
    builder: numberedLevels("builder", 1),
  });
  expect(countRows(server)).toEqual({ players: 0, progress: 0 });
  const [player, other] = [await newPlayer(server), await newPlayer(server)];
  await solveLevel(server, player, { pathway: "explorer", id: "explorer-1", star: true });
  await solveLevel(server, player, { pathway: "builder", id: "builder-1", star: false });
  await solveLevel(server, other, { pathway: "explorer", id: "explorer-1", star: false });
  expect(countRows(server)).toEqual({ players: 2, progress: 3 });
  expect([isIdInRows(server, player), isIdInRows(server, other)]).toEqual([true, true]);

  const answer = await fetch(`${server.origin}/api/v1/players/me`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${player}` },
  });
  expect(answer.status).toBe(204);
  expect(countRows(server)).toEqual({ players: 1, progress: 1 });
  expect([isIdInRows(server, player), isIdInRows(server, other)]).toEqual([false, true]);
  await server.stop();
});

test("rows: the search finds an ID in every table, in a longer text and as bytes", async ({
  server,
}) => {
  await newPlayer(server);
  const solved = await newPlayer(server);
  await solveLevel(server, solved, {
    pathway: "explorer",
    id: "explorer-straight-run",
    star: false,
  });
  const copies = mkdtempSync(join(commandFolder(), "rows-"));
  // A made-up ID, so it may be printed.
  const id = "0123456789abcdef0123456789abcdef";
  // Each on a copy of its own. One row is enough, so the others stay without it.
  const copyWith = (name: string, change: string) => {
    const database = join(copies, name);
    const source = new DatabaseSync(server.database, { readOnly: true });
    source.prepare("VACUUM INTO ?").run(database);
    source.close();
    expect(isIdInRows({ database }, id), name).toBe(false);
    const copy = new DatabaseSync(database, { enableForeignKeyConstraints: false });
    copy.exec(change);
    copy.close();
    return { database };
  };
  const one = "WHERE rowid = (SELECT max(rowid) FROM";
  for (const [name, change] of Object.entries({
    "the players": `UPDATE players SET id = '${id}' ${one} players)`,
    "the progress": `UPDATE progress SET player_id = '${id}'`,
    "a longer text": `UPDATE players SET nickname = 'x${id}y' ${one} players)`,
    "capital letters": `UPDATE players SET avatar = '${id.toUpperCase()}' ${one} players)`,
    "a definition": `UPDATE levels SET definition = CAST(definition || '${id}' AS BLOB) ${one} levels)`,
    "a table of a later version": `CREATE TABLE "later ""one""" (a, b); INSERT INTO "later ""one""" VALUES (1, '${id}')`,
    "the bytes of an ID": `CREATE TABLE later (a); INSERT INTO later VALUES (9007199254740993), (x'00${id}00')`,
  })) {
    expect(isIdInRows(copyWith(name, change), id), name).toBe(true);
  }
  await server.stop();
});

test("rows: a search that could find nothing is an error, and says no ID", async ({ server }) => {
  const player = await newPlayer(server);
  for (const [name, text] of Object.entries({
    nothing: "",
    "a missing value": undefined as unknown as string,
    "a part": player.slice(1),
    "capital letters": player.toUpperCase().replace(/^./, "A"),
    "more than an ID": `${player}\n`,
  })) {
    expect(await refusalOf(() => isIdInRows(server, text)), name).toBe(
      "This is not the ID of a profile, so no row could have it.",
    );
  }
  const database = join(mkdtempSync(join(commandFolder(), "rows-")), "without-levels");
  const source = new DatabaseSync(server.database, { readOnly: true });
  source.prepare("VACUUM INTO ?").run(database);
  source.close();
  const copy = new DatabaseSync(database);
  copy.exec("DELETE FROM levels");
  copy.close();
  expect(await refusalOf(() => isIdInRows({ database }, player))).toBe(
    "The search does not find a level, so it proves nothing.",
  );
});
