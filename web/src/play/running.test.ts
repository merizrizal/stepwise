import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { apiClient, type Send } from "../api/client.ts";
import type { Outcome } from "../api/outcome.ts";
import type { JudgedRun, Level, RunOutcome } from "../api/play-answers.ts";
import { FakeClient } from "../app/fakes.ts";
import { screenNavigation } from "../app/navigation.ts";
import { runningActions } from "../app/ownership.ts";
import { appState, type PageWindow } from "../app/state.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { keptPrograms } from "./kept-programs.ts";
import { type Block, blockTypes, type Program } from "./program.ts";
import {
  type ProgramRunEnd,
  type ProgramRunResult,
  type ProgramRuns,
  type ProgramRunsParts,
  programRuns,
  type RunAction,
} from "./running.ts";

// Two players. Handles are compared by identity: for a deep comparison all of them are equal.
const [a, b] = ["a", "b"].map((one) => handleOfId(one.repeat(32))) as [
  ProfileHandle,
  ProfileHandle,
];
const nameOf = (profile: ProfileHandle | undefined) =>
  profile === a ? "a" : profile === b ? "b" : "nobody";

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const program = (...blocks: Block[]): Program => ({ blocks });
// The program of a tap.
const tapped = program(move, { type: "repeat", count: 3, body: [left] });

const level = (position: number, changes: Partial<Level> = {}): Level => ({
  ...{ id: `level-${position}`, version: 1, pathway: "explorer" },
  ...{ grid: { width: 5, height: 5 }, walls: [], start: { x: 0, y: 0, direction: "east" } },
  ...{ goal: { x: 2, y: 0 }, allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 },
  ...{ starTarget: null, ...changes },
});
const first = level(1);
const second = level(2);

const judged = (outcome: RunOutcome, more: Partial<JudgedRun> = {}): JudgedRun => ({
  ...{ outcome, star: false, blockCount: 3, steps: [] },
  ...more,
});
const answered = (outcome: RunOutcome) => ({ kind: "success", data: judged(outcome) }) as const;
const notKnown = { kind: "not-known" } as const;
const lost = { kind: "lost" } as const;
const outdated = { kind: "refused", code: "level_version_outdated" } as const;
const limited = (waitSeconds: number) =>
  ({ kind: "refused", code: "rate_limited", waitSeconds }) as const;

// The two results of a tap that sends nothing.
const running: ProgramRunResult = { kind: "not-sent", reason: "running" };
const waiting: ProgramRunResult = { kind: "not-sent", reason: "waiting" };

// The end of a run, or "still runs": no test waits for a promise that a fault leaves open.
function endOf(run: Promise<ProgramRunEnd>): Promise<ProgramRunEnd | "still runs"> {
  return Promise.race([run, nextTurn("still runs" as const)]);
}

// The whole app with a replaced browser, as one page has it, with its kept programs and the
// runs beside it. Only a tap of a test sends a run.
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
  const app = appState(browser as unknown as PageWindow, fake.client);
  app.listen((change) => change());
  const kept = keptPrograms(app.screens);
  // What the kept programs were told.
  const noted: { whom: string; level: string; version: number; program: Program }[] = [];
  const parts: ProgramRunsParts = {
    client: fake.client,
    screens: app.screens,
    actions: runningActions<RunAction>(),
    kept: {
      noteSuccess(player, levelId, version, sent) {
        noted.push({ whom: nameOf(player), level: levelId, version, program: sent });
        kept.noteSuccess(player, levelId, version, sent);
      },
    },
    markUnknown: app.cards.markUnknown,
    clock,
  };
  const runs: ProgramRuns = programRuns(parts);
  const sentRuns = () => fake.calls.filter(({ name }) => name === "runProgram");
  return {
    ...{ app, browser, clock, kept, noted, runs, sentRuns },
    // Opens a level for a player, as a child does.
    open(player: ProfileHandle, at: Level = first) {
      app.screens.open("pathway", player);
      app.place.openMap(at.pathway);
      app.place.openLevel({ id: at.id, version: at.version, position: 1, pathway: at.pathway });
    },
    // Answers the run that was sent at this place, whatever came before it.
    async answer(at: number, outcome: Outcome<JudgedRun>) {
      const call = sentRuns()[at];
      assert.ok(call !== undefined && !call.answered, `no run ${at} waits`);
      call.answer(outcome);
      await nextTurn();
    },
    place: () => `${app.screens.shown().screen} of ${nameOf(app.screens.shown().profile)}`,
    marked: (player: ProfileHandle) => app.cards.stateOf(player).kind === "unknown",
  };
}

