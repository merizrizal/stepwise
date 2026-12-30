import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { apiClient, type Send } from "../api/client.ts";
import { errorCodes, type LevelList, type ListedLevel, type Outcome } from "../api/outcome.ts";
import type { JudgedRun, Level } from "../api/play-answers.ts";
import { FakeClient } from "../app/fakes.ts";
import { screenNavigation } from "../app/navigation.ts";
import { runningActions } from "../app/ownership.ts";
import { appState, type PageWindow } from "../app/state.ts";
import type { Pathway } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { keptPrograms } from "./kept-programs.ts";
import { levelReading } from "./level-reading.ts";
import {
  type NextLevel,
  type NextLevelParts,
  type NextLevelState,
  nextLevel,
} from "./next-level.ts";
import { type PlaySession, playSession } from "./play-session.ts";
import { stepMilliseconds } from "./playback.ts";
import { blockTypes } from "./program.ts";
import { programRuns, type RunAction } from "./running.ts";

// Two players. Handles are compared by identity: for a deep comparison all of them are equal.
const [a, b] = ["a", "b"].map((one) => handleOfId(one.repeat(32))) as [
  ProfileHandle,
  ProfileHandle,
];
const nameOf = (profile: unknown) => (profile === a ? "a" : profile === b ? "b" : "nobody");

// An entry of a list as the server gives it. Its level is open unless a test says otherwise.
const entry = (number: number, changes: Partial<ListedLevel> = {}): ListedLevel => ({
  ...{ id: `level-${number}`, version: 1, position: number, state: "current", star: false },
  ...{ bestBlocks: null, ...changes },
});
const solved = (number: number, changes: Partial<ListedLevel> = {}) =>
  entry(number, { state: "solved", bestBlocks: 3, ...changes });
const locked = (number: number) => entry(number, { state: "locked" });

const listed = (levels: readonly ListedLevel[], pathway: Pathway = "explorer") =>
  ({ kind: "success", data: { pathway, levels } }) as const;
// The list after the first level: the second one is open.
const twoLevels = listed([solved(1), entry(2)]);
const notKnown = { kind: "not-known" } as const;
const lost = { kind: "lost" } as const;

const nothing: NextLevelState = { kind: "nothing" };
const reading: NextLevelState = { kind: "reading" };
const none: NextLevelState = { kind: "none" };
const found = (
  number: number,
  version = 1,
  position = number,
  pathway: Pathway = "explorer",
): NextLevelState => ({
  kind: "found",
  level: { id: `level-${number}`, version, position, pathway },
});

// The level that was run and solved.
const level = (number: number, pathway: Pathway = "explorer") => ({
  ...{ id: `level-${number}`, pathway },
});
// A level as it is tapped on the map.
const tapped = (number: number, pathway: Pathway = "explorer") => ({
  ...{ id: `level-${number}`, version: 1, position: number, pathway },
});

