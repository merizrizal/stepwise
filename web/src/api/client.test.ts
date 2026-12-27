import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { inspect } from "node:util";
import type { Program } from "../play/program.ts";
import { FakeClock } from "../storage/fakes.ts";
import { handleOfId, idOfHandle, type ProfileHandle } from "../storage/profiles.ts";
import { type ApiClient, apiClient, type Send } from "./client.ts";
import type { Outcome } from "./outcome.ts";
import type { JudgedRun, Level, TraceStep } from "./play-answers.ts";

const id = "0123456789abcdef".repeat(2);
const newId = "fedcba9876543210".repeat(2);
const code = "7K2M9X";
const profile = handleOfId(id);

interface Sent {
  readonly address: string;
  readonly options: RequestInit;
}

// Stands for the server and records every request.
class FakeServer {
  readonly sent: Sent[] = [];
  readonly send: Send;

  constructor(answer: (sent: Sent) => Promise<Response>) {
    this.send = (address, options) => {
      const sent = { address, options };
      this.sent.push(sent);
      return answer(sent);
    };
  }

  // The signal of the only request.
  get signal(): AbortSignal {
    const signal = this.sent[0]?.options.signal;
    assert.ok(signal instanceof AbortSignal);
    assert.equal(this.sent.length, 1);
    return signal;
  }
}

// Knows which timers still run.
class WatchedClock extends FakeClock {
  readonly running = new Set<unknown>();

  override setTimeout(action: () => void, milliseconds: number): unknown {
    const timer = super.setTimeout(() => {
      this.running.delete(timer);
      action();
    }, milliseconds);
    this.running.add(timer);
    return timer;
  }

  override clearTimeout(timer: unknown): void {
    super.clearTimeout(timer);
    this.running.delete(timer);
  }
}

interface Call {
  readonly name: keyof ApiClient;
  readonly start: (client: ApiClient, ending?: AbortSignal) => Promise<Outcome<unknown>>;
  readonly method: string;
  readonly address: string;
  readonly bearer: boolean;
  readonly body?: string;
  // The right answer of the server and what the call makes of it.
  readonly answer: () => Response;
  readonly data: unknown;
}

const created = { player_id: newId, nickname: "sunny", avatar: "fox", recovery_code: code };
const shown = { nickname: "sunny", avatar: "fox", language: "en" };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

// One level as the server writes it and as the app reads it. Its version is not 1.
const levelId = "builder-01";
const levelBody = {
  schema_version: 1,
  id: levelId,
  version: 3,
  pathway: "builder",
  grid: { width: 6, height: 6 },
  walls: [{ x: 2, y: 1 }],
  start: { x: 0, y: 0, direction: "east" },
  goal: { x: 5, y: 0 },
  allowed_blocks: ["move", "turn_left", "turn_right", "repeat"],
  nesting_allowed: true,
  max_blocks: 20,
};
const level: Level = {
  id: levelId,
  version: 3,
  pathway: "builder",
  grid: { width: 6, height: 6 },
  walls: [{ x: 2, y: 1 }],
  start: { x: 0, y: 0, direction: "east" },
  goal: { x: 5, y: 0 },
  allowedBlocks: ["move", "turn_left", "turn_right", "repeat"],
  nestingAllowed: true,
  maxBlocks: 20,
  starTarget: null,
};

// One run of a program on that level.
const program: Program = { blocks: [{ type: "move" }] };
const step: TraceStep = {
  step: 1,
  block: [0],
  event: "moved",
  position: { x: 1, y: 0 },
  direction: "east",
};
const runBody = { outcome: "ended_short", star: false, block_count: 1, steps: [step] };
const judged: JudgedRun = { outcome: "ended_short", star: false, blockCount: 1, steps: [step] };