type App = ReturnType<typeof openApp>;

// Where the child is when the answer comes. The player a began on the first level.
const stays = "stays on the level";
const fromPageCache = ({ browser }: App) => {
  browser.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
};
const toOtherPlayer = (one: App) => {
  one.app.screens.open("start");
  one.open(b);
};
const ways: Readonly<Record<string, (one: App) => void>> = {
  [stays]: () => {},
  "to the map": ({ app }) => app.screens.goBack("map"),
  "to the settings": ({ app }) => app.screens.open("settings", a),
  "to another level": (one) => {
    one.app.screens.goBack("map");
    one.open(a, second);
  },
  "to a new visit of the level": (one) => {
    one.app.screens.goBack("map");
    one.open(a);
  },
  "out of the page cache": fromPageCache,
  "to the start screen": ({ app }) => app.screens.open("start"),
  "to another player": toOtherPlayer,
};

// The player a runs on the first level, the child goes the given way, and the answer comes.
async function answeredAfter(leave: (one: App) => void, outcome: Outcome<JudgedRun>) {
  const one = openApp();
  one.open(a);
  const run = one.runs.run(a, first, tapped);
  leave(one);
  const before = { place: one.place(), visit: one.app.screens.shown().number };
  await one.answer(0, outcome);
  return { one, before, end: await endOf(run) };
}

test("running: five taps at once send one run, and only the first gets its answer", async () => {
  const one = openApp();
  one.open(a);
  assert.equal(one.runs.isBusy(a), false);
  const tap = () => one.runs.run(a, first, tapped);
  const initial = tap();
  const others = [tap(), tap(), tap(), tap()];
  assert.equal(one.sentRuns().length, 1);
  assert.equal(one.runs.isBusy(a), true);
  for (const other of others) {
    assert.deepEqual(await endOf(other), { result: running, here: true });
  }
  assert.equal(await endOf(initial), "still runs");

  const outcome = answered("ended_short");
  await one.answer(0, outcome);
  assert.deepEqual(await endOf(initial), { result: outcome, here: true });
  assert.equal(one.runs.isBusy(a), false);
  assert.equal(one.sentRuns().length, 1);
  void tap();
  assert.equal(one.sentRuns().length, 2);
});

test("running: a tap sends the program of that moment for the level that was read, with its version", () => {
  const one = openApp();
  const at = level(2, { version: 7 });
  one.open(a, at);
  void one.runs.run(a, at, tapped);
  const [call, ...others] = one.sentRuns();
  assert.deepEqual(others, []);
  assert.equal(call?.given.length, 3);
  assert.equal(call?.given[0], a);
  assert.equal(call?.given[1], at);
  assert.equal(call?.given[2], tapped);
});

test("running: the outcome, the star and the count are those of the answer, also when they fit nothing", async () => {
  // The server says that the goal was reached, although the only step ends beside it.
  const data = judged("reached_goal", {
    star: true,
    blockCount: 99,
    steps: [{ step: 1, block: [0], event: "moved", position: { x: 1, y: 0 }, direction: "east" }],
  });
  const one = openApp();
  one.open(a);
  const run = one.runs.run(a, first, tapped);
  await one.answer(0, { kind: "success", data });
  const end = await endOf(run);
  assert.ok(end !== "still runs" && end.result.kind === "success");
  assert.equal(end.result.data, data);
  assert.equal(one.noted.length, 1);
});

test("running: a run is not ended by leaving, and until its answer no visit of that player can send", async () => {
  const one = openApp();
  one.open(a);
  void one.runs.run(a, first, tapped);
  for (const at of [first, second]) {
    one.app.screens.goBack("map");
    one.open(a, at);
    assert.equal(one.runs.isBusy(a), true, at.id);
    assert.deepEqual(await endOf(one.runs.run(a, at, tapped)), { result: running, here: true });
  }
  assert.equal(one.sentRuns().length, 1);
  assert.equal(one.sentRuns()[0]?.answered, false);

  // The new visit learns only that Run is free, and only a new tap sends.
  const free: boolean[] = [];
  one.runs.onChange(() => free.push(!one.runs.isBusy(a)));
  const visit = one.app.screens.shown().number;
  await one.answer(0, answered("hit_wall"));
  assert.deepEqual(free, [true]);
  assert.equal(one.app.screens.shown().number, visit);
  assert.equal(one.sentRuns().length, 1);
  void one.runs.run(a, second, tapped);
  assert.equal(one.sentRuns().length, 2);
  assert.equal(one.sentRuns()[1]?.given[1], second);
});

