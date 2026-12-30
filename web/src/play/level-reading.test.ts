import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { apiClient, type Send } from "../api/client.ts";
import { errorCodes, type Outcome } from "../api/outcome.ts";
import type { Level } from "../api/play-answers.ts";
import { FakeClient } from "../app/fakes.ts";
import { screenNavigation } from "../app/navigation.ts";
import { appState, type OpenLevel, type PageWindow } from "../app/state.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { keptPrograms, type ReadLevel } from "./kept-programs.ts";
import {
  type LevelReading,
  type LevelReadingParts,
  type LevelReadingState,
  levelReading,
} from "./level-reading.ts";
import { type Block, blockTypes, type Program } from "./program.ts";

// Two players. Handles are compared by identity: for a deep comparison all of them are equal.
const [a, b] = ["a", "b"].map((one) => handleOfId(one.repeat(32))) as [
  ProfileHandle,
  ProfileHandle,
];
const nameOf = (profile: unknown) => (profile === a ? "a" : profile === b ? "b" : "nobody");

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
const program = (...blocks: Block[]): Program => ({ blocks });

// A level as it was tapped on the map.
const tapped = (position: number, version = 1): OpenLevel => ({
  ...{ id: `level-${position}`, version, position, pathway: "explorer" },
});

// The same level as it was read. It allows everything unless a test says otherwise.
const level = (position: number, changes: Partial<Level> = {}): Level => ({
  ...{ id: `level-${position}`, version: 1, pathway: "explorer" },
  ...{ grid: { width: 5, height: 5 }, walls: [], start: { x: 0, y: 0, direction: "east" } },
  ...{ goal: { x: 2, y: 0 }, allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 },
  ...{ starTarget: null, ...changes },
});

const read = (data: Level) => ({ kind: "success", data }) as const;
const notKnown = { kind: "not-known" } as const;
const lost = { kind: "lost" } as const;
const unknownLevel = { kind: "refused", code: "unknown_level" } as const;

const nothing: LevelReadingState = { kind: "nothing" };
const reading: LevelReadingState = { kind: "reading" };
const notReadable: LevelReadingState = { kind: "not-readable" };
const gone: LevelReadingState = { kind: "gone" };
const opened = (data: Level, kept = program(), dropped = false): LevelReadingState => ({
  ...{ kind: "level", level: data, program: kept, dropped },
});

