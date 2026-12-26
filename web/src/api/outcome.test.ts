import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { readProfiles } from "../storage/format.ts";
import {
  creationAnswer,
  deletionAnswer,
  type ExpectedAnswer,
  errorCodes,
  healthAnswer,
  levelListAnswer,
  newCodeAnswer,
  type Outcome,
  profileAnswer,
  type ReceivedAnswer,
  readAnswer,
  readRetryAfter,
  recoveryAnswer,
} from "./outcome.ts";

const id = "0123456789abcdef".repeat(2);
const code = "7K2M9X";

type Members = Record<string, unknown>;

function received(status: number, body: unknown, retryAfter: string | null = null): ReceivedAnswer {
  return { status, body: typeof body === "string" ? body : JSON.stringify(body), retryAfter };
}

const envelope = (sent: unknown) => ({ error: { code: sent } });

// Stands for the function that gives a handle for an ID.
const handle = Object.freeze({});
const takeIn = () => handle;

const created = { player_id: id, nickname: "sunny", avatar: "fox", recovery_code: code };
const profile = { nickname: "sunny", avatar: "fox", language: "en" };
const level = {
  id: "ex-01",
  version: 2,
  position: 1,
  state: "solved",
  star: true,
  best_blocks: 4,
};
const openLevel = {
  id: "ex-02",
  version: 1,
  position: 2,
  state: "current",
  star: false,
  best_blocks: null,
};
const list = { pathway: "explorer", levels: [level, openLevel] };

interface Call {
  name: string;
  expected: ExpectedAnswer<unknown>;
  status: number;
  // The answer of the server.
  body: Members | "";
  data: unknown;
}

const openCalls: Call[] = [
  {
    name: "creation",
    expected: creationAnswer(takeIn),
    status: 201,
    body: created,
    data: { profile: handle, nickname: "sunny", avatar: "fox" },
  },
  {
    name: "recovery",
    expected: recoveryAnswer(takeIn),
    status: 200,
    body: { player_id: id },
    data: { profile: handle },
  },
  { name: "health", expected: healthAnswer, status: 200, body: { status: "ok" }, data: "ok" },
];

const bearerCalls: Call[] = [
  { name: "profile", expected: profileAnswer, status: 200, body: profile, data: profile },
  {
    name: "new code",
    expected: newCodeAnswer,
    status: 200,
    body: { recovery_code: code },
    data: { recoveryCode: code },
  },
  { name: "deletion", expected: deletionAnswer, status: 204, body: "", data: "deleted" },
  {
    name: "level list",
    expected: levelListAnswer("explorer"),
    status: 200,
    body: list,
    data: {
      pathway: "explorer",
      levels: [
        { id: "ex-01", version: 2, position: 1, state: "solved", star: true, bestBlocks: 4 },
        { id: "ex-02", version: 1, position: 2, state: "current", star: false, bestBlocks: null },
      ],
    },
  },
];

const calls = [...openCalls, ...bearerCalls];
const callsWithBody = calls.filter((one) => one.body !== "");
const clientErrors = Array.from({ length: 100 }, (_, at) => 400 + at);

// What a proxy, a login page or a cut connection can give.
const brokenBodies = [
  "",
  " ",
  "<!DOCTYPE html><title>Login</title>",
  "unauthorized",
  '{"error":{"code":"unauthorized"}',
  "null",
  "true",
  "401",
  '"unauthorized"',
  "[]",
  "{}",
];

function assertLost(outcome: Outcome<unknown>, message: string): void {
  assert.deepEqual(outcome, { kind: "lost" }, message);
}

test("the right answer of each call is a success with exactly its data", () => {
  for (const { name, expected, status, body, data } of calls) {
    const outcome = readAnswer(received(status, body), expected);
    assert.deepEqual(outcome, { kind: "success", data }, name);
  }
});