test("running: another player runs at once while the run of the first one waits", async () => {
  const one = openApp();
  one.open(a);
  void one.runs.run(a, first, tapped);
  toOtherPlayer(one);
  const other = level(2, { version: 3 });
  one.open(b, other);
  assert.equal(one.runs.isBusy(b), false);
  const own = program(left);
  const run = one.runs.run(b, other, own);
  assert.equal(one.sentRuns().length, 2);
  assert.equal(one.sentRuns()[1]?.given[0], b);
  const outcome = answered("reached_goal");
  await one.answer(1, outcome);
  assert.deepEqual(await endOf(run), { result: outcome, here: true });
  assert.deepEqual([one.runs.isBusy(a), one.runs.isBusy(b)], [true, false]);
  // Each run notes what was its own, although both were under way at the same time.
  await one.answer(0, answered("reached_goal"));
  assert.deepEqual(one.noted, [
    { whom: "b", level: "level-2", version: 3, program: own },
    { whom: "a", level: "level-1", version: 1, program: tapped },
  ]);
});

test("running: an answer after the child has left is not for the visit of the tap, and moves nobody", async () => {
  const ends: Readonly<Record<string, Outcome<JudgedRun>>> = {
    "the goal": answered("reached_goal"),
    "a wall": answered("hit_wall"),
    "an unknown player": notKnown,
    "too many runs": limited(60),
    "a new version": outdated,
    "no answer": lost,
  };
  for (const [way, leave] of Object.entries(ways)) {
    for (const [name, outcome] of Object.entries(ends)) {
      const at = `${name}, the child ${way}`;
      const { one, before, end } = await answeredAfter(leave, outcome);
      // A player whom the server does not know goes to the start screen if still open (WR-P5).
      const isSentToStart = outcome === notKnown && before.place.endsWith(" of a");
      const here = way === stays && !isSentToStart;
      assert.deepEqual(end, { result: outcome, here }, at);
      assert.equal(one.place(), isSentToStart ? "start of nobody" : before.place, at);
      if (!isSentToStart) {
        assert.equal(one.app.screens.shown().number, before.visit, at);
      }
      assert.equal(one.sentRuns().length, 1, at);
    }
  }
});

test("running: an unknown player gets a marked card wherever the child is, and only that player is moved", async () => {
  for (const [way, leave] of Object.entries(ways)) {
    const { one, before } = await answeredAfter(leave, notKnown);
    assert.deepEqual([one.marked(a), one.marked(b)], [true, false], way);
    const isOpen = before.place.endsWith(" of a");
    assert.equal(one.place(), isOpen ? "start of nobody" : before.place, way);
  }
});

test("running: a success is noted with the program and the version that were sent, wherever the child is", async () => {
  const at = level(1, { version: 4 });
  for (const [way, leave] of Object.entries(ways)) {
    const one = openApp();
    one.open(a, at);
    void one.runs.run(a, at, tapped);
    leave(one);
    await one.answer(0, answered("reached_goal"));
    const note = { whom: "a", level: "level-1", version: 4, program: tapped };
    assert.deepEqual(one.noted, [note], way);
    assert.equal(one.noted[0]?.program, tapped, way);
  }
});

test("running: a success counts for the program of the tap, also when the child has changed it since", async () => {
  const one = openApp();
  one.open(a);
  one.kept.keep(a, first.id, tapped);
  void one.runs.run(a, first, tapped);
  one.app.screens.goBack("map");
  one.open(a);
  const changed = program(move, move);
  one.kept.keep(a, first.id, changed);
  await one.answer(0, answered("reached_goal"));
  assert.deepEqual(one.kept.opening(a, first), { program: changed, dropped: false });
  // The change is taken back: it is the program that reached the goal, so the level is empty.
  one.kept.keep(a, first.id, tapped);
  assert.deepEqual(one.kept.opening(a, first), { program: program(), dropped: false });
});