const calls: readonly Call[] = [
  {
    name: "createProfile",
    start: (client) => client.createProfile("en"),
    method: "POST",
    address: "/api/v1/players",
    bearer: false,
    body: '{"language":"en"}',
    answer: () => json(201, created),
    data: { profile: handleOfId(newId), nickname: "sunny", avatar: "fox" },
  },
  {
    name: "recoverProfile",
    start: (client) => client.recoverProfile(code),
    method: "POST",
    address: "/api/v1/players/recover",
    bearer: false,
    body: '{"code":"7K2M9X"}',
    answer: () => json(200, { player_id: newId }),
    data: { profile: handleOfId(newId) },
  },
  {
    name: "readProfile",
    start: (client, ending) => client.readProfile(profile, ending),
    method: "GET",
    address: "/api/v1/players/me",
    bearer: true,
    answer: () => json(200, shown),
    data: shown,
  },
  {
    name: "saveLanguage",
    start: (client, ending) => client.saveLanguage(profile, "id", ending),
    method: "PATCH",
    address: "/api/v1/players/me",
    bearer: true,
    body: '{"language":"id"}',
    answer: () => json(200, { ...shown, language: "id" }),
    data: { ...shown, language: "id" },
  },
  {
    name: "makeNewCode",
    start: (client, ending) => client.makeNewCode(profile, ending),
    method: "POST",
    address: "/api/v1/players/me/recovery-code",
    bearer: true,
    answer: () => json(200, { recovery_code: code }),
    data: { recoveryCode: code },
  },
  {
    name: "deleteProfile",
    start: (client, ending) => client.deleteProfile(profile, ending),
    method: "DELETE",
    address: "/api/v1/players/me",
    bearer: true,
    answer: () => new Response(null, { status: 204 }),
    data: "deleted",
  },
  {
    name: "readLevels",
    start: (client, ending) => client.readLevels(profile, "builder", ending),
    method: "GET",
    address: "/api/v1/pathways/builder/levels",
    bearer: true,
    answer: () => json(200, { pathway: "builder", levels: [] }),
    data: { pathway: "builder", levels: [] },
  },
  {
    name: "readLevel",
    start: (client, ending) => client.readLevel(profile, levelId, ending),
    method: "GET",
    address: "/api/v1/levels/builder-01",
    bearer: true,
    answer: () => json(200, levelBody),
    data: level,
  },
  {
    name: "runProgram",
    start: (client) => client.runProgram(profile, level, program),
    method: "POST",
    address: "/api/v1/runs",
    bearer: true,
    body: '{"level_id":"builder-01","level_version":3,"program":{"blocks":[{"type":"move"}]}}',
    answer: () => json(200, runBody),
    data: judged,
  },
  {
    name: "checkHealth",
    start: (client, ending) => client.checkHealth(ending),
    method: "GET",
    address: "/healthz",
    bearer: false,
    answer: () => json(200, { status: "ok" }),
    data: "ok",
  },
];

// A creation, a recovery and a run cannot be ended by their caller.
const endableCalls = calls.filter(
  ({ name }) => name !== "createProfile" && name !== "recoverProfile" && name !== "runProgram",
);

const limitOf = ({ method }: Call) => (method === "GET" ? 15_000 : 25_000);

function setUp(answer: (sent: Sent) => Promise<Response>) {
  const server = new FakeServer(answer);
  const clock = new WatchedClock();
  return { server, clock, client: apiClient({ send: server.send, clock }) };
}

const never = () => new Promise<never>(() => {});

// The headers and the beginning of the body are there, and nothing more comes. An
// answer with status 204 cannot have a body, so that call gets another status.
function cutBody(status: number): Response {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"player_id":"'));
    },
  });
  return new Response(body, { status: status === 204 ? 200 : status });
}

// Everything that a page, a message or a console could show of a value.
function printed(value: unknown): string {
  return [
    inspect(value, { depth: null, showHidden: true, getters: true }),
    JSON.stringify(value),
    String(value),
  ].join("\n");
}