test("only the calls for a stored profile carry a bearer", () => {
  assert.deepEqual(
    openCalls.map((one) => one.expected.withBearer),
    openCalls.map(() => false),
  );
  assert.deepEqual(
    bearerCalls.map((one) => one.expected.withBearer),
    bearerCalls.map(() => true),
  );
});

test("each call has exactly one success status", () => {
  for (const { name, expected, status, body } of calls) {
    for (let other = 0; other <= 1000; other += 1) {
      const outcome = readAnswer(received(other, body), expected);
      assert.equal(outcome.kind, other === status ? "success" : "lost", `${name} ${other}`);
    }
  }
});

test("no answer is lost", () => {
  for (const { name, expected } of calls) {
    assertLost(readAnswer(undefined, expected), name);
  }
});

test("HTML, an empty body and wrong JSON are lost, with the success status too", () => {
  for (const body of brokenBodies) {
    for (const { name, expected, status } of callsWithBody) {
      assertLost(readAnswer(received(status, body), expected), `${name}: ${body}`);
    }
    for (const { name, expected } of calls) {
      for (const status of [200, 302, 500, ...clientErrors]) {
        if (status !== expected.status) {
          assertLost(readAnswer(received(status, body), expected), `${name} ${status}: ${body}`);
        }
      }
    }
  }
});

test("a 401 with the server's own code means not known, for a call with a bearer", () => {
  for (const { name, expected } of bearerCalls) {
    const outcome = readAnswer(received(401, envelope("unauthorized")), expected);
    assert.deepEqual(outcome, { kind: "not-known" }, name);
  }
});

test("a 401 of a call without a bearer says nothing about a profile", () => {
  for (const { name, expected } of openCalls) {
    const outcome = readAnswer(received(401, envelope("unauthorized")), expected);
    assert.deepEqual(outcome, { kind: "refused", code: "unauthorized" }, name);
  }
});

test("a 401 that is not from the server never means not known", () => {
  const bodies = [
    ...brokenBodies,
    { code: "unauthorized" },
    { error: "unauthorized" },
    { error: ["unauthorized"] },
    { error: [{ code: "unauthorized" }] },
    { errors: { code: "unauthorized" } },
    { error: {} },
    { error: null },
    { error: { message: "unauthorized" } },
    [envelope("unauthorized")],
    envelope(""),
    envelope(null),
    envelope(401),
    envelope(true),
    envelope(["unauthorized"]),
    envelope({ code: "unauthorized" }),
  ];
  for (const { name, expected } of calls) {
    for (const body of bodies) {
      assertLost(readAnswer(received(401, body), expected), `${name}: ${JSON.stringify(body)}`);
    }
  }
});

test("a 401 with another code never means not known", () => {
  const others = errorCodes.filter((one) => one !== "unauthorized");
  for (const { name, expected } of calls) {
    for (const sent of [...others, "Unauthorized", "UNAUTHORIZED", " unauthorized", "login"]) {
      const outcome = readAnswer(received(401, envelope(sent)), expected);
      assert.equal(outcome.kind, "refused", `${name}: ${sent}`);
    }
  }
});

test("the code unauthorized with another status never means not known", () => {
  for (const { name, expected } of calls) {
    for (let status = 0; status <= 1000; status += 1) {
      if (status !== 401 && status !== expected.status) {
        const outcome = readAnswer(received(status, envelope("unauthorized")), expected);
        const kind = status >= 400 && status <= 499 ? "refused" : "lost";
        assert.equal(outcome.kind, kind, `${name} ${status}`);
      }
    }
  }
});

test("a 5xx is always lost, whatever code it sends", () => {
  for (const { name, expected } of calls) {
    for (let status = 500; status <= 599; status += 1) {
      for (const sent of [...errorCodes, "made_up"]) {
        const outcome = readAnswer(received(status, envelope(sent), "5"), expected);
        assertLost(outcome, `${name} ${status} ${sent}`);
      }
    }
  }
});