// The whole app with a replaced browser, as one page has it, with the kept programs and the
// reading beside it.
function openApp() {
  const clock = new FakeClock();
  const browser = Object.assign(new EventTarget(), {
    localStorage: new FakeStorage(),
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  // The app state reads levels too. Its readings go to a client that nobody answers, so that the
  // calls of the reading below are told from them.
  const app = appState(browser as unknown as PageWindow, {
    ...fake.client,
    readLevel: new FakeClient().client.readLevel,
  });
  app.listen((change) => change());
  const kept = keptPrograms(app.screens);
  // Every question about the kept programs.
  const asked: { readonly whom: string; readonly level: ReadLevel }[] = [];
  const parts: LevelReadingParts = {
    client: fake.client,
    screens: app.screens,
    place: app.place,
    kept: {
      opening(player, at) {
        asked.push({ whom: nameOf(player), level: at });
        return kept.opening(player, at);
      },
    },
    markUnknown: app.cards.markUnknown,
  };
  const levels = levelReading(parts);
  // What a listener of the screens finds before the reading has been asked for, and after.
  const before: LevelReadingState[] = [];
  const after: LevelReadingState[] = [];
  app.screens.onChange(() => before.push(levels.state()));
  app.screens.onChange(() => levels.readLevel());
  app.screens.onChange(() => after.push(levels.state()));
  const reads = () => fake.calls.filter(({ name }) => name === "readLevel");
  return {
    ...{ app, browser, clock, kept, asked, levels, before, after, reads },
    // A player taps a level on the map, as a child does.
    open(player: ProfileHandle, position: number, version = 1) {
      app.screens.open("pathway", player);
      app.place.openMap("explorer");
      app.place.openLevel(tapped(position, version));
    },
    // For whom and for which level the reads were sent, in this order.
    sent: () => reads().map(({ given: [whom, id] }) => [nameOf(whom), id]),
    // Answers the read that was sent at this place, whatever came before it.
    async answer(at: number, outcome: Outcome<Level>) {
      const call = reads()[at];
      assert.ok(call !== undefined && !call.answered, `no read ${at} waits`);
      call.answer(outcome);
      await nextTurn();
    },
    place: () => `${app.screens.shown().screen} of ${nameOf(app.screens.shown().profile)}`,
    marked: (player: ProfileHandle) => app.cards.stateOf(player).kind === "unknown",
  };
}

type App = ReturnType<typeof openApp>;

const fromPageCache = ({ browser }: App) => {
  browser.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
};
const toMapAndLevel = (position: number) => (one: App) => {
  one.app.screens.goBack("map");
  one.app.place.openLevel(tapped(position));
};

// The ways on which the visit of the first level is left. The player a began on it.
const ways: Readonly<Record<string, (one: App) => void>> = {
  "to the map": ({ app }) => app.screens.goBack("map"),
  "to the settings": ({ app }) => app.screens.open("settings", a),
  "to another level": toMapAndLevel(2),
  "to a new visit of the same level": toMapAndLevel(1),
  "out of the page cache": fromPageCache,
  "to the start screen": ({ app }) => app.screens.open("start"),
  "to another player": (one) => {
    one.app.screens.open("start");
    one.open(b, 1);
  },
};

// An answer that would drop every kept program, if it reached the kept programs.
const strict = read(level(1, { version: 9, allowedBlocks: [], maxBlocks: 1 }));

test("level reading: opening a level asks once for that level of that player, and gives it as it came", async () => {
  const one = openApp();
  one.app.screens.open("pathway", b);
  one.app.place.openMap("explorer");
  assert.deepEqual(one.sent(), []);
  assert.equal(one.levels.state().kind, "nothing");
  one.app.place.openLevel(tapped(2));
  assert.deepEqual(one.sent(), [["b", "level-2"]]);
  assert.equal(one.reads()[0]?.given.length, 2);
  // Whoever is told of the new screen finds that it is being read.
  assert.deepEqual([one.before.at(-1), one.after.at(-1)], [reading, reading]);

  let told = 0;
  one.levels.onChange(() => {
    told += 1;
  });
  const data = level(2, { walls: [{ x: 1, y: 1 }], allowedBlocks: ["move"], starTarget: 2 });
  await one.answer(0, read(data));
  const state = one.levels.state();
  assert.deepEqual(state, opened(data));
  assert.equal(state.kind === "level" && state.level, data);
  assert.equal(one.levels.state(), state);
  assert.equal(told, 1);
  assert.deepEqual(one.asked, [{ whom: "b", level: data }]);
  assert.equal(one.asked[0]?.level, data);
});

test("level reading: however often it is asked and whatever happens, a visit sends one read", async () => {
  for (const outcome of [read(level(1)), lost, unknownLevel]) {
    const one = openApp();
    one.open(a, 1);
    const disturb = async () => {
      one.levels.readLevel();
      one.browser.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
      await one.app.actions.run("language", a, async () => {});
      one.clock.pass(3_600_000);
      await nextTurn();
      one.levels.readLevel();
    };
    await disturb();
    await one.answer(0, outcome);
    const state = one.levels.state();
    await disturb();
    assert.equal(one.levels.state(), state);
    assert.deepEqual(one.sent(), [["a", "level-1"]]);
  }
});

test("level reading: a new visit begins with reading and never gives what the visit before had", async () => {
  const next: Readonly<Record<string, [(one: App) => void, number]>> = {
    "the next level, opened from the level screen": [
      ({ app }) => app.place.openLevel(tapped(2)),
      2,
    ],
    "another level from the map": [toMapAndLevel(2), 2],
    "the same level again": [toMapAndLevel(1), 1],
    "out of the page cache": [fromPageCache, 1],
  };
  for (const [name, [go, position]] of Object.entries(next)) {
    for (const outcome of [read(level(1)), lost, unknownLevel]) {
      const one = openApp();
      one.open(a, 1);
      await one.answer(0, outcome);
      one.before.length = 0;
      one.after.length = 0;
      go(one);
      // Before the new read was asked for, after it, and now. The map has nothing of a level.
      const found = [...one.before, ...one.after, one.levels.state()];
      assert.deepEqual([one.before.at(-1), one.after.at(-1)], [reading, reading], name);
      assert.ok(
        found.every(({ kind }) => kind === "reading" || kind === "nothing"),
        `${name}: ${JSON.stringify(found)}`,
      );
      assert.deepEqual(
        one.sent(),
        [
          ["a", "level-1"],
          ["a", `level-${position}`],
        ],
        name,
      );
      const data = level(position, { version: 2 });
      await one.answer(1, read(data));
      assert.deepEqual(one.levels.state(), opened(data), name);
    }
  }
});

test("level reading: the version is that of the answer, not that of the map, for a run and for the kept programs", async () => {
  const one = openApp();
  one.app.screens.open("pathway", a);
  // The program reached the goal on the second version, which the map has not seen yet.
  one.kept.keep(a, "level-1", program(move));
  one.kept.noteSuccess(a, "level-1", 2, program(move));
  one.open(a, 1, 1);
  const data = level(1, { version: 2 });
  await one.answer(0, read(data));
  const state = one.levels.state();
  assert.ok(state.kind === "level");
  assert.equal(state.level, data);
  assert.equal(state.level.version, 2);
  assert.equal(one.asked[0]?.level, data);
  // So the solved program is not given again.
  assert.deepEqual(state, opened(data));
});

test("level reading: an unknown level is gone, and nothing reads it again in this visit", async () => {
  // At the first read of a visit, and at a second one.
  for (const again of [false, true]) {
    const one = openApp();
    one.open(a, 1);
    if (again) {
      await one.answer(0, read(level(1)));
      one.levels.readAgain();
    }
    await one.answer(again ? 1 : 0, unknownLevel);
    assert.deepEqual(one.levels.state(), gone);
    const count = one.sent().length;
    const asked = one.asked.length;
    one.levels.readAgain();
    one.levels.readLevel();
    one.levels.readAgain();
    await nextTurn();
    assert.equal(one.sent().length, count);
    assert.equal(one.asked.length, asked);
    assert.deepEqual(one.levels.state(), gone);
    assert.equal(one.place(), "level of a");
    // Another visit reads once, as every visit does.
    toMapAndLevel(1)(one);
    assert.equal(one.sent().length, count + 1);
    assert.deepEqual(one.levels.state(), reading);
  }
});

test("level reading: every other refusal and a lost answer are not readable, with one read for each tap", async () => {
  const codes = [...errorCodes, "unknown" as const].filter((code) => code !== "unknown_level");
  const others: Outcome<Level>[] = [
    lost,
    ...codes.map(
      (code): Outcome<Level> =>
        code === "rate_limited" || code === "recovery_blocked"
          ? { kind: "refused", code, waitSeconds: 60 }
          : { kind: "refused", code },
    ),
  ];
  const one = openApp();
  one.open(a, 1);
  for (const [at, outcome] of others.entries()) {
    const name = JSON.stringify(outcome);
    await one.answer(at, outcome);
    assert.deepEqual(one.levels.state(), notReadable, name);
    assert.equal(one.place(), "level of a", name);
    // Nothing is read again by itself.
    one.levels.readLevel();
    one.clock.pass(3_600_000);
    await nextTurn();
    assert.equal(one.sent().length, at + 1, name);
    one.levels.readAgain();
    assert.deepEqual(one.levels.state(), reading, name);
    one.levels.readAgain();
    assert.equal(one.sent().length, at + 2, name);
  }
  assert.deepEqual(one.asked, []);
  const data = level(1);
  await one.answer(others.length, read(data));
  assert.deepEqual(one.levels.state(), opened(data));
  assert.equal(one.asked.length, 1);
});

test("level reading: while a read waits, no tap and no screen sends another one", async () => {
  const one = openApp();
  one.open(a, 1);
  const tap = () => {
    one.levels.readAgain();
    one.levels.readLevel();
    one.levels.readAgain();
  };
  tap();
  assert.equal(one.sent().length, 1);
  await one.answer(0, read(level(1)));
  // Two taps on the control that reads the level again.
  tap();
  assert.equal(one.sent().length, 2);
  tap();
  assert.equal(one.sent().length, 2);
  await one.answer(1, lost);
  assert.deepEqual(one.levels.state(), notReadable);
});

test("level reading: after a level was read, a tap reads it again, without the older one meanwhile", async () => {
  const one = openApp();
  one.open(a, 1);
  const old = level(1);
  await one.answer(0, read(old));
  const first = one.levels.state();
  const seen: LevelReadingState[] = [];
  one.levels.onChange(() => seen.push(one.levels.state()));
  // As after a run that the server refused, because the level has a new version.
  one.levels.readAgain();
  assert.deepEqual(one.levels.state(), reading);
  assert.deepEqual(one.sent(), [
    ["a", "level-1"],
    ["a", "level-1"],
  ]);
  const data = level(1, { version: 2 });
  await one.answer(1, read(data));
  assert.deepEqual(seen, [reading, opened(data)]);
  assert.notEqual(one.levels.state(), first);
  // Once for each answer that counts.
  assert.equal(one.asked.length, 2);
  assert.equal(one.asked[0]?.level, old);
  assert.equal(one.asked[1]?.level, data);
});

test("level reading: an answer of an earlier visit changes nothing and does not reach the kept programs", async () => {
  const late = { "a level": strict, "no answer": lost, "an unknown level": unknownLevel };
  for (const [way, leave] of Object.entries(ways)) {
    for (const [name, outcome] of Object.entries(late)) {
      const at = `${name}, the child ${way}`;
      const one = openApp();
      one.open(a, 1);
      one.kept.keep(a, "level-1", program(move));
      leave(one);
      const state = one.levels.state();
      const visit = one.app.screens.shown();
      let told = 0;
      one.levels.onChange(() => {
        told += 1;
      });
      await one.answer(0, outcome);
      assert.deepEqual(one.asked, [], at);
      assert.equal(one.levels.state(), state, at);
      assert.equal(one.app.screens.shown(), visit, at);
      assert.equal(told, 0, at);
      // The program is still there, unless the child has changed the player (GR-K2).
      if (way !== "to the start screen" && way !== "to another player") {
        assert.deepEqual(one.kept.opening(a, level(1)).program, program(move), at);
      }
    }
  }
});

test("level reading: an answer of an earlier visit changes nothing after the own one either", async () => {
  let newReads = 0;
  for (const [way, leave] of Object.entries(ways)) {
    for (const outcome of [strict, lost, unknownLevel]) {
      const one = openApp();
      one.open(a, 1);
      leave(one);
      const own = one.sent()[1];
      if (own === undefined) {
        continue;
      }
      newReads += 1;
      const data = level(own[1] === "level-2" ? 2 : 1, { version: 3 });
      await one.answer(1, read(data));
      const state = one.levels.state();
      await one.answer(0, outcome);
      assert.equal(one.levels.state(), state, way);
      assert.deepEqual(state, opened(data), way);
      assert.deepEqual(one.asked, [{ whom: own[0], level: data }], way);
    }
  }
  // Four of the ways lead to another visit of a level, each with three late answers.
  assert.equal(newReads, 12);
});

test("level reading: an unknown player gets a marked card, also from a late answer, and only that player is moved", async () => {
  const all: typeof ways = { "stays on the level": () => {}, ...ways };
  for (const [way, leave] of Object.entries(all)) {
    for (const again of [false, true]) {
      const one = openApp();
      one.open(a, 1);
      if (again) {
        await one.answer(0, read(level(1)));
        one.levels.readAgain();
      }
      leave(one);
      const shown = one.place();
      const visit = one.app.screens.shown();
      // The read was not ended when the child left, so its answer still comes (WR-C8).
      await one.answer(again ? 1 : 0, notKnown);
      assert.deepEqual([one.marked(a), one.marked(b)], [true, false], way);
      const isOpen = shown.endsWith(" of a");
      assert.equal(one.place(), isOpen ? "start of nobody" : shown, way);
      if (!isOpen) {
        assert.equal(one.app.screens.shown(), visit, way);
      }
      assert.equal(one.asked.length, again ? 1 : 0, way);
    }
  }
});

test("level reading: a kept program that fits is given with its level", async () => {
  const one = openApp();
  one.app.screens.open("pathway", a);
  const built = program(move, repeat(2, left));
  one.kept.keep(a, "level-1", built);
  one.open(a, 1);
  const data = level(1);
  await one.answer(0, read(data));
  assert.deepEqual(one.levels.state(), opened(data, built));
});

// Each way in which a program can stop fitting (GR-K5).
for (const [way, built, changes] of [
  ["blocks", program(move, repeat(2, left)), { allowedBlocks: ["move", "repeat"] }],
  ["nesting", program(repeat(2, repeat(3, move))), { nestingAllowed: false }],
  ["length", program(move, move, move), { maxBlocks: 2 }],
] as const) {
  test(`level reading: a kept program that no longer fits by ${way} is not given, and that is said`, async () => {
    const one = openApp();
    one.app.screens.open("pathway", a);
    one.kept.keep(a, "level-1", built);
    one.open(a, 1);
    const data = level(1, { version: 2, ...changes });
    await one.answer(0, read(data));
    assert.deepEqual(one.levels.state(), opened(data, program(), true));
  });
}

test("level reading: a kept program that still fits a changed level is given, and nothing is said", async () => {
  const one = openApp();
  one.app.screens.open("pathway", a);
  const built = program(move, repeat(9, move));
  one.kept.keep(a, "level-1", built);
  one.open(a, 1);
  const data = level(1, {
    ...{ version: 2, allowedBlocks: ["move", "repeat"], nestingAllowed: false, maxBlocks: 3 },
  });
  await one.answer(0, read(data));
  assert.deepEqual(one.levels.state(), opened(data, built));
});

test("level reading: after a run that came too late, the program comes back if it fits, and else that is said", async () => {
  const built = program(move, repeat(2, left));
  for (const [changes, wanted, dropped] of [
    [{}, built, false],
    [{ maxBlocks: 2 }, program(), true],
  ] as const) {
    const one = openApp();
    one.open(a, 1);
    await one.answer(0, read(level(1)));
    // The child builds, and each change is kept.
    one.kept.keep(a, "level-1", built);
    one.levels.readAgain();
    // A read that fails takes nothing away.
    await one.answer(1, lost);
    assert.deepEqual(one.levels.state(), notReadable);
    assert.equal(one.asked.length, 1);
    one.levels.readAgain();
    const data = level(1, { version: 2, ...changes });
    await one.answer(2, read(data));
    assert.deepEqual(one.levels.state(), opened(data, wanted, dropped));
  }
});

test("level reading: without a play screen of a level there is nothing, and nothing is read", () => {
  const one = openApp();
  one.levels.readLevel();
  one.levels.readAgain();
  // Also the screen of a level for which no level was tapped.
  for (const screen of ["map", "pathway", "settings", "level", "deletion"] as const) {
    one.app.screens.open(screen, a);
    one.levels.readAgain();
    assert.deepEqual(one.levels.state(), nothing, screen);
  }
  assert.deepEqual(one.sent(), []);
});

test("level reading: a visit that has not asked yet is being read, and only a read can be done again", () => {
  const screens = screenNavigation();
  const fake = new FakeClient();
  const levels = levelReading({
    client: fake.client,
    screens,
    place: { level: () => tapped(1) },
    kept: keptPrograms(screens),
    markUnknown: () => {},
  });
  screens.open("level", a);
  assert.deepEqual(levels.state(), reading);
  levels.readAgain();
  assert.deepEqual(fake.names(), []);
  levels.readLevel();
  assert.deepEqual(fake.names(), ["readLevel"]);
});

test("level reading: whoever listens is told of each change, until it goes", async () => {
  const one = openApp();
  one.open(a, 1);
  const seen: string[] = [];
  const stop = one.levels.onChange(() => seen.push(one.levels.state().kind));
  await one.answer(0, lost);
  one.levels.readAgain();
  await one.answer(1, read(level(1)));
  assert.deepEqual(seen, ["not-readable", "reading", "level"]);
  stop();
  one.levels.readAgain();
  await one.answer(2, lost);
  assert.equal(seen.length, 3);
});

// The real client behind the reading, with a replaced way to the server.
function openClient(reply: () => Promise<Response>) {
  const clock = new FakeClock();
  const screens = screenNavigation();
  screens.open("level", a);
  // The method of each request and the last part of its address, which names the level.
  const requests: [method: string | undefined, last: string | undefined][] = [];
  const send: Send = (address, options) => {
    requests.push([options.method, address.split("/").at(-1)]);
    return reply();
  };
  const marked: string[] = [];
  const levels = levelReading({
    client: apiClient({ send, clock }),
    screens,
    place: { level: () => tapped(1) },
    kept: keptPrograms(screens),
    markUnknown: (profile) => marked.push(nameOf(profile)),
  });
  return { clock, levels, requests, marked };
}

// The state after the answer of the real client has been taken. A fault that leaves it at
// "reading" does not hang the test.
async function settled(levels: LevelReading): Promise<LevelReadingState> {
  for (let turn = 0; turn < 20 && levels.state().kind === "reading"; turn += 1) {
    await nextTurn();
  }
  return levels.state();
}

const replyWith = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const refusal = (code: string) => ({ error: { code } });

// One level as the server writes it. Its version is not that of the map.
const written = {
  ...{ schema_version: 1, id: "level-1", version: 3, pathway: "explorer" },
  ...{ grid: { width: 5, height: 5 }, walls: [], start: { x: 0, y: 0, direction: "east" } },
  ...{ goal: { x: 2, y: 0 }, allowed_blocks: ["move"], nesting_allowed: false, max_blocks: 12 },
};

test("level reading: with the real client a visit is one request, and only unknown_level is gone", async () => {
  const replies: Readonly<Record<string, [() => Promise<Response>, string]>> = {
    "the level": [replyWith(200, written), "level"],
    "no such level": [replyWith(404, refusal("unknown_level")), "gone"],
    "no such address": [replyWith(404, refusal("not_found")), "not-readable"],
    "a code that the app does not know": [replyWith(404, refusal("retired")), "not-readable"],
    "a server error with that code": [replyWith(500, refusal("unknown_level")), "not-readable"],
    "a page of a proxy": [replyWith(404, "<html></html>"), "not-readable"],
    "another level": [replyWith(200, { ...written, id: "level-2" }), "not-readable"],
    "a wrong form": [replyWith(200, "{}"), "not-readable"],
    "the network fails": [() => Promise.reject(new TypeError("failed")), "not-readable"],
  };
  const request = [["GET", "level-1"]];
  for (const [name, [reply, kind]] of Object.entries(replies)) {
    const { levels, requests, marked } = openClient(reply);
    levels.readLevel();
    levels.readLevel();
    const state = await settled(levels);
    assert.equal(state.kind, kind, name);
    assert.equal(state.kind === "level" ? state.level.version : 0, kind === "level" ? 3 : 0, name);
    assert.deepEqual(requests, request, name);
    assert.deepEqual(marked, [], name);
  }

  const unknown = openClient(replyWith(401, refusal("unauthorized")));
  unknown.levels.readLevel();
  await settled(unknown.levels);
  assert.deepEqual(unknown.marked, ["a"]);

  // No answer at all: the reading ends at the time limit of a reading.
  const silent = openClient(() => new Promise(() => {}));
  silent.levels.readLevel();
  silent.clock.pass(14_999);
  await nextTurn();
  assert.deepEqual(silent.levels.state(), reading);
  silent.clock.pass(1);
  assert.deepEqual(await settled(silent.levels), notReadable);
  assert.deepEqual(silent.requests, request);
});