function assertHoldsNoSecret(value: unknown, message: string): void {
  for (const secret of [id, newId, code]) {
    assert.equal(printed(value).includes(secret.slice(0, 5)), false, message);
  }
}

// Notes whether a call has ended, without waiting for it.
function watch(running: Promise<Outcome<unknown>>): { outcome: Outcome<unknown> | undefined } {
  const seen: { outcome: Outcome<unknown> | undefined } = { outcome: undefined };
  void running.then((outcome) => {
    seen.outcome = outcome;
  });
  return seen;
}

test("the client has ten calls and nothing else", () => {
  const { client } = setUp(never);
  assert.equal(calls.length, 10);
  assert.deepEqual(Object.keys(client).sort(), calls.map(({ name }) => name).sort());
});

test("each call sends exactly its request", async () => {
  for (const { name, start, method, address, bearer, body, answer } of calls) {
    const { server, client } = setUp(async () => answer());
    await start(client);
    const { signal, ...options } = server.sent[0]?.options ?? {};
    assert.ok(signal instanceof AbortSignal, name);
    assert.deepEqual(
      [{ address: server.sent[0]?.address, options }],
      [
        {
          address,
          options: {
            method,
            headers: {
              ...(bearer ? { Authorization: `Bearer ${id}` } : {}),
              ...(body === undefined ? {} : { "Content-Type": "application/json" }),
            },
            credentials: "omit",
            cache: "no-store",
            redirect: "error",
            ...(body === undefined ? {} : { body }),
          },
        },
      ],
      name,
    );
    assert.equal(server.sent.length, 1, name);
  }
});

test("the language, the code and the pathway of a call are those that were given", async () => {
  const { server, client } = setUp(never);
  void client.createProfile("id");
  void client.saveLanguage(profile, "en");
  void client.recoverProfile("000000");
  void client.readLevels(profile, "explorer");
  assert.deepEqual(
    server.sent.map(({ address, options }) => [address, options.body]),
    [
      ["/api/v1/players", '{"language":"id"}'],
      ["/api/v1/players/me", '{"language":"en"}'],
      ["/api/v1/players/recover", '{"code":"000000"}'],
      ["/api/v1/pathways/explorer/levels", undefined],
    ],
  );
});

test("the ID of a level is encoded, so that it stays one part of the address", () => {
  const { server, client } = setUp(never);
  for (const odd of ["a/b", "a?b=1", "a#b", "a%2Fb"]) {
    void client.readLevel(profile, odd);
  }
  assert.deepEqual(
    server.sent.map(({ address }) => address),
    [
      "/api/v1/levels/a%2Fb",
      "/api/v1/levels/a%3Fb%3D1",
      "/api/v1/levels/a%23b",
      "/api/v1/levels/a%252Fb",
    ],
  );
});

test("the body of a run has the level, its version and the program, and nothing beside them", () => {
  const { server, client } = setUp(never);
  // Members that no level and no program has, as an object of a caller could carry them.
  const read = { ...level, version: 7, position: 2 };
  const move = { type: "move", note: "kept out", count: 3, body: [] } as const;
  const repeat = { type: "repeat", count: 2, body: [move], note: "kept out" } as const;
  const extended = { blocks: [repeat, move], note: "kept out" };
  void client.runProgram(profile, read, extended);
  assert.equal(
    server.sent[0]?.options.body,
    '{"level_id":"builder-01","level_version":7,"program":{"blocks":' +
      '[{"type":"repeat","count":2,"body":[{"type":"move"}]},{"type":"move"}]}}',
  );
});