test("every code of the server with a 4xx is a refusal with that code", () => {
  const limits: readonly string[] = ["rate_limited", "recovery_blocked"];
  for (const { name, expected } of calls) {
    for (const status of clientErrors) {
      for (const sent of errorCodes) {
        if (status === 401 && sent === "unauthorized" && expected.withBearer) {
          continue;
        }
        const outcome = readAnswer(received(status, envelope(sent), "7"), expected);
        assert.deepEqual(
          outcome,
          limits.includes(sent)
            ? { kind: "refused", code: sent, waitSeconds: 7 }
            : { kind: "refused", code: sent },
          `${name} ${status} ${sent}`,
        );
      }
    }
  }
});

test("a refusal by a limit has a waiting time, also without a readable header", () => {
  for (const sent of ["rate_limited", "recovery_blocked"]) {
    const body = { error: { code: sent, limit: "recovery_ip" } };
    for (const [header, waitSeconds] of [
      ["12", 12],
      [null, 60],
      ["soon", 60],
    ] as const) {
      const outcome = readAnswer(received(429, body, header), recoveryAnswer(takeIn));
      assert.deepEqual(outcome, { kind: "refused", code: sent, waitSeconds });
    }
  }
});

test("an unknown code with a 4xx is a refusal, and its text is not kept", () => {
  for (const sent of ["made_up", "constructor", "__proto__", "toString", id]) {
    for (const { name, expected } of calls) {
      const outcome = readAnswer(received(403, envelope(sent), "7"), expected);
      assert.deepEqual(outcome, { kind: "refused", code: "unknown" }, `${name}: ${sent}`);
    }
  }
});

test("a missing member or one of a wrong type makes a success lost", () => {
  for (const { name, expected, status, body } of callsWithBody) {
    for (const member of Object.keys(body)) {
      const { [member]: _, ...without } = body as Members;
      assertLost(readAnswer(received(status, without), expected), `${name} without ${member}`);
      for (const wrong of [null, true, 7, {}, [], [body]]) {
        const changed = { ...(body as Members), [member]: wrong };
        const outcome = readAnswer(received(status, changed), expected);
        // A list without levels is a right answer.
        if (member === "levels" && Array.isArray(wrong) && wrong.length === 0) {
          assert.equal(outcome.kind, "success");
        } else {
          assertLost(outcome, `${name} ${member}: ${JSON.stringify(wrong)}`);
        }
      }
    }
  }
});

test("one wrong entry makes the whole level list lost, wherever it is", () => {
  const changes: [string, unknown][] = [
    ["id", ""],
    ["id", 1],
    ["version", 0],
    ["version", 1.5],
    ["version", "1"],
    ["position", 0],
    ["position", -1],
    ["position", null],
    ["state", 1],
    ["state", null],
    ["star", "true"],
    ["star", null],
    ["star", 1],
    ["best_blocks", "4"],
    ["best_blocks", -1],
    ["best_blocks", 1.5],
    ["best_blocks", false],
  ];
  const wrongEntries: unknown[] = [
    null,
    "ex-01",
    [level],
    {},
    ...changes.map(([member, value]) => ({ ...level, [member]: value })),
    ...Object.keys(level).map((member) =>
      Object.fromEntries(Object.entries(level).filter(([name]) => name !== member)),
    ),
  ];
  for (const wrong of wrongEntries) {
    for (const levels of [[wrong], [wrong, level], [level, wrong], [level, wrong, openLevel]]) {
      const outcome = readAnswer(received(200, { ...list, levels }), levelListAnswer("explorer"));
      assertLost(outcome, JSON.stringify(levels));
    }
  }
});

test("a level list has the order of the server and any number of levels", () => {
  for (const count of [0, 1, 15]) {
    const levels = Array.from({ length: count }, (_, at) => ({
      ...openLevel,
      id: `level-${count - at}`,
      position: at + 1,
    }));
    const outcome = readAnswer(received(200, { ...list, levels }), levelListAnswer("explorer"));
    assert.ok(outcome.kind === "success");
    assert.deepEqual(
      outcome.data.levels.map((one) => [one.id, one.position, one.state]),
      levels.map((one) => [one.id, one.position, "current"]),
    );
  }
});