function replacedBrowser() {
  const clock = new FakeClock();
  const browser = Object.assign(new EventTarget(), {
    localStorage: new FakeStorage(),
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  return { clock, browser };
}

// The whole app with a replaced browser, as one page has it. The next level has a client of its
// own here, so that its calls are told from those of the app.
function openApp() {
  const { clock, browser } = replacedBrowser();
  const fake = new FakeClient();
  const app = appState(browser as unknown as PageWindow, fake.client);
  app.listen((change) => change());
  const own = new FakeClient();
  const parts: NextLevelParts = {
    client: own.client,
    screens: app.screens,
    markUnknown: app.cards.markUnknown,
  };
  const next: NextLevel = nextLevel(parts);
  // Every state that a listener finds.
  const told: NextLevelState[] = [];
  next.onChange(() => told.push(next.state()));
  return {
    ...{ app, browser, clock, fake, next, told },
    // A player taps a level on the map, as a child does.
    open(player: ProfileHandle = a, number = 1, pathway: Pathway = "explorer") {
      app.screens.open("pathway", player);
      app.place.openMap(pathway);
      app.place.openLevel(tapped(number, pathway));
    },
    // What was sent for the next level: the call, for whom and for which pathway.
    sent: () => own.calls.map(({ name, given: [whom, pathway] }) => [name, nameOf(whom), pathway]),
    // Answers the list that was asked for at this place, whatever came before it.
    async answer(at: number, outcome: Outcome<LevelList>) {
      const call = own.calls[at];
      assert.ok(call !== undefined && !call.answered, `no list ${at} waits`);
      call.answer(outcome);
      await nextTurn();
    },
    place: () => `${app.screens.shown().screen} of ${nameOf(app.screens.shown().profile)}`,
    marked: (player: ProfileHandle) => app.cards.stateOf(player).kind === "unknown",
  };
}

type App = ReturnType<typeof openApp>;

// The player a has solved this level and the list is answered. Gives what there is then.
async function afterSolving(number: number, outcome: Outcome<LevelList>): Promise<NextLevelState> {
  const one = openApp();
  one.open(a, number);
  one.next.readNext({}, level(number));
  await one.answer(0, outcome);
  return one.next.state();
}

// The ways on which the visit of the first level is left. The player a began on it.
const ways: Readonly<Record<string, (one: App) => void>> = {
  "to the map": ({ app }) => app.screens.goBack("map"),
  "to the settings": ({ app }) => app.screens.open("settings", a),
  "to the next level": ({ app }) => app.place.openLevel(tapped(2)),
  "to a new visit of the same level": ({ app }) => {
    app.screens.goBack("map");
    app.place.openLevel(tapped(1));
  },
  "out of the page cache": ({ browser }) => {
    browser.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
    browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  },
  "to the start screen": ({ app }) => app.screens.open("start"),
  "to another player": (one) => {
    one.app.screens.open("start");
    one.open(b);
  },
};

test("next level: a success asks once for the list of its player and pathway, and gives the entry behind the solved level with its own ID, version and position", async () => {
  const one = openApp();
  one.open(b, 2, "builder");
  // Nothing is read before a success is told.
  assert.deepEqual(one.sent(), []);
  assert.deepEqual(one.next.state(), nothing);
  one.next.readNext({}, level(2, "builder"));
  assert.deepEqual(one.sent(), [["readLevels", "b", "builder"]]);
  assert.deepEqual(one.next.state(), reading);
  assert.deepEqual(one.told, [reading]);

  const levels = [solved(1), solved(2, { version: 5 }), entry(3, { version: 4 }), locked(4)];
  await one.answer(0, listed(levels, "builder"));
  const state = one.next.state();
  assert.deepEqual(state, found(3, 4, 3, "builder"));
  assert.equal(one.next.state(), state);
  assert.deepEqual(one.told, [reading, state]);
  assert.equal(one.place(), "level of b");
});

test("next level: a next entry that is open is offered", async () => {
  const levels = [solved(1), solved(2), entry(3), locked(4)];
  assert.deepEqual(await afterSolving(2, listed(levels)), found(3));
});

test("next level: a next entry that is solved already is offered, and not the open one behind it", async () => {
  const levels = [solved(1), solved(2, { version: 3 }), entry(3), locked(4)];
  assert.deepEqual(await afterSolving(1, listed(levels)), found(2, 3));
});

test("next level: a next entry that is locked is not offered, also when a later one is open", async () => {
  const levels = [solved(1), locked(2), entry(3), solved(4)];
  assert.deepEqual(await afterSolving(1, listed(levels)), none);
});

test("next level: after the last level of the list there is none", async () => {
  assert.deepEqual(await afterSolving(3, listed([solved(1), solved(2), solved(3)])), none);
  assert.deepEqual(await afterSolving(1, listed([solved(1)])), none);
});

test("next level: a solved level that the list does not hold gives none, and not the first entry", async () => {
  assert.deepEqual(await afterSolving(9, listed([entry(1), entry(2)])), none);
});

test("next level: an empty list gives none", async () => {
  assert.deepEqual(await afterSolving(1, listed([])), none);
});

test("next level: an earlier level that is still open is not taken for the next one", async () => {
  const levels = [entry(1), solved(2), solved(3), entry(4)];
  assert.deepEqual(await afterSolving(3, listed(levels)), found(4));
});

test("next level: the next one is that of the list that was read, not the one that the map had before", async () => {
  const one = openApp();
  one.app.screens.open("pathway", a);
  one.app.place.openMap("explorer");
  one.fake.answer("readLevels", listed([solved(1), entry(2), entry(3)]));
  await nextTurn();
  assert.equal(one.app.map.state().kind, "read");
  one.app.place.openLevel(tapped(1));
  one.next.readNext({}, level(1));
  await one.answer(0, listed([solved(1), entry(3, { version: 2 }), entry(2)]));
  assert.deepEqual(one.next.state(), found(3, 2));
});

test("next level: the next one is the entry behind in the order, not the one with the next position", async () => {
  // The positions neither follow each other nor rise.
  const levels = [
    solved(1, { position: 3 }),
    solved(2, { position: 5 }),
    entry(3, { position: 9 }),
    entry(4, { position: 6 }),
  ];
  assert.deepEqual(await afterSolving(2, listed(levels)), found(3, 1, 9));
});

const codes = [...errorCodes, "unknown" as const];
const failures: readonly Outcome<LevelList>[] = [
  lost,
  ...codes.map(
    (code): Outcome<LevelList> =>
      code === "rate_limited" || code === "recovery_blocked"
        ? { kind: "refused", code, waitSeconds: 60 }
        : { kind: "refused", code },
  ),
];

test("next level: a lost answer and every refusal give none, with no error, and nothing is read again", async () => {
  for (const outcome of failures) {
    const name = JSON.stringify(outcome);
    const one = openApp();
    one.open();
    const success = {};
    one.next.readNext(success, level(1));
    await one.answer(0, outcome);
    assert.deepEqual(one.next.state(), none, name);
    one.next.readNext(success, level(1));
    one.clock.pass(3_600_000);
    await nextTurn();
    assert.equal(one.sent().length, 1, name);
    assert.deepEqual(one.told, [reading, none], name);
    assert.equal(one.place(), "level of a", name);
    assert.equal(one.marked(a), false, name);
    assert.equal(one.app.messages.shown(), undefined, name);
  }
});

test("next level: a 401 marks the card of the own player and leads to the start screen", async () => {
  const one = openApp();
  one.open();
  one.next.readNext({}, level(1));
  await one.answer(0, notKnown);
  assert.deepEqual([one.marked(a), one.marked(b)], [true, false]);
  assert.equal(one.place(), "start of nobody");
  assert.deepEqual(one.next.state(), nothing);
});

test("next level: a 401 that comes late marks the card of its own player, and moves only a child who has that player open", async () => {
  const all: typeof ways = {
    ...ways,
    "after the success was taken away": ({ next }) => next.takeAway(),
    "after a later success": ({ next }) => next.readNext({}, level(1)),
  };
  for (const [way, leave] of Object.entries(all)) {
    const one = openApp();
    one.open();
    one.next.readNext({}, level(1));
    leave(one);
    const shown = one.place();
    const visit = one.app.screens.shown();
    await one.answer(0, notKnown);
    assert.deepEqual([one.marked(a), one.marked(b)], [true, false], way);
    const isOpen = shown.endsWith(" of a");
    assert.equal(one.place(), isOpen ? "start of nobody" : shown, way);
    if (!isOpen) {
      assert.equal(one.app.screens.shown(), visit, way);
    }
  }
});

test("next level: a success is read for once, however often it is told and whatever happens", async () => {
  for (const outcome of [twoLevels, listed([solved(1)]), lost]) {
    const one = openApp();
    one.open();
    const success = {};
    const disturb = async () => {
      one.next.readNext(success, level(1));
      one.browser.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
      await one.app.actions.run("language", a, async () => {});
      one.clock.pass(3_600_000);
      await nextTurn();
      one.next.readNext(success, level(1));
    };
    await disturb();
    await one.answer(0, outcome);
    const state = one.next.state();
    await disturb();
    assert.equal(one.next.state(), state);
    assert.equal(one.sent().length, 1);
  }
});

test("next level: a second success in the same visit reads once more, and begins without what the first one had", async () => {
  const one = openApp();
  one.open();
  one.next.readNext({}, level(1));
  await one.answer(0, twoLevels);
  one.next.takeAway();
  one.next.readNext({}, level(1));
  assert.equal(one.sent().length, 2);
  assert.deepEqual(one.next.state(), reading);
  await one.answer(1, listed([solved(1), entry(2, { version: 2 })]));
  assert.deepEqual(one.next.state(), found(2, 2));
});

test("next level: the answer for an earlier success changes nothing, before or after that of the later one", async () => {
  const later = listed([solved(1), entry(2, { version: 2 })]);
  for (const isTaken of [true, false]) {
    for (const earlierFirst of [true, false]) {
      const one = openApp();
      one.open();
      one.next.readNext({}, level(1));
      if (isTaken) {
        one.next.takeAway();
      }
      one.next.readNext({}, level(1));
      assert.equal(one.sent().length, 2);
      if (earlierFirst) {
        await one.answer(0, twoLevels);
        assert.deepEqual(one.next.state(), reading);
      }
      await one.answer(1, later);
      if (!earlierFirst) {
        await one.answer(0, twoLevels);
      }
      assert.deepEqual(one.next.state(), found(2, 2));
    }
  }
});

test("next level: an answer after the success was taken away changes nothing, and nothing brings the success back", async () => {
  for (const outcome of [twoLevels, listed([solved(1)]), lost]) {
    // Taken away before the answer has come, and after it.
    for (const isAnswered of [false, true]) {
      const one = openApp();
      one.open();
      const success = {};
      one.next.readNext(success, level(1));
      if (isAnswered) {
        await one.answer(0, outcome);
      }
      one.next.takeAway();
      assert.deepEqual(one.next.state(), nothing);
      assert.deepEqual(one.told.at(-1), nothing);
      const count = one.told.length;
      if (!isAnswered) {
        await one.answer(0, outcome);
      }
      one.next.takeAway();
      one.next.readNext(success, level(1));
      await nextTurn();
      assert.deepEqual(one.next.state(), nothing);
      assert.equal(one.told.length, count);
      assert.equal(one.sent().length, 1);
    }
  }
});

test("next level: an answer after the child has left changes nothing, and nobody is told", async () => {
  for (const [way, leave] of Object.entries(ways)) {
    for (const outcome of [twoLevels, listed([solved(1)]), lost]) {
      const one = openApp();
      one.open();
      one.next.readNext({}, level(1));
      leave(one);
      assert.deepEqual(one.next.state(), nothing, way);
      const visit = one.app.screens.shown();
      const count = one.told.length;
      await one.answer(0, outcome);
      // A tap of the new visit that would take a success away finds none.
      one.next.takeAway();
      assert.deepEqual(one.next.state(), nothing, way);
      assert.equal(one.told.length, count, way);
      assert.equal(one.app.screens.shown(), visit, way);
      assert.equal(one.sent().length, 1, way);
    }
  }
});

test("next level: a new visit begins with nothing, also after a next level was found", async () => {
  for (const [way, leave] of Object.entries(ways)) {
    const one = openApp();
    one.open();
    one.next.readNext({}, level(1));
    await one.answer(0, twoLevels);
    leave(one);
    assert.deepEqual(one.next.state(), nothing, way);
    assert.equal(one.sent().length, 1, way);
  }
});

test("next level: on a screen that is no play screen nothing is read", () => {
  const one = openApp();
  one.next.readNext({}, level(1));
  for (const screen of ["map", "pathway", "settings", "deletion"] as const) {
    one.app.screens.open(screen, a);
    one.next.readNext({}, level(1));
  }
  assert.deepEqual(one.sent(), []);
  assert.deepEqual(one.next.state(), nothing);
  assert.deepEqual(one.told, []);
});

test("next level: whoever listens is told of each change, until it goes", async () => {
  const one = openApp();
  one.open();
  const kinds: string[] = [];
  const stop = one.next.onChange(() => kinds.push(one.next.state().kind));
  one.next.readNext({}, level(1));
  await one.answer(0, lost);
  one.next.takeAway();
  assert.deepEqual(kinds, ["reading", "none", "nothing"]);
  stop();
  one.next.readNext({}, level(1));
  await one.answer(1, lost);
  assert.equal(kinds.length, 3);
});

// The real client behind the next level, with a replaced way to the server, on a play screen.
function openClient(reply: () => Promise<Response>) {
  const clock = new FakeClock();
  const screens = screenNavigation();
  screens.open("level", a);
  const requests: [method: string | undefined, address: string][] = [];
  const send: Send = (address, options) => {
    requests.push([options.method, address]);
    return reply();
  };
  const marked: string[] = [];
  const next = nextLevel({
    client: apiClient({ send, clock }),
    screens,
    markUnknown: (profile) => marked.push(nameOf(profile)),
  });
  return { clock, next, requests, marked };
}

// The state after the answer of the real client has been taken. A fault that leaves it at
// "reading" does not hang the test.
async function settled(next: NextLevel): Promise<NextLevelState> {
  for (let turn = 0; turn < 20 && next.state().kind === "reading"; turn += 1) {
    await nextTurn();
  }
  return next.state();
}

const replyWith = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const refusal = (code: string) => ({ error: { code } });

// The list as the server writes it.
const written = { id: "level-1", version: 1, position: 1, state: "solved", star: false };
const first = { ...written, best_blocks: 3 };
const second = { ...written, id: "level-2", version: 2, position: 2, best_blocks: null };
const writtenList = (changes: object = {}, pathway = "explorer") => ({
  ...{ pathway, levels: [first, { ...second, state: "current", ...changes }] },
});

test("next level: with the real client a success is one request for the list of its pathway, and anything but a right list is none", async () => {
  const replies: Readonly<Record<string, [() => Promise<Response>, NextLevelState]>> = {
    "the list": [replyWith(200, writtenList()), found(2, 2)],
    "a state that the app does not know": [replyWith(200, writtenList({ state: "open" })), none],
    "the other pathway": [replyWith(200, writtenList({}, "builder")), none],
    "one wrong entry": [replyWith(200, writtenList({ position: 0 })), none],
    "a wrong form": [replyWith(200, "{}"), none],
    "an unknown pathway": [replyWith(404, refusal("unknown_pathway")), none],
    "a server error": [replyWith(500, refusal("internal_error")), none],
    "a page of a proxy": [replyWith(502, "<html></html>"), none],
    "the network fails": [() => Promise.reject(new TypeError("failed")), none],
  };
  const request = [["GET", "/api/v1/pathways/explorer/levels"]];
  for (const [name, [reply, wanted]] of Object.entries(replies)) {
    const { next, requests, marked } = openClient(reply);
    const success = {};
    next.readNext(success, level(1));
    next.readNext(success, level(1));
    assert.deepEqual(await settled(next), wanted, name);
    assert.deepEqual(requests, request, name);
    assert.deepEqual(marked, [], name);
  }

  const unknown = openClient(replyWith(401, refusal("unauthorized")));
  unknown.next.readNext({}, level(1));
  await settled(unknown.next);
  assert.deepEqual(unknown.marked, ["a"]);

  // No answer at all: the reading ends at the time limit of a reading.
  const silent = openClient(() => new Promise(() => {}));
  silent.next.readNext({}, level(1));
  silent.clock.pass(14_999);
  await nextTurn();
  assert.deepEqual(silent.next.state(), reading);
  silent.clock.pass(1);
  assert.deepEqual(await settled(silent.next), none);
  assert.deepEqual(silent.requests, request);
});

const played: Level = {
  ...{ id: "level-1", version: 1, pathway: "explorer" },
  ...{ grid: { width: 5, height: 5 }, walls: [], start: { x: 0, y: 0, direction: "east" } },
  ...{ goal: { x: 1, y: 0 }, allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 12 },
  starTarget: null,
};
// The answer to a run of one move that reaches the goal.
const goal: JudgedRun = {
  outcome: "reached_goal",
  star: false,
  blockCount: 1,
  steps: [
    { step: 1, block: [0], event: "reached_goal", position: { x: 1, y: 0 }, direction: "east" },
  ],
};

// The play session beside the next level, joined as a caller has to join them: whenever the
// result of a success is shown it is told. That the success is taken away is said by the test at
// the tap, because the session does not tell it.
async function besideSession() {
  const { clock, browser } = replacedBrowser();
  const fake = new FakeClient();
  // The app state reads levels too. Its readings go to a client that nobody answers, so that the
  // calls of the reading below are told from them.
  const app = appState(browser as unknown as PageWindow, {
    ...fake.client,
    readLevel: new FakeClient().client.readLevel,
  });
  app.listen((change) => change());
  const kept = keptPrograms(app.screens);
  const { markUnknown } = app.cards;
  const steps = new FakeClock();
  const session: PlaySession = playSession({
    screens: app.screens,
    reading: levelReading({
      ...{ client: fake.client, screens: app.screens, place: app.place, kept, markUnknown },
    }),
    runs: programRuns({
      ...{ client: fake.client, screens: app.screens, kept, markUnknown, clock },
      actions: runningActions<RunAction>(),
    }),
    kept,
    clock: steps,
  });
  const own = new FakeClient();
  const next = nextLevel({ client: own.client, screens: app.screens, markUnknown });
  const result = () => {
    const state = session.state();
    return state.kind === "level" ? state.result : undefined;
  };
  session.onChange(() => {
    const state = session.state();
    if (state.kind === "level" && state.result?.outcome === "reached_goal") {
      next.readNext(state.result, state.level);
    }
  });
  app.screens.open("pathway", a);
  app.place.openMap("explorer");
  app.place.openLevel(tapped(1));
  fake.answer("readLevel", { kind: "success", data: played });
  await nextTurn();
  session.edit({ kind: "add", block: "move" });
  return {
    ...{ session, next, result },
    reads: () => own.calls.length,
    async answerList(outcome: Outcome<LevelList>) {
      own.answer("readLevels", outcome);
      await nextTurn();
    },
    async answerRun() {
      fake.answer("runProgram", { kind: "success", data: goal });
      await nextTurn();
    },
    // One step time after the other, to the result.
    toTheEnd() {
      for (let passed = 0; passed <= goal.steps.length; passed += 1) {
        steps.pass(stepMilliseconds);
      }
    },
  };
}

test("next level: beside the play session, nothing is read before the result is shown, and a repeated playback reads nothing", async () => {
  const one = await besideSession();
  one.session.run();
  await one.answerRun();
  assert.equal(one.result(), undefined);
  assert.equal(one.reads(), 0);
  one.toTheEnd();
  assert.equal(one.result()?.outcome, "reached_goal");
  assert.equal(one.reads(), 1);

  // The list comes while the result is hidden for the repeated playback.
  one.session.backToStart();
  assert.equal(one.result(), undefined);
  one.session.goOn();
  await one.answerList(twoLevels);
  const state = one.next.state();
  assert.deepEqual(state, found(2));
  one.toTheEnd();
  assert.notEqual(one.result(), undefined);
  // Once more, skipped to the end.
  one.session.backToStart();
  one.session.skip();
  assert.notEqual(one.result(), undefined);
  assert.equal(one.reads(), 1);
  assert.equal(one.next.state(), state);
});

test("next level: beside the play session, each further success of the visit reads once more", async () => {
  // The three ways in which a success is taken away, each followed by another run.
  const taps: Readonly<Record<string, (session: PlaySession) => void>> = {
    "a change of the program": (session) => {
      session.edit({ kind: "add", block: "turn_left" });
      session.run();
    },
    "a new run": (session) => session.run(),
    "play again": (session) => {
      session.playAgain();
      session.run();
    },
  };
  for (const [name, tap] of Object.entries(taps)) {
    const one = await besideSession();
    one.session.run();
    await one.answerRun();
    one.toTheEnd();
    await one.answerList(twoLevels);
    tap(one.session);
    one.next.takeAway();
    assert.deepEqual(one.next.state(), nothing, name);
    await one.answerRun();
    assert.equal(one.reads(), 1, name);
    one.toTheEnd();
    assert.equal(one.reads(), 2, name);
    assert.deepEqual(one.next.state(), reading, name);
  }
});