test("the answer of a level or a run is read against what was asked for and sent", async () => {
  const other = setUp(async () => json(200, levelBody));
  assert.deepEqual(await other.client.readLevel(profile, "builder-02"), { kind: "lost" });
  // A block that the program does not have, and a cell outside the grid of the level.
  for (const changes of [{ block: [1] }, { position: { x: 6, y: 0 } }]) {
    const wrong = { ...runBody, steps: [{ ...step, ...changes }] };
    const { client } = setUp(async () => json(200, wrong));
    const outcome = await client.runProgram(profile, level, program);
    assert.deepEqual(outcome, { kind: "lost" }, JSON.stringify(changes));
  }
});

test("the three open calls carry no ID, and no call has one outside the header", async () => {
  assert.deepEqual(
    calls.filter(({ bearer }) => !bearer).map(({ name }) => name),
    ["createProfile", "recoverProfile", "checkHealth"],
  );
  for (const { name, start, bearer, answer } of calls) {
    const { server, client } = setUp(async () => answer());
    await start(client);
    const { address, options } = server.sent[0] ?? {};
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("Authorization"), bearer ? `Bearer ${id}` : null, name);
    headers.delete("Authorization");
    assert.equal(printed([address, options?.body, [...headers]]).includes(id), false, name);
  }
});

interface Route {
  method: string;
  path: string;
  bearer: boolean;
}

// Reads the route table of the Go file. It fails when it finds none.
function readRoutes(source: string): Route[] {
  const table = /return \[\]serverRoute\{\n((?:\t\t\{.*\},\n)+)\t\}/.exec(source)?.[1];
  assert.ok(table !== undefined, "no route table");
  return table
    .trimEnd()
    .split("\n")
    .map((line) => {
      const [, method = "", path = "", handler = ""] =
        /^\t\t\{"([A-Z]+) (\S+)", (.*)\},$/.exec(line) ?? [];
      assert.notEqual(method, "", "a route cannot be read");
      return { method, path, bearer: handler.startsWith("bearer(") };
    });
}

test("each call has a route of the server with the same need for a bearer", (t) => {
  const source = readFileSync(new URL("../../../internal/api/server.go", import.meta.url), "utf8");
  const routes = readRoutes(source);
  for (const { name, method, address, bearer } of calls) {
    const path = address
      .replace("/builder/", "/{pathway}/")
      .replace(`/levels/${levelId}`, "/levels/{id}");
    assert.deepEqual(
      routes.filter((route) => route.method === method && route.path === path),
      [{ method, path, bearer }],
      name,
    );
  }
  assert.throws(() => readRoutes(source.replace("[]serverRoute{", "[]route{")), /no route table/);
  t.diagnostic(`routes: ${routes.length} on the server, ${calls.length} used`);
});

test("the right answer of each call gives its data, and nothing is left running", async () => {
  for (const { name, start, answer, data } of calls) {
    const { server, clock, client } = setUp(async () => answer());
    assert.deepEqual(await start(client), { kind: "success", data }, name);
    assert.equal(clock.running.size, 0, name);
    assert.equal(server.signal.aborted, false, name);
  }
});

test("a creation and a recovery give the handle of the returned ID", async () => {
  const { server, client } = setUp(async ({ address }) =>
    address.endsWith("/recover") ? json(200, { player_id: newId }) : json(201, created),
  );
  const handles: ProfileHandle[] = [];
  for (const outcome of [await client.createProfile("id"), await client.recoverProfile(code)]) {
    assert.ok(outcome.kind === "success");
    handles.push(outcome.data.profile);
    assert.equal(idOfHandle(outcome.data.profile), newId);
  }
  const [first, second] = handles;
  assert.ok(first !== undefined);
  assert.equal(first, second);
  assert.notEqual(first, profile);

  void client.readProfile(first);
  const { headers } = server.sent[2]?.options ?? {};
  assert.equal(new Headers(headers).get("Authorization"), `Bearer ${newId}`);
});

test("the client drops the recovery code of a new profile", async () => {
  const { client } = setUp(async () => json(201, created));
  const outcome = await client.createProfile("id");
  assert.ok(outcome.kind === "success");
  // @ts-expect-error The type has no member for it.
  assert.equal(outcome.data.recoveryCode, undefined);
  assert.deepEqual(Object.keys(outcome.data).sort(), ["avatar", "nickname", "profile"]);
  assertHoldsNoSecret(outcome, "creation");
});