test("a level list of another pathway than the one asked for is lost", () => {
  const builder = levelListAnswer("builder");
  assertLost(readAnswer(received(200, list), builder), "explorer for builder");
  const right = readAnswer(received(200, { ...list, pathway: "builder" }), builder);
  assert.ok(right.kind === "success");
  assert.equal(right.data.pathway, "builder");
  for (const pathway of ["builder", "Explorer", ""]) {
    const outcome = readAnswer(received(200, { ...list, pathway }), levelListAnswer("explorer"));
    assertLost(outcome, pathway);
  }
});

test("an unknown state counts as locked, and the known ones stay", () => {
  for (const [sent, state] of [
    ["solved", "solved"],
    ["current", "current"],
    ["locked", "locked"],
    ["open", "locked"],
    ["Solved", "locked"],
    ["", "locked"],
    ["constructor", "locked"],
  ]) {
    const levels = [{ ...level, state: sent }];
    const outcome = readAnswer(received(200, { ...list, levels }), levelListAnswer("explorer"));
    assert.ok(outcome.kind === "success");
    assert.equal(outcome.data.levels[0]?.state, state, sent);
  }
});

test("an unknown language counts as id, and an unknown key stays as it is", () => {
  for (const [sent, language] of [
    ["id", "id"],
    ["en", "en"],
    ["fr", "id"],
    ["EN", "id"],
    ["", "id"],
  ]) {
    const body = { nickname: "zebra", avatar: "", language: sent };
    const outcome = readAnswer(received(200, body), profileAnswer);
    assert.deepEqual(outcome, {
      kind: "success",
      data: { nickname: "zebra", avatar: "", language },
    });
  }
});

test("an additional member changes nothing and is not in the data", () => {
  for (const { name, expected, status, body, data } of callsWithBody) {
    const outcome = readAnswer(received(status, { ...(body as Members), more: 1 }), expected);
    assert.deepEqual(outcome, { kind: "success", data }, name);
  }
  const levels = [{ ...level, solution: [] }];
  const outcome = readAnswer(received(200, { ...list, levels }), levelListAnswer("explorer"));
  assert.ok(outcome.kind === "success");
  assert.equal(Object.hasOwn(outcome.data.levels[0] ?? {}, "solution"), false);
});

test("a player ID passes in the form that the stored list keeps, and only then", () => {
  const taken: string[] = [];
  const keep = (playerId: string) => {
    taken.push(playerId);
    return handle;
  };
  const kept = (value: unknown) =>
    readProfiles(JSON.stringify({ version: 1, profiles: [{ id: value, mark: 1 }] })).profiles
      .length === 1;

  const good = [id, "a".repeat(32), "0".repeat(32)];
  const wrong = [
    "",
    id.slice(1),
    `${id}0`,
    id.toUpperCase(),
    `${id}\n`,
    `\n${id}`,
    ` ${id}`,
    `${id.slice(1)}g`,
    `${id}\n${id}`,
    [id],
    0,
    null,
  ];
  for (const value of [...good, ...wrong]) {
    const right = good.includes(value as string);
    assert.equal(kept(value), right, JSON.stringify(value));
    for (const [expected, body] of [
      [creationAnswer(keep), { ...created, player_id: value }],
      [recoveryAnswer(keep), { player_id: value }],
    ] as const) {
      taken.length = 0;
      const outcome = readAnswer(received(expected.status, body), expected);
      assert.equal(outcome.kind, right ? "success" : "lost", JSON.stringify(value));
      if (outcome.kind === "success") {
        assert.equal(outcome.data.profile, handle);
      }
      assert.deepEqual(taken, right ? [value] : []);
    }
  }
});