test("running: no other end tells the kept programs anything, or marks a card", async () => {
  const others: Outcome<JudgedRun>[] = [
    answered("hit_wall"),
    answered("left_grid"),
    answered("ended_short"),
    answered("step_limit"),
    outdated,
    { kind: "refused", code: "level_locked" },
    { kind: "refused", code: "unknown_level" },
    { kind: "refused", code: "invalid_program" },
    { kind: "refused", code: "unknown" },
    limited(1),
    lost,
  ];
  for (const outcome of others) {
    const at = JSON.stringify(outcome);
    const { one, end } = await answeredAfter(() => {}, outcome);
    assert.deepEqual(end, { result: outcome, here: true }, at);
    assert.deepEqual(one.noted, [], at);
    assert.deepEqual([one.marked(a), one.marked(b)], [false, false], at);
    // Only a limit makes Run wait.
    const isLimit = outcome.kind === "refused" && outcome.code === "rate_limited";
    assert.equal(one.runs.isBusy(a), isLimit, at);
  }
});

test("running: after a limit nothing is sent for any level or player until the time and margin passed", async () => {
  const one = openApp();
  one.open(a);
  const limit = one.runs.run(a, first, tapped);
  await one.answer(0, limited(3));
  assert.deepEqual(await endOf(limit), { result: limited(3), here: true });
  const isHeld = async (when: string) => {
    for (const [player, at] of [
      [a, first],
      [a, second],
      [b, first],
    ] as const) {
      one.open(player, at);
      assert.equal(one.runs.isBusy(player), true, when);
      const end = await endOf(one.runs.run(player, at, tapped));
      assert.deepEqual(end, { result: waiting, here: true }, when);
    }
  };
  await isHeld("at once");
  one.clock.pass(3_000);
  await isHeld("after the time of the server");
  one.clock.pass(999);
  await isHeld("a moment before the end of the margin");
  one.clock.pass(1);
  assert.deepEqual([one.runs.isBusy(a), one.runs.isBusy(b)], [false, false]);
  await nextTurn();
  assert.equal(one.sentRuns().length, 1);
  void one.runs.run(b, first, tapped);
  assert.equal(one.sentRuns().length, 2);
});

test("running: the wait begins also when the child has left before the limit came", async () => {
  for (const [way, leave] of Object.entries(ways)) {
    const { one } = await answeredAfter(leave, limited(60));
    assert.deepEqual([one.runs.isBusy(a), one.runs.isBusy(b)], [true, true], way);
    toOtherPlayer(one);
    const end = await endOf(one.runs.run(b, first, tapped));
    assert.deepEqual(end, { result: waiting, here: true }, way);
    assert.equal(one.sentRuns().length, 1, way);
    one.clock.pass(61_000);
    assert.deepEqual([one.runs.isBusy(a), one.runs.isBusy(b)], [false, false], way);
  }
});

test("running: a run that was sent before the wait goes on, and its success counts", async () => {
  const one = openApp();
  one.open(a);
  void one.runs.run(a, first, tapped);
  toOtherPlayer(one);
  const run = one.runs.run(b, first, tapped);
  await one.answer(0, limited(60));
  assert.equal(await endOf(run), "still runs");
  const outcome = answered("reached_goal");
  await one.answer(1, outcome);
  assert.deepEqual(await endOf(run), { result: outcome, here: true });
  assert.deepEqual(
    one.noted.map(({ whom }) => whom),
    ["b"],
  );
  assert.equal(one.runs.isBusy(b), true);
});

test("running: the success, the mark and the wait are there before anyone is told that a run has ended", async () => {
  const cases: Readonly<Record<string, [Outcome<JudgedRun>, unknown[]]>> = {
    "the goal": [answered("reached_goal"), [[1, false]]],
    "an unknown player": [notKnown, [[0, true]]],
    // The wait holds from before the end of the run, so Run is never seen free.
    "too many runs": [limited(3), []],
  };
  for (const [name, [outcome, wanted]] of Object.entries(cases)) {
    const one = openApp();
    one.open(a);
    const seenFree: unknown[] = [];
    let told = 0;
    one.runs.onChange(() => {
      told += 1;
      if (!one.runs.isBusy(a)) {
        seenFree.push([one.noted.length, one.marked(a)]);
      }
    });
    void one.runs.run(a, first, tapped);
    await one.answer(0, outcome);
    assert.ok(told >= 2, name);
    assert.deepEqual(seenFree, wanted, name);
  }
});