const envelope = (sent: string) => ({ error: { code: sent } });

test("exactly one request is sent for each kind of failure, however long one waits", async () => {
  const lost = { kind: "lost" };
  const failures: [string, () => Promise<Response>, (call: Call) => unknown][] = [
    [
      "401",
      async () => json(401, envelope("unauthorized")),
      ({ bearer }) => (bearer ? { kind: "not-known" } : { kind: "refused", code: "unauthorized" }),
    ],
    [
      "404",
      async () => json(404, envelope("recovery_failed")),
      () => ({ kind: "refused", code: "recovery_failed" }),
    ],
    [
      "429",
      async () => json(429, envelope("rate_limited"), { "Retry-After": "7" }),
      () => ({ kind: "refused", code: "rate_limited", waitSeconds: 7 }),
    ],
    [
      "429 without a header",
      async () => json(429, envelope("recovery_blocked")),
      () => ({ kind: "refused", code: "recovery_blocked", waitSeconds: 60 }),
    ],
    ["500", async () => json(500, envelope("internal_error")), () => lost],
    ["503", async () => json(503, { status: "unavailable" }), () => lost],
    ["HTML", async () => new Response("<!DOCTYPE html><title>Login</title>"), () => lost],
    [
      "an empty body with a wrong status",
      async () => new Response("", { status: 202 }),
      () => lost,
    ],
    ["a network error", () => Promise.reject(new TypeError("Failed to fetch")), () => lost],
    [
      "a function that throws",
      () => {
        throw new TypeError("Illegal invocation");
      },
      () => lost,
    ],
    [
      "a body that breaks off",
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError("network error"));
            },
          }),
        ),
      () => lost,
    ],
  ];
  for (const [failure, answer, expected] of failures) {
    for (const call of calls) {
      const { server, clock, client } = setUp(answer);
      const message = `${call.name}: ${failure}`;
      assert.deepEqual(await call.start(client), expected(call), message);
      assert.equal(clock.running.size, 0, message);
      clock.pass(3_600_000);
      await turn();
      assert.equal(server.sent.length, 1, message);
    }
  }
});

test("a call without an answer ends at its limit, after one request", async () => {
  for (const call of calls) {
    for (const [stage, answer] of [
      ["no headers", never],
      ["no end of the body", async () => cutBody(call.answer().status)],
    ] as const) {
      const { server, clock, client } = setUp(answer);
      const message = `${call.name}: ${stage}`;
      const seen = watch(call.start(client));
      await turn();
      clock.pass(limitOf(call) - 1);
      await turn();
      assert.equal(seen.outcome, undefined, message);
      assert.equal(server.signal.aborted, false, message);
      clock.pass(1);
      await turn();
      assert.deepEqual(seen.outcome, { kind: "lost" }, message);
      assert.equal(server.signal.aborted, true, message);
      clock.pass(3_600_000);
      await turn();
      assert.equal(server.sent.length, 1, message);
      assert.equal(clock.running.size, 0, message);
    }
  }
});

test("a call that changes something waits longer than the server writes an answer", () => {
  const source = readFileSync(
    new URL("../../../cmd/stepwiseserver/serve.go", import.meta.url),
    "utf8",
  );
  const seconds = Number(/WriteTimeout\s*[:=]+\s*(\d+) \* time\.Second/.exec(source)?.[1]);
  assert.equal(seconds, 20);
  for (const call of calls.filter(({ method }) => method !== "GET")) {
    const { server, clock, client } = setUp(never);
    void call.start(client);
    clock.pass(seconds * 1000);
    assert.equal(server.signal.aborted, false, call.name);
  }
});