test("an ID is taken in only from a whole and right answer with the right status", () => {
  const refuse = () => assert.fail("the ID was taken in");
  for (const answer of [
    received(200, created),
    received(500, created),
    received(401, created),
    received(201, { ...created, nickname: 1 }),
    received(201, { ...created, avatar: undefined }),
    received(201, { ...created, recovery_code: undefined }),
  ]) {
    assertLost(readAnswer(answer, creationAnswer(refuse)), JSON.stringify(answer.status));
  }
  assertLost(readAnswer(received(201, { player_id: id }), recoveryAnswer(refuse)), "recovery");
});

test("the result of a creation has no recovery code", () => {
  const outcome = readAnswer(received(201, created), creationAnswer(takeIn));
  assert.ok(outcome.kind === "success");
  assert.deepEqual(Object.keys(outcome.data).sort(), ["avatar", "nickname", "profile"]);
  assert.equal(inspect(outcome, { depth: null, showHidden: true }).includes(code), false);
});

test("a new code passes only in the form that the keypad can enter", () => {
  for (const right of ["7K2M9X", "000000", "ZZZZZZ", "ABCDEF", "GHJKMN", "PQRSTV", "WXYZ12"]) {
    const outcome = readAnswer(received(200, { recovery_code: right }), newCodeAnswer);
    assert.deepEqual(outcome, { kind: "success", data: { recoveryCode: right } });
  }
  for (const wrong of ["", "7K2M9", "7K2M9XX", "7k2m9x", "7K2M9I", "7K2M9L", "7K2M9O", "7K2M9U"]) {
    assertLost(readAnswer(received(200, { recovery_code: wrong }), newCodeAnswer), wrong);
  }
  assertLost(readAnswer(received(200, { recovery_code: `${code}\n` }), newCodeAnswer), "line");
});

test("no outcome shows an ID, wherever the server sends it", () => {
  const bodies: unknown[] = [
    id,
    created,
    { player_id: id },
    { ...created, player_id: `${id}0` },
    envelope(id),
    { error: { code: "unauthorized", player_id: id } },
    { error: { code: "rate_limited", limit: id } },
    `<p>${id}</p>`,
  ];
  for (const { name, expected } of calls) {
    for (const status of [200, 201, 204, 401, 404, 429, 500]) {
      for (const body of bodies) {
        const outcome = readAnswer(received(status, body, id), expected);
        for (const shown of [
          inspect(outcome, { depth: null, showHidden: true }),
          JSON.stringify(outcome),
        ]) {
          assert.equal(shown.includes(id.slice(0, 8)), false, `${name} ${status}`);
        }
      }
    }
  }
});

test("Retry-After in whole seconds is taken as it is", () => {
  for (const [header, seconds] of [
    ["0", 0],
    ["1", 1],
    ["007", 7],
    ["60", 60],
    ["600", 600],
  ] as const) {
    assert.equal(readRetryAfter(header), seconds, header);
  }
});

test("a missing or unreadable Retry-After gives 60 seconds", () => {
  const unreadable = [
    null,
    "",
    " ",
    "-5",
    "+5",
    "12.5",
    "1e3",
    "0x10",
    "5 s",
    " 5",
    "5\n",
    "5, 5",
    "1_000",
    "NaN",
    "Infinity",
    "٣",
    "Thu, 24 Dec 2026 10:00:00 GMT",
  ];
  for (const header of unreadable) {
    assert.equal(readRetryAfter(header), 60, JSON.stringify(header));
  }
});

test("a very large Retry-After ends at a wait that a timer of the browser can take", () => {
  const longest = readRetryAfter("9".repeat(400));
  assert.equal(longest, 2_000_000);
  assert.ok(longest * 1000 <= 2 ** 31 - 1);
  assert.equal(readRetryAfter("2000001"), longest);
  assert.equal(readRetryAfter("1999999"), 1_999_999);
});