test("running: nothing is sent without a tap, whatever ends and however much time passes", async () => {
  const one = openApp();
  const disturb = async () => {
    one.open(a);
    one.app.screens.goBack("map");
    one.open(a, second);
    fromPageCache(one);
    toOtherPlayer(one);
    one.open(a);
    one.clock.pass(3_600_000);
    await nextTurn();
  };
  await disturb();
  assert.equal(one.sentRuns().length, 0);
  const outcomes: Outcome<JudgedRun>[] = [
    lost,
    answered("reached_goal"),
    answered("ended_short"),
    outdated,
    limited(2),
    notKnown,
  ];
  for (const [at, outcome] of outcomes.entries()) {
    one.open(a);
    void one.runs.run(a, first, tapped);
    assert.equal(one.sentRuns().length, at + 1);
    await disturb();
    await one.answer(at, outcome);
    await disturb();
    assert.equal(one.sentRuns().length, at + 1, JSON.stringify(outcome));
  }
});

test("running: whoever listens is told when a run or the wait begins and ends, until it goes", async () => {
  const one = openApp();
  one.open(a);
  const busy: boolean[] = [];
  const stop = one.runs.onChange(() => busy.push(one.runs.isBusy(a)));
  void one.runs.run(a, first, tapped);
  assert.deepEqual(busy, [true]);
  // The wait begins, and then the run ends.
  await one.answer(0, limited(2));
  assert.deepEqual(busy, [true, true, true]);
  one.clock.pass(3_000);
  assert.deepEqual(busy, [true, true, true, false]);
  stop();
  void one.runs.run(a, first, tapped);
  await one.answer(1, limited(2));
  one.clock.pass(3_000);
  assert.equal(busy.length, 4);
});

// The real client behind the runs, with a replaced way to the server.
function openClient(reply: () => Promise<Response>) {
  const clock = new FakeClock();
  const screens = screenNavigation();
  screens.open("level", a);
  const requests: { method: string | undefined; body: unknown }[] = [];
  const send: Send = (_, options) => {
    requests.push({ method: options.method, body: JSON.parse(String(options.body)) });
    return reply();
  };
  const runs = programRuns({
    client: apiClient({ send, clock }),
    screens,
    actions: runningActions<RunAction>(),
    kept: keptPrograms(screens),
    markUnknown: () => {},
    clock,
  });
  return { clock, runs, requests };
}

const replyWith =
  (status: number, body: string, headers: Record<string, string> = {}) =>
  () =>
    Promise.resolve(new Response(body, { status, headers }));

test("running: with the real client a tap is one request, and either limit of the server begins the wait", async () => {
  for (const limit of ["run_ip", "run_player"]) {
    const body = JSON.stringify({ error: { code: "rate_limited", limit } });
    const { clock, runs, requests } = openClient(replyWith(429, body, { "Retry-After": "2" }));
    const end = await runs.run(a, level(1, { version: 4 }), tapped);
    assert.deepEqual(end, { result: limited(2), here: true }, limit);
    const request = { level_id: "level-1", level_version: 4, program: tapped };
    assert.deepEqual(requests, [{ method: "POST", body: request }], limit);
    clock.pass(2_999);
    assert.equal(runs.isBusy(a), true, limit);
    clock.pass(1);
    assert.equal(runs.isBusy(a), false, limit);
    assert.equal(requests.length, 1, limit);
  }
});

test("running: whatever goes wrong on the way is a lost answer and no error, at the latest after 25 s", async () => {
  const replies: Readonly<Record<string, () => Promise<Response>>> = {
    "the network fails": () => Promise.reject(new TypeError("failed")),
    "the sending throws": () => {
      throw new Error("blocked");
    },
    "a page of a proxy": replyWith(502, "<html></html>"),
    "no JSON": replyWith(200, "{"),
    "a wrong form": replyWith(200, "{}"),
  };
  for (const [name, reply] of Object.entries(replies)) {
    const { runs, requests } = openClient(reply);
    assert.deepEqual(await runs.run(a, first, tapped), { result: lost, here: true }, name);
    assert.equal(runs.isBusy(a), false, name);
    assert.equal(requests.length, 1, name);
  }
  // No answer at all: the run ends at the time limit of a call that changes something.
  const { clock, runs, requests } = openClient(() => new Promise(() => {}));
  const run = runs.run(a, first, tapped);
  clock.pass(24_999);
  assert.equal(await endOf(run), "still runs");
  assert.equal(runs.isBusy(a), true);
  clock.pass(1);
  assert.deepEqual(await run, { result: lost, here: true });
  assert.equal(runs.isBusy(a), false);
  assert.equal(requests.length, 1);
});