test("an answer just before the limit counts, and one after it changes nothing", async () => {
  for (const call of calls) {
    for (const late of [false, true]) {
      let answer: (response: Response) => void = () => {};
      const { clock, client } = setUp(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const running = call.start(client);
      clock.pass(limitOf(call) - (late ? 0 : 1));
      answer(call.answer());
      const expected = late ? { kind: "lost" } : { kind: "success", data: call.data };
      assert.deepEqual(await running, expected, call.name);
      await turn();
      assert.equal(clock.running.size, 0, call.name);
    }
  }
});

test("the caller can end a call, before the headers and during the body", async () => {
  assert.equal(endableCalls.length, 7);
  for (const call of endableCalls) {
    for (const answer of [never, async () => cutBody(call.answer().status)]) {
      const { server, clock, client } = setUp(answer);
      const ending = new AbortController();
      const running = call.start(client, ending.signal);
      await turn();
      assert.equal(server.signal.aborted, false, call.name);
      ending.abort(new Error(id));
      const outcome = await running;
      assert.deepEqual(outcome, { kind: "lost" }, call.name);
      assertHoldsNoSecret([outcome, server.signal.reason], call.name);
      assert.equal(server.signal.aborted, true, call.name);
      assert.equal(clock.running.size, 0, call.name);
      clock.pass(3_600_000);
      await turn();
      assert.equal(server.sent.length, 1, call.name);
    }
  }
});

test("a call that was ended before it began sends nothing", async () => {
  for (const call of endableCalls) {
    const { server, clock, client } = setUp(async () => call.answer());
    assert.deepEqual(await call.start(client, AbortSignal.abort()), { kind: "lost" }, call.name);
    assert.equal(server.sent.length, 0, call.name);
    assert.equal(clock.running.size, 0, call.name);
  }
});

test("a creation and a recovery take no signal", () => {
  const { client } = setUp(never);
  const { signal } = new AbortController();
  // @ts-expect-error An ended creation would lose the ID.
  void client.createProfile("id", signal);
  // @ts-expect-error An ended recovery would lose the ID.
  void client.recoverProfile(code, signal);
  assert.equal(client.createProfile.length, 1);
  assert.equal(client.recoverProfile.length, 1);
});

test("a run takes no signal", () => {
  const { client } = setUp(never);
  const { signal } = new AbortController();
  // @ts-expect-error A run is not ended when the child leaves.
  void client.runProgram(profile, level, program, signal);
  assert.equal(client.runProgram.length, 3);
});

test("a finished call leaves the signal of its caller alone", async () => {
  for (const call of endableCalls) {
    const listening = new Set<unknown>();
    const ending = new AbortController();
    const { signal } = ending;
    const add = signal.addEventListener.bind(signal);
    const remove = signal.removeEventListener.bind(signal);
    signal.addEventListener = (type: string, listener: EventListenerOrEventListenerObject) => {
      listening.add(listener);
      add(type, listener);
    };
    signal.removeEventListener = (type: string, listener: EventListenerOrEventListenerObject) => {
      listening.delete(listener);
      remove(type, listener);
    };
    const { server, client } = setUp(async () => {
      assert.equal(listening.size, 1, call.name);
      return call.answer();
    });
    const outcome = await call.start(client, signal);
    assert.equal(listening.size, 0, call.name);
    ending.abort();
    assert.equal(outcome.kind, "success", call.name);
    assert.equal(server.signal.aborted, false, call.name);
  }
});

test("two calls at the same time end each on its own", async () => {
  const { server, clock, client } = setUp(never);
  const ending = new AbortController();
  const first = watch(client.readProfile(profile, ending.signal));
  clock.pass(10_000);
  const second = watch(client.readProfile(profile));
  const third = watch(client.deleteProfile(profile));
  ending.abort();
  await turn();
  assert.deepEqual(
    [first, second, third].map(({ outcome }) => outcome?.kind),
    ["lost", undefined, undefined],
  );
  clock.pass(15_000);
  await turn();
  assert.deepEqual(
    [second, third].map(({ outcome }) => outcome?.kind),
    ["lost", undefined],
  );
  clock.pass(10_000);
  await turn();
  assert.equal(third.outcome?.kind, "lost");
  assert.equal(server.sent.length, 3);
});

test("an object that is no handle gets no request", async () => {
  const madeUp = Object.freeze({}) as ProfileHandle;
  const { server, clock, client } = setUp(async () => json(200, shown));
  for (const running of [
    client.readProfile(madeUp),
    client.saveLanguage(madeUp, "id"),
    client.makeNewCode(madeUp),
    client.deleteProfile(madeUp),
    client.readLevels(madeUp, "explorer"),
    client.readLevel(madeUp, levelId),
    client.runProgram(madeUp, level, program),
  ]) {
    assert.deepEqual(await running, { kind: "lost" });
  }
  assert.equal(server.sent.length, 0);
  assert.equal(clock.running.size, 0);
});

test("no result shows an ID or a cause, whatever the error says", async () => {
  // Only a line break makes the browser's own class refuse a header.
  const broken = handleOfId(`${id}\n${id}`);
  assert.throws(
    () => new Headers({ Authorization: `Bearer ${idOfHandle(broken)}` }),
    (error) => printed(error).includes(id),
  );
  const { client } = setUp(async ({ options }) => {
    new Headers(options.headers);
    return json(200, shown);
  });
  const outcome = await client.readProfile(broken);
  assert.deepEqual(Object.entries(outcome), [["kind", "lost"]]);
  assertHoldsNoSecret(outcome, "Headers");

  for (const call of calls) {
    for (const answer of [
      ({ options }: Sent) => Promise.reject(new Error(printed([options, newId, code]))),
      ({ options }: Sent) => Promise.reject(printed([options, newId, code])),
      async () => json(403, envelope(id)),
      async () => json(500, { ...created, player_id: id }),
      async () => json(401, { error: { code: "unauthorized", player_id: id } }),
      async () => new Response(`<p>${id} ${newId} ${code}</p>`),
    ]) {
      const failed = await call.start(setUp(answer).client);
      assert.notEqual(failed.kind, "success", call.name);
      assertHoldsNoSecret(failed, call.name);
    }
  }
});

test("a success shows no ID, and only a new code shows a code", async () => {
  for (const { name, start, answer } of calls) {
    const { client } = setUp(async () => answer());
    const outcome = await start(client);
    assert.equal(outcome.kind, "success", name);
    assert.equal(printed([outcome, client]).includes(id.slice(0, 5)), false, name);
    assert.equal(printed([outcome, client]).includes(newId.slice(0, 5)), false, name);
    assert.equal(printed(outcome).includes(code), name === "makeNewCode", name);
  }
});

test("the function that sends is called on its own, the given one and the browser's", async (t) => {
  const seen: unknown[] = [];
  // A function of the browser refuses every other value of this.
  function strict(this: unknown, address: string): Promise<Response> {
    seen.push(this, address);
    return Promise.resolve(json(200, { status: "ok" }));
  }
  const clock = new FakeClock();
  assert.equal((await apiClient({ send: strict, clock }).checkHealth()).kind, "success");
  assert.deepEqual(seen, [undefined, "/healthz"]);

  const { mock } = t.mock.method(globalThis, "fetch", strict);
  assert.equal((await apiClient({ clock }).checkHealth()).kind, "success");
  assert.deepEqual(seen, [undefined, "/healthz", undefined, "/healthz"]);
  assert.equal(mock.callCount(), 1);
  const [address, options] = mock.calls[0]?.arguments ?? [];
  assert.equal(address, "/healthz");
  assert.equal(options?.credentials, "omit");
  assert.ok(options?.signal instanceof AbortSignal);
});
