import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { apiClient, type Send } from "../api/client.ts";
import { errorCodes, type Outcome } from "../api/outcome.ts";
import type {
  Direction,
  JudgedRun,
  Level,
  RunOutcome,
  StepEvent,
  TraceStep,
} from "../api/play-answers.ts";
import { type CallName, FakeClient } from "../app/fakes.ts";
import { runningActions } from "../app/ownership.ts";
import { appState, type PageWindow } from "../app/state.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import type { Clock } from "../storage/locks.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import type { EditorAction } from "./editor.ts";
import { keptPrograms } from "./kept-programs.ts";
import { levelReading } from "./level-reading.ts";
import {
  type PlayControls,
  type PlayedLevel,
  type PlaySession,
  type PlaySessionParts,
  type PlayState,
  playSession,
  type RunNotice,
  type ShownResult,
} from "./play-session.ts";
import { stepMilliseconds } from "./playback.ts";
import { type Block, blockTypes, countBlocks, type Program, samePrograms } from "./program.ts";
import { programRuns, type RunAction } from "./running.ts";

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
// The program that the level of a test opens with, unless it says otherwise.
const built = program(move, repeat(2, left), move);

// A level as it was read, for Builder, without a star target unless a test says otherwise.
const level = (changes: Partial<Level> = {}): Level => ({
  ...{ id: "level-1", version: 1, pathway: "builder" },
  ...{ grid: { width: 5, height: 5 }, walls: [], start: { x: 0, y: 0, direction: "east" } },
  ...{ goal: { x: 2, y: 0 }, allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 },
  ...{ starTarget: null, ...changes },
});

const entry = (
  step: number,
  event: StepEvent,
  x: number,
  y: number,
  direction: Direction,
  block: readonly number[],
): TraceStep => ({ step, block, event, position: { x, y }, direction });

// Four steps of the program above.
const walk: readonly TraceStep[] = [
  entry(1, "moved", 1, 0, "east", [0]),
  entry(2, "turned_left", 1, 0, "north", [1, 0]),
  entry(3, "turned_left", 1, 0, "west", [1, 0]),
  entry(4, "moved", 0, 0, "west", [2]),
];
const start = { position: { x: 0, y: 0 }, direction: "east", step: 0 } as const;
const startBoard = { ...start, event: undefined, block: undefined };

const judged = (outcome: RunOutcome, changes: Partial<JudgedRun> = {}): JudgedRun => ({
  ...{ outcome, star: false, blockCount: 4, steps: walk },
  ...changes,
});
const success = <T>(data: T) => ({ kind: "success", data }) as const;
const lost = { kind: "lost" } as const;
const notKnown = { kind: "not-known" } as const;
type Code = Extract<Outcome<never>, { readonly kind: "refused" }>["code"];
const refused = (code: Exclude<Code, "rate_limited" | "recovery_blocked">) =>
  ({ kind: "refused", code }) as const;
const limited = (waitSeconds: number) =>
  ({ kind: "refused", code: "rate_limited", waitSeconds }) as const;

// The fake clock of a playback, with a count of the timers that are open.
function countingClock() {
  const fake = new FakeClock();
  const open = new Set<unknown>();
  const clock: Clock = {
    setTimeout(action, milliseconds) {
      const timer: unknown = fake.setTimeout(() => {
        open.delete(timer);
        action();
      }, milliseconds);
      open.add(timer);
      return timer;
    },
    clearTimeout(timer) {
      open.delete(timer);
      fake.clearTimeout(timer);
    },
  };
  return { clock, open: () => open.size, pass: (milliseconds: number) => fake.pass(milliseconds) };
}

interface Options {
  // The server behind the runs, for the real client.
  readonly send?: Send;
  readonly parts?: Partial<PlaySessionParts>;
}

// The whole app with a replaced browser, as one page has it, with the kept programs, the reading,
// the runs and the session beside it.
function openApp({ send, parts }: Options = {}) {
  const clock = new FakeClock();
  const steps = countingClock();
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
  // Every program that the session hands to the kept programs.
  const keeps: (readonly [whom: string, level: string, program: Program])[] = [];
  const reading = levelReading({
    client: fake.client,
    screens: app.screens,
    place: app.place,
    kept,
    markUnknown: app.cards.markUnknown,
  });
  const runs = programRuns({
    client: send === undefined ? fake.client : apiClient({ send, clock }),
    screens: app.screens,
    actions: runningActions<RunAction>(),
    kept,
    markUnknown: app.cards.markUnknown,
    clock,
  });
  const session: PlaySession = playSession({
    screens: app.screens,
    reading,
    runs,
    kept: {
      keep(player, levelId, changed) {
        keeps.push([nameOf(player), levelId, changed]);
        kept.keep(player, levelId, changed);
      },
    },
    clock: steps.clock,
    ...parts,
  });
  // Every value that a listener finds.
  const told: PlayState[] = [];
  session.onChange(() => told.push(session.state()));
  const calls = (name: CallName) => fake.calls.filter((call) => call.name === name);
  return {
    ...{ app, browser, clock, fake, kept, keeps, reading, session, told },
    // A player taps a level on the map, as a child does.
    open(player: ProfileHandle = a, at: Level = level()) {
      app.screens.open("pathway", player);
      app.place.openMap(at.pathway);
      app.place.openLevel({ id: at.id, version: at.version, position: 1, pathway: at.pathway });
    },
    reads: () => calls("readLevel"),
    sentRuns: () => calls("runProgram"),
    // Answers the oldest reading, or run, that waits.
    async read(outcome: Outcome<Level>) {
      fake.answer("readLevel", outcome);
      await nextTurn();
    },
    async answer(outcome: Outcome<JudgedRun>) {
      fake.answer("runProgram", outcome);
      await nextTurn();
    },
    value(): PlayedLevel {
      const value = session.state();
      assert.ok(value.kind === "level", value.kind);
      return value;
    },
    // Each step time passes on its own, because the fake clock runs a timer once in one pass.
    next(times = 1) {
      for (let passed = 0; passed < times; passed += 1) {
        steps.pass(stepMilliseconds);
      }
    },
    timers: () => steps.open(),
    place: () => `${app.screens.shown().screen} of ${nameOf(app.screens.shown().profile)}`,
  };
}

type One = ReturnType<typeof openApp>;

// The player a on a level that was read, with this program kept from before.
async function onLevel(changes: Partial<Level> = {}, kept = built, options: Options = {}) {
  const one = openApp(options);
  const at = level(changes);
  one.app.screens.open("pathway", a);
  one.kept.keep(a, at.id, kept);
  one.open(a, at);
  await one.read(success(at));
  return one;
}

// The same, with the repeat chosen, so that most controls of the editor have something to do.
async function chosen(changes: Partial<Level> = {}) {
  const one = await onLevel(changes);
  one.session.edit({ kind: "select", path: [1] });
  return one;
}

async function sent(changes: Partial<Level> = {}) {
  const one = await chosen(changes);
  one.session.run();
  return one;
}

async function answered(outcome: Outcome<JudgedRun>, changes: Partial<Level> = {}) {
  const one = await sent(changes);
  await one.answer(outcome);
  return one;
}

const goal = judged("reached_goal", { star: true });

// A playback of this answer, this many step times later. Four steps and one more for the result.
async function played(passed: number, data = goal, changes: Partial<Level> = {}) {
  const one = await answered(success(data), changes);
  one.next(passed);
  return one;
}

const ended = (data = goal, changes: Partial<Level> = {}) => played(5, data, changes);

async function then(one: Promise<One>, act: (app: One) => void) {
  const app = await one;
  act(app);
  return app;
}

async function replayed() {
  const one = await ended();
  one.session.backToStart();
  return one;
}

// The player b has a run that waits, and a opens the level.
async function afterB() {
  const one = openApp();
  one.open(b);
  await one.read(success(level()));
  one.session.run();
  one.app.screens.open("start");
  one.app.screens.open("pathway", a);
  one.kept.keep(a, "level-1", built);
  one.open(a);
  await one.read(success(level()));
  return one;
}

// Every kind of tap in the editor.
const everyTap: readonly EditorAction[] = [
  ...blockTypes.map((block): EditorAction => ({ kind: "add", block })),
  { kind: "select", path: [0] },
  { kind: "place-back" },
  { kind: "place-on" },
  { kind: "earlier" },
  { kind: "later" },
  { kind: "into" },
  { kind: "out" },
  { kind: "fewer" },
  { kind: "more" },
  { kind: "remove" },
];

// The state table of a visit, written from task 05 GR-A10, GR-E13, GR-R4, GR-R5, GR-R6 and §7, and
// not taken from the code: what each control does in each state.
interface Cells {
  readonly editor: "changes" | "rests";
  readonly run: "sends" | "waits" | "rests";
  readonly pauseAndGoOn: "pauses" | "goes on" | "rests";
  readonly backToStart: "shows the start" | "rests";
  readonly skip: "shows the result" | "rests";
}

type Row = Cells & { readonly state: string; readonly reach: () => Promise<One> };

const noPlayback = { pauseAndGoOn: "rests", backToStart: "rests", skip: "rests" } as const;
const allRest = { editor: "rests", run: "rests", ...noPlayback } as const;
// While the program can be changed and nothing is played.
const free = { editor: "changes", run: "sends", ...noPlayback } as const;
const waits = { editor: "changes", run: "waits", ...noPlayback } as const;
const noMoreRuns = { editor: "changes", run: "rests", ...noPlayback } as const;
const running = {
  editor: "rests",
  run: "rests",
  pauseAndGoOn: "pauses",
  backToStart: "shows the start",
  skip: "shows the result",
} as const;
const held = { ...running, pauseAndGoOn: "goes on" } as const;
const heldAtStart = { ...held, backToStart: "rests" } as const;
const shown = { ...free, backToStart: "shows the start" } as const;

const rows: readonly Row[] = [
  {
    state: "while the level is read",
    reach: async () => {
      const one = openApp();
      one.open();
      return one;
    },
    ...allRest,
  },
  {
    state: "when the level could not be read",
    reach: async () => {
      const one = openApp();
      one.open();
      await one.read(lost);
      return one;
    },
    ...allRest,
  },
  {
    state: "when the level is gone at the reading",
    reach: async () => {
      const one = openApp();
      one.open();
      await one.read(refused("unknown_level"));
      return one;
    },
    ...allRest,
  },
  {
    state: "while the level is read again after a 409",
    reach: () =>
      then(answered(refused("level_version_outdated")), ({ session }) => session.readAgain()),
    ...allRest,
  },
  { state: "while the level is built, before a run", reach: () => chosen(), ...free },
  {
    state: "while the run of this visit waits",
    reach: () => sent(),
    ...{ editor: "rests", run: "waits", ...noPlayback },
  },
  { state: "with a playback that runs before the first step", reach: () => played(0), ...running },
  { state: "with a playback that runs at a middle step", reach: () => played(2), ...running },
  { state: "with a playback that runs at the last step", reach: () => played(4), ...running },
  {
    state: "with a playback held at a middle step",
    reach: () => then(played(2), ({ session }) => session.pause()),
    ...held,
  },
  {
    state: "with a playback held before the first step",
    reach: () => then(played(0), ({ session }) => session.pause()),
    ...heldAtStart,
  },
  { state: "with the result of a success shown", reach: () => ended(), ...shown },
  {
    state: "with the result of a failure shown",
    reach: () => ended(judged("hit_wall")),
    ...shown,
  },
  {
    state: "with the result of an answer without steps shown",
    reach: () => answered(success(judged("ended_short", { steps: [] }))),
    ...free,
  },
  {
    state: "with a repeated playback held at the start",
    reach: () => replayed(),
    ...heldAtStart,
  },
  {
    state: "with a repeated playback that runs",
    reach: () =>
      then(replayed(), (one) => {
        one.session.goOn();
        one.next(2);
      }),
    ...running,
  },
  {
    state: "with a repeated playback held at a middle step",
    reach: () =>
      then(replayed(), (one) => {
        one.session.goOn();
        one.next(2);
        one.session.pause();
      }),
    ...held,
  },
  {
    state: "after the choice to play the level again",
    reach: () => then(ended(), ({ session }) => session.playAgain()),
    ...free,
  },
  {
    state: "after a change of the program that took the result away",
    reach: () => then(ended(), ({ session }) => session.edit({ kind: "add", block: "move" })),
    ...free,
  },
  {
    state: "after a run that was refused with 429",
    reach: () => answered(limited(60)),
    ...waits,
  },
  {
    state: "after the time of a 429 has passed",
    reach: () => then(answered(limited(60)), ({ clock }) => clock.pass(61_000)),
    ...free,
  },
  {
    state: "after a run that was refused with 409",
    reach: () => answered(refused("level_version_outdated")),
    ...noMoreRuns,
  },
  {
    state: "after a run that was refused with 404",
    reach: () => answered(refused("unknown_level")),
    ...noMoreRuns,
  },
  {
    state: "after a run that was refused with 403",
    reach: () => answered(refused("level_locked")),
    ...noMoreRuns,
  },
  {
    state: "after a run that was refused with 422",
    reach: () => answered(refused("invalid_program")),
    ...free,
  },
  { state: "after a lost answer", reach: () => answered(lost), ...free },
  {
    state: "while the page waits after a limit that another player met",
    reach: async () => {
      const one = await afterB();
      await one.answer(limited(60));
      return one;
    },
    ...waits,
  },
  {
    state: "while a run of an earlier visit still waits",
    reach: async () => {
      const one = await sent();
      one.app.screens.goBack("map");
      one.open();
      await one.read(success(level()));
      one.session.edit({ kind: "select", path: [1] });
      return one;
    },
    ...waits,
  },
  {
    state: "with a playback that runs while the page waits after a limit",
    reach: async () => {
      const one = await afterB();
      one.session.run();
      // The answer of the run of this visit first, then the limit that the other one met.
      one.sentRuns()[1]?.answer(success(goal));
      await nextTurn();
      one.next(2);
      await one.answer(limited(60));
      return one;
    },
    ...{ ...running, run: "waits" },
  },
];

const controlsOf = (state: PlayState): PlayControls | undefined =>
  state.kind === "level" ? state.controls : undefined;

// How a cell of Run is named in the value.
const runNames = { sends: "ready", waits: "waiting", rests: "resting" } as const;

// What no tap on a control may do: ask the server again.
const asked = (one: One) => [one.reads().length, one.sentRuns().length];

function checkEditor(one: One, effect: Cells["editor"]): void {
  if (effect === "changes") {
    const before = one.value();
    assert.equal(before.controls.editor, true);
    one.session.edit({ kind: "add", block: "move" });
    const after = one.value();
    assert.equal(countBlocks(after.editor.program), countBlocks(before.editor.program) + 1);
    assert.deepEqual(one.keeps.at(-1), ["a", "level-1", after.editor.program]);
    return;
  }
  const before = one.session.state();
  assert.notEqual(controlsOf(before)?.editor, true);
  const counts = [one.keeps.length, one.told.length, one.timers(), ...asked(one)];
  for (const action of everyTap) {
    one.session.edit(action);
    assert.equal(one.session.state(), before, JSON.stringify(action));
  }
  assert.deepEqual([one.keeps.length, one.told.length, one.timers(), ...asked(one)], counts);
}

function checkRun(one: One, effect: Cells["run"]): void {
  const before = one.session.state();
  assert.equal(controlsOf(before)?.run ?? "resting", runNames[effect]);
  const count = one.sentRuns().length;
  const told = one.told.length;
  one.session.run();
  if (effect !== "sends") {
    assert.equal(one.sentRuns().length, count);
    assert.equal(one.session.state(), before);
    assert.equal(one.told.length, told);
    return;
  }
  assert.equal(one.sentRuns().length, count + 1);
  const after = one.value();
  assert.deepEqual(one.sentRuns().at(-1)?.given, [a, after.level, after.editor.program]);
  assert.equal(one.sentRuns().at(-1)?.given[2], after.editor.program);
  assert.equal(after.controls.run, "waiting");
  assert.equal(after.result, undefined);
  assert.deepEqual(after.board, startBoard);
}

function checkPauseAndGoOn(one: One, effect: Cells["pauseAndGoOn"]): void {
  const before = one.session.state();
  const counts = asked(one);
  if (effect === "rests") {
    assert.equal(controlsOf(before)?.pauseOrGoOn, undefined);
    const timers = one.timers();
    one.session.pause();
    one.session.goOn();
    assert.equal(one.session.state(), before);
    assert.equal(one.timers(), timers);
  } else {
    const value = one.value();
    const { step } = value.board;
    const pauses = effect === "pauses";
    assert.equal(value.controls.pauseOrGoOn, pauses ? "pause" : "go-on");
    // The other half of the control does nothing.
    if (pauses) {
      one.session.goOn();
    } else {
      one.session.pause();
    }
    assert.equal(one.session.state(), value);
    if (pauses) {
      one.session.pause();
    } else {
      one.session.goOn();
    }
    const after = one.value();
    assert.equal(after.board.step, step);
    assert.equal(after.controls.pauseOrGoOn, pauses ? "go-on" : "pause");
    assert.equal(after.result, undefined);
    assert.equal(one.timers(), pauses ? 0 : 1);
  }
  assert.deepEqual(asked(one), counts);
}

function checkBackToStart(one: One, effect: Cells["backToStart"]): void {
  const before = one.session.state();
  const counts = asked(one);
  if (effect === "rests") {
    assert.equal(controlsOf(before)?.backToStart ?? false, false);
    const timers = one.timers();
    one.session.backToStart();
    assert.equal(one.session.state(), before);
    assert.equal(one.timers(), timers);
  } else {
    assert.equal(one.value().controls.backToStart, true);
    one.session.backToStart();
    const after = one.value();
    assert.deepEqual(after.board, startBoard);
    assert.equal(after.result, undefined);
    assert.equal(after.controls.pauseOrGoOn, "go-on");
    assert.equal(after.controls.editor, false);
    assert.equal(one.timers(), 0);
  }
  assert.deepEqual(asked(one), counts);
}

function checkSkip(one: One, effect: Cells["skip"]): void {
  const before = one.session.state();
  const counts = asked(one);
  if (effect === "rests") {
    assert.equal(controlsOf(before)?.skip ?? false, false);
    const timers = one.timers();
    one.session.skip();
    assert.equal(one.session.state(), before);
    assert.equal(one.timers(), timers);
  } else {
    assert.equal(one.value().controls.skip, true);
    one.session.skip();
    const after = one.value();
    assert.equal(after.board.step, walk.length);
    assert.notEqual(after.result, undefined);
    assert.equal(one.timers(), 0);
  }
  assert.deepEqual(asked(one), counts);
}

for (const row of rows) {
  const name = `play session: ${row.state}`;
  test(`${name}, the editor ${row.editor}`, async () => {
    checkEditor(await row.reach(), row.editor);
  });
  test(`${name}, Run ${row.run}`, async () => {
    checkRun(await row.reach(), row.run);
  });
  test(`${name}, pause and go on ${row.pauseAndGoOn}`, async () => {
    checkPauseAndGoOn(await row.reach(), row.pauseAndGoOn);
  });
  test(`${name}, back to start ${row.backToStart}`, async () => {
    checkBackToStart(await row.reach(), row.backToStart);
  });
  test(`${name}, skip ${row.skip}`, async () => {
    checkSkip(await row.reach(), row.skip);
  });
}

test("play session: opening a level reads it once and gives it with the program to begin with", async () => {
  const one = await onLevel();
  const value = one.value();
  assert.equal(one.reads().length, 1);
  assert.deepEqual(value.level, level());
  assert.equal(value.dropped, false);
  assert.deepEqual(value.editor, { program: built, place: [3], selected: undefined });
  assert.equal(value.refused, undefined);
  assert.equal(value.notice, undefined);
  assert.deepEqual(value.board, startBoard);
  assert.equal(value.result, undefined);
  assert.deepEqual(value.controls, {
    ...{ editor: true, run: "ready", pauseOrGoOn: undefined, backToStart: false, skip: false },
  });
  assert.equal(one.sentRuns().length, 0);
});

test("play session: a level that drops the kept program opens empty and says so", async () => {
  const one = await onLevel({ maxBlocks: 2 });
  assert.equal(one.value().dropped, true);
  assert.deepEqual(one.value().editor.program, program());
});

test("play session: without a level the value is that of the reading, and only a failed reading is read again", async () => {
  const one = openApp();
  const bare = (kind: string) => assert.deepEqual(one.session.state(), { kind });
  bare("nothing");
  one.session.readAgain();
  one.open();
  bare("reading");
  one.session.readAgain();
  assert.equal(one.reads().length, 1);
  await one.read(lost);
  bare("not-readable");
  one.session.readAgain();
  bare("reading");
  assert.equal(one.reads().length, 2);
  await one.read(refused("unknown_level"));
  bare("gone");
  one.session.readAgain();
  assert.equal(one.reads().length, 2);
  one.app.screens.goBack("map");
  bare("nothing");
});

test("play session: a level is read again only where a reading failed or a run came too late", async () => {
  const states: Readonly<Record<string, () => Promise<One>>> = {
    "before a run": () => chosen(),
    "while a run waits": () => sent(),
    "with a playback": () => played(2),
    "with a result": () => ended(),
    "after 404": () => answered(refused("unknown_level")),
    "after 403": () => answered(refused("level_locked")),
    "after 422": () => answered(refused("invalid_program")),
    "after a lost answer": () => answered(lost),
    "after 429": () => answered(limited(60)),
  };
  for (const [name, reach] of Object.entries(states)) {
    const one = await reach();
    const before = one.session.state();
    one.session.readAgain();
    assert.equal(one.reads().length, 1, name);
    assert.equal(one.session.state(), before, name);
  }
});

test("play session: a tap on Run sends the program that is shown, and five quick taps send one run", async () => {
  const one = await chosen();
  one.session.edit({ kind: "add", block: "turn_right" });
  const value = one.value();
  for (let tap = 0; tap < 5; tap += 1) {
    one.session.run();
  }
  assert.equal(one.sentRuns().length, 1);
  assert.deepEqual(one.sentRuns()[0]?.given, [a, value.level, value.editor.program]);
  assert.equal(one.sentRuns()[0]?.given[1], value.level);
  assert.equal(one.sentRuns()[0]?.given[2], value.editor.program);
});

test("play session: an empty program is sent once, and the result follows at once", async () => {
  const one = await onLevel({}, program());
  one.session.run();
  assert.equal(one.sentRuns().length, 1);
  await one.answer(success(judged("ended_short", { steps: [], blockCount: 0 })));
  const value = one.value();
  assert.deepEqual(value.result, { outcome: "ended_short", star: "none", mark: { kind: "end" } });
  assert.deepEqual(value.board, startBoard);
  assert.equal(one.timers(), 0);
});

test("play session: nothing is sent without a tap on Run, whatever is opened, changed, left or waited for", async () => {
  const one = await onLevel();
  const disturb = async () => {
    for (const action of everyTap) {
      one.session.edit(action);
    }
    one.app.screens.goBack("map");
    one.open();
    await one.read(success(level()));
    fromPageCache(one);
    await one.read(success(level()));
    one.clock.pass(3_600_000);
    one.next(100);
    await nextTurn();
  };
  await disturb();
  assert.equal(one.sentRuns().length, 0);
  for (const outcome of [success(goal), lost, limited(2), refused("level_version_outdated")]) {
    one.session.run();
    const count = one.sentRuns().length;
    await disturb();
    await one.answer(outcome);
    await disturb();
    assert.equal(one.sentRuns().length, count);
  }
});

test("play session: an answer is played only for the visit of the tap and the level that was run", async () => {
  // A run that says that its visit is no longer shown.
  const runs: PlaySessionParts["runs"] = {
    run: () => Promise.resolve({ result: success(goal), here: false }),
    isBusy: () => false,
    onChange: () => () => {},
  };
  const one = await onLevel({}, built, { parts: { runs } });
  one.session.run();
  await nextTurn();
  assert.equal(one.value().result, undefined);
  assert.equal(one.timers(), 0);
  // The level is read anew while the run waits.
  const other = await sent();
  other.reading.readAgain();
  await other.read(success(level({ version: 2 })));
  await other.answer(success(goal));
  assert.equal(other.value().result, undefined);
  assert.equal(other.value().controls.run, "ready");
  assert.equal(other.timers(), 0);
});

// The first table of task 05 §7.

test("play session: an answer with 200: the trace is played step by step, and the result follows the last step", async () => {
  const one = await answered(success(judged("ended_short")));
  assert.deepEqual(one.value().board, startBoard);
  assert.equal(one.value().result, undefined);
  for (const step of walk) {
    one.next();
    const value = one.value();
    assert.deepEqual(value.board, {
      ...{ position: step.position, direction: step.direction, step: step.step },
      ...{ event: step.event, block: step.block },
    });
    assert.equal(value.result, undefined);
  }
  one.next();
  const value = one.value();
  assert.deepEqual(value.result, { outcome: "ended_short", star: "none", mark: { kind: "end" } });
  // The character stands where the last step left it, and no block runs any more.
  assert.deepEqual(value.board, {
    ...{ position: { x: 0, y: 0 }, direction: "west", step: 4, event: "moved", block: undefined },
  });
  assert.equal(one.timers(), 0);
});

test("play session: an answer with 401: the card is marked, the child is on the start screen and nothing is shown", async () => {
  const one = await sent();
  await one.answer(notKnown);
  assert.equal(one.app.cards.stateOf(a).kind, "unknown");
  assert.equal(one.place(), "start of nobody");
  assert.deepEqual(one.session.state(), { kind: "nothing" });
  assert.equal(one.timers(), 0);
  // Also from a new visit of the same player, when the answer comes late.
  const other = await sent();
  ways["to a new visit of the same level"]?.(other);
  await other.read(success(level()));
  await other.answer(notKnown);
  assert.equal(other.place(), "start of nobody");
  assert.deepEqual(other.session.state(), { kind: "nothing" });
});

test("play session: the goal reached while blocks remain ends the playback there, with success", async () => {
  const steps = [entry(1, "moved", 1, 0, "east", [0]), entry(2, "reached_goal", 2, 0, "east", [1])];
  const one = await answered(success(judged("reached_goal", { steps })));
  one.next(2);
  assert.equal(one.value().result, undefined);
  one.next();
  assert.deepEqual(one.value().result, { outcome: "reached_goal", star: "none", mark: undefined });
  assert.deepEqual(one.value().board.position, { x: 2, y: 0 });
  assert.equal(one.value().board.step, 2);
  assert.equal(one.timers(), 0);
});

test("play session: an answer with 429: the child has to wait, the program can be changed, and only a new tap sends after the time", async () => {
  const one = await answered(limited(3));
  assert.equal(one.value().notice, "wait");
  assert.equal(one.value().result, undefined);
  assert.equal(one.value().controls.run, "waiting");
  one.session.edit({ kind: "add", block: "move" });
  assert.equal(countBlocks(one.value().editor.program), 5);
  assert.equal(one.value().notice, "wait");
  one.session.run();
  one.clock.pass(3_999);
  assert.equal(one.value().controls.run, "waiting");
  const told = one.told.length;
  one.clock.pass(1);
  assert.equal(one.value().controls.run, "ready");
  // The message goes with the wait, and whoever listens is told.
  assert.equal(one.value().notice, undefined);
  assert.equal(one.told.length, told + 1);
  await nextTurn();
  assert.equal(one.sentRuns().length, 1);
  one.session.run();
  assert.equal(one.sentRuns().length, 2);
});

test("play session: an answer with 409: the level has changed, a tap reads it again, and a program that fits comes back", async () => {
  const one = await answered(refused("level_version_outdated"));
  assert.equal(one.value().notice, "outdated");
  assert.equal(one.value().result, undefined);
  // A change of the program does not bring Run back.
  one.session.edit({ kind: "add", block: "turn_right" });
  assert.equal(one.value().controls.run, "resting");
  assert.equal(one.value().notice, "outdated");
  one.session.run();
  assert.equal(one.sentRuns().length, 1);
  const changed = one.value().editor.program;
  one.session.readAgain();
  assert.deepEqual(one.session.state(), { kind: "reading" });
  one.session.readAgain();
  assert.equal(one.reads().length, 2);
  const newer = level({ version: 2 });
  await one.read(success(newer));
  const value = one.value();
  assert.equal(value.level, newer);
  assert.equal(value.notice, undefined);
  assert.equal(value.dropped, false);
  assert.equal(samePrograms(value.editor.program, changed), true);
  assert.equal(value.controls.run, "ready");
  one.session.run();
  assert.equal(one.sentRuns()[1]?.given[1], newer);
});

test("play session: an answer with 409: after another reading a program that no longer fits is dropped, and that is said", async () => {
  const one = await answered(refused("level_version_outdated"));
  one.session.readAgain();
  await one.read(success(level({ version: 2, maxBlocks: 2 })));
  assert.equal(one.value().dropped, true);
  assert.deepEqual(one.value().editor.program, program());
});

test("play session: an answer with 409: a reading that fails can be tried again, and Run waits for the new level", async () => {
  const one = await answered(refused("level_version_outdated"));
  one.session.readAgain();
  await one.read(lost);
  assert.deepEqual(one.session.state(), { kind: "not-readable" });
  one.session.run();
  assert.equal(one.sentRuns().length, 1);
  one.session.readAgain();
  await one.read(success(level({ version: 2 })));
  assert.equal(samePrograms(one.value().editor.program, built), true);
});

for (const [code, notice, status] of [
  ["unknown_level", "gone", "404"],
  ["level_locked", "locked", "403"],
] as const) {
  test(`play session: an answer with ${status}: the level is ${notice}, and Run rests for the whole visit, also after a change`, async () => {
    const one = await answered(refused(code));
    assert.equal(one.value().notice, notice);
    assert.equal(one.value().result, undefined);
    for (const action of everyTap) {
      one.session.edit(action);
      assert.equal(one.value().controls.run, "resting", JSON.stringify(action));
      assert.equal(one.value().notice, notice, JSON.stringify(action));
      one.session.run();
    }
    one.clock.pass(3_600_000);
    one.session.run();
    one.session.readAgain();
    assert.deepEqual([one.sentRuns().length, one.reads().length], [1, 1]);
    // Another visit reads the level and can run.
    one.app.screens.goBack("map");
    one.open();
    await one.read(success(level()));
    assert.equal(one.value().controls.run, "ready");
    assert.equal(one.value().notice, undefined);
  });
}

test("play session: an answer with 422 or any other refusal: a general message, the program stays and Run can be tapped", async () => {
  const own: readonly string[] = [
    ...["unknown_level", "level_locked", "level_version_outdated"],
    ...["rate_limited", "recovery_blocked"],
  ];
  const others = [...errorCodes, "unknown" as const].filter((code) => !own.includes(code));
  assert.ok(others.includes("invalid_program") && others.includes("request_too_large"));
  const one = await chosen();
  for (const code of others) {
    const before = one.value().editor.program;
    one.session.run();
    await one.answer({ kind: "refused", code } as Outcome<JudgedRun>);
    const value = one.value();
    assert.equal(value.notice, "refused", code);
    assert.equal(value.result, undefined, code);
    assert.equal(value.editor.program, before, code);
    assert.equal(value.controls.run, "ready", code);
    assert.equal(value.controls.editor, true, code);
    assert.equal(one.timers(), 0, code);
  }
  assert.equal(one.sentRuns().length, others.length);
});

const reply = (status: number, body: string) => () =>
  Promise.resolve(new Response(body, { status }));

for (const [name, server] of Object.entries({
  "500": reply(500, JSON.stringify({ error: { code: "internal_error" } })),
  "no answer": () => Promise.reject(new TypeError("failed")),
  "no JSON": reply(200, "{"),
  "a wrong form": reply(200, "{}"),
})) {
  test(`play session: an answer with ${name}: it did not work, nothing is claimed, and Run can be tapped`, async () => {
    const one = await onLevel({}, built, { send: server });
    one.session.run();
    for (let turn = 0; turn < 20 && one.value().controls.run !== "ready"; turn += 1) {
      await nextTurn();
    }
    const value = one.value();
    assert.equal(value.notice, "lost");
    assert.equal(value.result, undefined);
    assert.equal(value.editor.program, built);
    assert.equal(value.controls.run, "ready");
    assert.equal(value.controls.editor, true);
    assert.equal(one.timers(), 0);
  });
}

test("play session: a message goes when the next run starts, and an edit keeps it", async () => {
  for (const [outcome, notice] of [
    [lost, "lost"],
    [refused("invalid_program"), "refused"],
  ] as const) {
    const one = await answered(outcome);
    const found: RunNotice | undefined = one.value().notice;
    assert.equal(found, notice);
    one.session.edit({ kind: "add", block: "move" });
    assert.equal(one.value().notice, notice);
    one.session.run();
    assert.equal(one.value().notice, undefined);
  }
});

test("play session: a run that is not sent changes nothing", async () => {
  const runs: PlaySessionParts["runs"] = {
    run: () => Promise.resolve({ result: { kind: "not-sent", reason: "waiting" }, here: true }),
    isBusy: () => false,
    onChange: () => () => {},
  };
  const one = await onLevel({}, built, { parts: { runs } });
  one.session.run();
  await nextTurn();
  const value = one.value();
  assert.equal(value.notice, undefined);
  assert.equal(value.result, undefined);
  assert.equal(value.controls.run, "ready");
  assert.equal(value.editor.program, built);
});

test("play session: nothing of the result can be seen before the end, in the first playback and a repeated one", async () => {
  // The names of the outcome and of the star stand in no step of this trace.
  const data = judged("step_limit", { star: true });
  const hidden = (state: PlayState, when: string) => {
    assert.ok(state.kind === "level", when);
    assert.equal(state.result, undefined, when);
    const { level: _, ...rest } = state;
    assert.doesNotMatch(JSON.stringify(rest), /step_limit|earned|"empty"|mark|outcome|star/, when);
  };
  const one = await answered(success(data));
  for (const round of [1, 2]) {
    for (let step = 0; step <= walk.length; step += 1) {
      hidden(one.session.state(), `round ${round}, step ${step}`);
      one.session.pause();
      hidden(one.session.state(), "held");
      one.session.goOn();
      one.next();
    }
    assert.equal(one.value().result?.outcome, "step_limit");
    one.told.length = 0;
    one.session.backToStart();
    hidden(one.session.state(), "back at the start");
    one.session.goOn();
    hidden(one.session.state(), "going on");
    for (const state of one.told) {
      hidden(state, "told");
    }
  }
  assert.equal(one.sentRuns().length, 1);
});

test("play session: back to start after the result hides it, and going on shows it again without a request", async () => {
  for (const data of [goal, judged("hit_wall")]) {
    const one = await ended(data);
    const first = one.value().result;
    for (const round of [1, 2]) {
      one.session.backToStart();
      assert.equal(one.value().result, undefined, `round ${round}`);
      assert.deepEqual(one.value().board, startBoard);
      assert.equal(one.value().controls.run, "resting");
      one.next(10);
      assert.equal(one.value().result, undefined);
      one.session.goOn();
      one.next(5);
      assert.deepEqual(one.value().result, first);
    }
    assert.deepEqual([one.sentRuns().length, one.reads().length], [1, 1]);
  }
});

test("play session: the star is earned as the answer says, empty only with a star target, and never from a count", async () => {
  const cases: readonly [boolean, number | null, number, RunOutcome, ShownResult["star"]][] = [
    [true, 6, 4, "reached_goal", "earned"],
    [true, null, 4, "reached_goal", "earned"],
    [false, 6, 9, "reached_goal", "empty"],
    [false, null, 1, "reached_goal", "none"],
    // Answers that do not fit the count: shown as they came.
    [true, 1, 99, "reached_goal", "earned"],
    [false, 20, 1, "reached_goal", "empty"],
    // Only a success has a star.
    [false, 6, 4, "hit_wall", "none"],
    [false, 6, 4, "ended_short", "none"],
    [true, 6, 4, "left_grid", "none"],
    [false, 6, 4, "step_limit", "none"],
  ];
  for (const [star, starTarget, blockCount, outcome, expected] of cases) {
    const one = await ended(judged(outcome, { star, blockCount }), { starTarget });
    const words = `${outcome}, star ${star}, target ${starTarget}, count ${blockCount}`;
    assert.equal(one.value().result?.star, expected, words);
  }
});

test("play session: the outcome is that of the answer, also where the trace leads elsewhere", async () => {
  // A step beside the goal, and the goal itself.
  const beside = [entry(1, "moved", 1, 0, "east", [0])];
  const onGoal = [entry(1, "reached_goal", 2, 0, "east", [0])];
  for (const [outcome, steps] of [
    ["reached_goal", beside],
    ["ended_short", onGoal],
  ] as const) {
    const one = await ended(judged(outcome, { steps }));
    assert.equal(one.value().result?.outcome, outcome);
    assert.deepEqual(one.value().board.position, steps[0]?.position);
  }
});

const marked = async (data: JudgedRun, changes: Partial<Level> = {}) =>
  (await ended(data, changes)).value().result?.mark;

test("play session: Builder marks the block of the last step at a wall and at the edge, also inside repeats", async () => {
  for (const outcome of ["hit_wall", "left_grid"] as const) {
    for (const path of [[0], [1, 0], [2], [1, 0, 0]]) {
      const steps = [entry(1, "moved", 1, 0, "east", [0]), entry(2, outcome, 1, 0, "east", path)];
      const mark = await marked(judged(outcome, { steps }));
      assert.deepEqual(mark, { kind: "block", path }, `${outcome} ${path}`);
    }
  }
  // A replaced answer without any step has no block to mark.
  assert.equal(await marked(judged("hit_wall", { steps: [] })), undefined);
});

test("play session: Builder marks the end of a program that ended short, also of an empty one", async () => {
  assert.deepEqual(await marked(judged("ended_short")), { kind: "end" });
  assert.deepEqual(await marked(judged("ended_short", { steps: [] })), { kind: "end" });
});

test("play session: Builder marks no block after too many steps, and nothing after a success", async () => {
  for (const outcome of ["step_limit", "reached_goal"] as const) {
    const one = await ended(judged(outcome));
    assert.equal(one.value().result?.mark, undefined, outcome);
    // Also no block stays marked as running.
    assert.equal(one.value().board.block, undefined, outcome);
  }
});

test("play session: Explorer has no mark, whatever the outcome", async () => {
  for (const outcome of [
    "hit_wall",
    "left_grid",
    "ended_short",
    "step_limit",
    "reached_goal",
  ] as const) {
    const one = await ended(judged(outcome), { pathway: "explorer" });
    assert.equal(one.value().result?.outcome, outcome);
    assert.equal(one.value().result?.mark, undefined, outcome);
    assert.equal(one.value().board.block, undefined, outcome);
  }
});

test("play session: a playback of 200 steps can be skipped to its end", async () => {
  const steps = Array.from({ length: 200 }, (_, at) =>
    entry(at + 1, "turned_left", 0, 0, "north", [0]),
  );
  const one = await answered(success(judged("step_limit", { steps })));
  one.session.skip();
  assert.equal(one.value().board.step, 200);
  assert.equal(one.value().result?.outcome, "step_limit");
  assert.equal(one.timers(), 0);
});

// Each tap that changes the program, with what has to be chosen for it first. The program is
// move, repeat 3 { turn_left }, repeat 2 { }.
const changes: readonly [words: string, choose: readonly number[] | undefined, EditorAction][] = [
  ["adding a move", undefined, { kind: "add", block: "move" }],
  ["adding a turn to the left", undefined, { kind: "add", block: "turn_left" }],
  ["adding a turn to the right", undefined, { kind: "add", block: "turn_right" }],
  ["adding a repeat", undefined, { kind: "add", block: "repeat" }],
  ["moving a block earlier", [1], { kind: "earlier" }],
  ["moving a block later", [0], { kind: "later" }],
  ["taking a block into a repeat", [0], { kind: "into" }],
  ["taking a block out of a repeat", [1, 0], { kind: "out" }],
  ["one repeat fewer", [1], { kind: "fewer" }],
  ["one repeat more", [1], { kind: "more" }],
  ["removing a block", [0], { kind: "remove" }],
];
const three = program(move, repeat(3, left), repeat(2));

for (const [words, choose, action] of changes) {
  test(`play session: ${words} takes the result, its mark and the playback away`, async () => {
    for (const data of [judged("hit_wall"), goal]) {
      const one = await onLevel({}, three);
      one.session.run();
      await one.answer(success(data));
      one.next(5);
      if (choose !== undefined) {
        one.session.edit({ kind: "select", path: choose });
        assert.notEqual(one.value().result, undefined);
      }
      const before = one.value().editor.program;
      one.session.edit(action);
      const value = one.value();
      assert.equal(samePrograms(value.editor.program, before), false);
      assert.equal(value.result, undefined);
      assert.deepEqual(value.board, startBoard);
      assert.equal(value.controls.pauseOrGoOn, undefined);
      assert.equal(value.controls.backToStart, false);
      assert.equal(value.controls.skip, false);
      assert.equal(value.controls.run, "ready");
      assert.equal(one.timers(), 0);
      one.session.backToStart();
      one.session.skip();
      assert.equal(one.session.state(), value);
      assert.deepEqual(one.keeps.at(-1), ["a", "level-1", value.editor.program]);
    }
  });
}

test("play session: a choice, a move of the place, a refused tap and one with nothing to do keep the result", async () => {
  for (const data of [judged("hit_wall"), goal]) {
    const one = await ended(data, { maxBlocks: 4 });
    const result = one.value().result;
    const board = one.value().board;
    const kept = one.value().editor.program;
    const taps: readonly EditorAction[] = [
      { kind: "select", path: [0] },
      { kind: "select", path: [1] },
      { kind: "place-back" },
      { kind: "place-on" },
      { kind: "add", block: "move" },
      { kind: "out" },
      { kind: "fewer" },
    ];
    for (const action of taps) {
      one.session.edit(action);
      const value = one.value();
      assert.equal(value.result, result, JSON.stringify(action));
      assert.deepEqual(value.board, board, JSON.stringify(action));
      assert.equal(value.editor.program, kept, JSON.stringify(action));
      assert.equal(value.controls.backToStart, true, JSON.stringify(action));
    }
  }
});

test("play session: a new run takes the result before it away and puts the character back", async () => {
  const one = await ended(judged("hit_wall"));
  one.session.run();
  assert.equal(one.value().result, undefined);
  assert.deepEqual(one.value().board, startBoard);
  assert.equal(one.sentRuns().length, 2);
  await one.answer(success(goal));
  assert.equal(one.value().result, undefined);
  one.next(5);
  assert.equal(one.value().result?.outcome, "reached_goal");
});

test("play session: play again takes a success away and keeps the program, and without a success does nothing", async () => {
  const one = await ended();
  const before = one.value().editor;
  one.session.playAgain();
  const value = one.value();
  assert.equal(value.result, undefined);
  assert.equal(value.editor, before);
  assert.deepEqual(value.board, startBoard);
  assert.equal(value.controls.run, "ready");
  assert.equal(value.controls.backToStart, false);
  assert.equal(one.timers(), 0);
  const count = one.told.length;
  one.session.playAgain();
  one.session.skip();
  one.session.backToStart();
  assert.equal(one.session.state(), value);
  assert.equal(one.told.length, count);
  for (const reach of [
    () => ended(judged("hit_wall")),
    () => played(2),
    () => sent(),
    () => chosen(),
  ]) {
    const other = await reach();
    const state = other.session.state();
    other.session.playAgain();
    assert.equal(other.session.state(), state);
  }
});

test("play session: every change is kept at once, and a refusal of the editor is told until the next change", async () => {
  const one = await onLevel({ maxBlocks: 4, nestingAllowed: false });
  one.session.edit({ kind: "add", block: "move" });
  assert.equal(one.value().refused, "too-long");
  const refusedValue = one.value();
  // A control with nothing to do is no refusal, and changes nothing.
  one.session.edit({ kind: "out" });
  assert.equal(one.session.state(), refusedValue);
  one.session.edit({ kind: "select", path: [1] });
  assert.equal(one.value().refused, undefined);
  one.session.edit({ kind: "remove" });
  assert.equal(countBlocks(one.value().editor.program), 3);
  one.session.edit({ kind: "add", block: "repeat" });
  one.session.edit({ kind: "add", block: "repeat" });
  assert.equal(one.value().refused, "nested-repeat");
  assert.deepEqual(one.keeps.at(-1), ["a", "level-1", one.value().editor.program]);
  assert.equal(one.keeps.filter(([, , kept]) => countBlocks(kept) > 4).length, 0);
  // Each refusal gives a new value, also the same one twice.
  const before = one.value();
  one.session.edit({ kind: "add", block: "repeat" });
  assert.notEqual(one.value(), before);
  one.session.run();
  assert.equal(one.value().refused, undefined);
});

const fromPageCache = ({ browser }: One) => {
  browser.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
};

const openOther = (position: number) => (one: One) => {
  one.app.screens.goBack("map");
  one.app.place.openLevel({
    ...{ id: `level-${position}`, version: 1, position, pathway: "builder" },
  });
};

// The ways on which a visit is left. The player a began on level-1.
const ways: Readonly<Record<string, (one: One) => void>> = {
  "to the map": ({ app }) => app.screens.goBack("map"),
  "to the settings": ({ app }) => app.screens.open("settings", a),
  "to another level": openOther(2),
  "to a new visit of the same level": openOther(1),
  "out of the page cache": fromPageCache,
  "to the start screen": ({ app }) => app.screens.open("start"),
  "to another player": (one) => {
    one.app.screens.open("start");
    one.open(b);
  },
};

const leftStates: Readonly<Record<string, () => Promise<One>>> = {
  "before a run": () => chosen(),
  "while a run waits": () => sent(),
  "with a playback that runs": () => played(2),
  "with a playback that is held": () => then(played(2), ({ session }) => session.pause()),
  "with a result": () => ended(),
  "with a repeated playback": () =>
    then(replayed(), ({ session }) => {
      session.goOn();
    }),
  "after a refusal": () => answered(refused("level_locked")),
};

for (const [name, reach] of Object.entries(leftStates)) {
  test(`play session: leaving ${name} leaves no timer, and the next visit begins without a playback`, async () => {
    for (const [way, leave] of Object.entries(ways)) {
      const one = await reach();
      leave(one);
      assert.equal(one.timers(), 0, way);
      const state = one.session.state();
      assert.ok(state.kind === "reading" || state.kind === "nothing", way);
      const found = one.told.at(-1);
      assert.ok(found === undefined || found === state, way);
      one.next(10);
      assert.equal(one.timers(), 0, way);
      assert.equal(one.session.state(), state, way);
      // The reading of the new visit, where there is one, gives a level without a playback.
      if (state.kind === "reading") {
        await one.read(success(level({ id: way === "to another level" ? "level-2" : "level-1" })));
        const value = one.value();
        assert.equal(value.result, undefined, way);
        assert.equal(value.notice, undefined, way);
        assert.deepEqual(value.board, startBoard, way);
        assert.equal(value.controls.pauseOrGoOn, undefined, way);
        assert.equal(value.controls.skip, false, way);
      }
    }
  });
}

test("play session: an answer after the child has left changes nothing, and Run becomes free in the new visit", async () => {
  const ends: Readonly<Record<string, Outcome<JudgedRun>>> = {
    "the goal": success(goal),
    "a wall": success(judged("hit_wall")),
    "no answer": lost,
    "a new version": refused("level_version_outdated"),
    "a gone level": refused("unknown_level"),
    "a locked level": refused("level_locked"),
  };
  for (const [name, outcome] of Object.entries(ends)) {
    for (const way of ["to a new visit of the same level", "out of the page cache"]) {
      const words = `${name}, the child ${way}`;
      const one = await sent();
      ways[way]?.(one);
      await one.read(success(level()));
      const before = one.value();
      assert.equal(before.controls.run, "waiting", words);
      assert.equal(before.controls.editor, true, words);
      const count = one.told.length;
      await one.answer(outcome);
      const after = one.value();
      assert.equal(after.result, undefined, words);
      assert.equal(after.notice, undefined, words);
      assert.deepEqual(after.board, startBoard, words);
      assert.equal(after.editor, before.editor, words);
      assert.equal(after.controls.run, "ready", words);
      assert.equal(one.timers(), 0, words);
      // Whoever listens is told that Run is free.
      assert.equal(one.told.length, count + 1, words);
      assert.equal(one.told.at(-1), after, words);
      // Only a new tap sends.
      assert.equal(one.sentRuns().length, 1, words);
      one.session.run();
      assert.equal(one.sentRuns().length, 2, words);
    }
  }
});

test("play session: a 429 that comes after the child has left makes Run wait in the new visit, without a message", async () => {
  const one = await sent();
  ways["to a new visit of the same level"]?.(one);
  await one.read(success(level()));
  await one.answer(limited(60));
  assert.equal(one.value().controls.run, "waiting");
  assert.equal(one.value().notice, undefined);
  assert.equal(one.value().controls.editor, true);
});

test("play session: another player can run at once while the run of the first one waits", async () => {
  const one = await sent();
  ways["to another player"]?.(one);
  await one.read(success(level()));
  assert.equal(one.value().controls.run, "ready");
  one.session.run();
  assert.equal(one.sentRuns().length, 2);
  assert.equal(one.sentRuns()[1]?.given[0], b);
  one.sentRuns()[1]?.answer(success(goal));
  await nextTurn();
  one.next(5);
  assert.equal(one.value().result?.outcome, "reached_goal");
});

test("play session: a return from the page cache reads the level again, with the program and no run", async () => {
  const one = await ended();
  fromPageCache(one);
  assert.equal(one.reads().length, 2);
  assert.equal(one.timers(), 0);
  await one.read(success(level()));
  assert.equal(one.value().result, undefined);
  assert.equal(one.sentRuns().length, 1);
});

// The states from which a child leaves while no success has been noted.
const unsolved: Readonly<Record<string, () => Promise<One>>> = {
  "while the level is built": () => chosen(),
  "while a run waits": () => sent(),
  "with a playback": () => played(2, judged("hit_wall")),
  "with a failure shown": () => ended(judged("ended_short")),
  "after a refusal": () => answered(refused("level_locked")),
  "after a lost answer": () => answered(lost),
};

test("play session: leaving asks nothing and keeps the program, from every state without a success", async () => {
  for (const [name, reach] of Object.entries(unsolved)) {
    const one = await reach();
    one.app.screens.goBack("map");
    assert.equal(one.place(), "map of a", name);
    one.app.place.openLevel({ id: "level-1", version: 1, position: 1, pathway: "builder" });
    await one.read(success(level()));
    assert.equal(samePrograms(one.value().editor.program, built), true, name);
    assert.equal(one.value().dropped, false, name);
  }
});

test("play session: after a success an unchanged program is gone at the next opening, also before the playback ends", async () => {
  for (const passed of [0, 2, 5]) {
    const one = await played(passed);
    ways["to a new visit of the same level"]?.(one);
    await one.read(success(level()));
    assert.deepEqual(one.value().editor.program, program(), `${passed}`);
    assert.equal(one.value().dropped, false);
  }
});

test("play session: after a success a changed program is there at the next opening", async () => {
  const one = await ended();
  one.session.edit({ kind: "add", block: "turn_left" });
  const changed = one.value().editor.program;
  ways["to a new visit of the same level"]?.(one);
  await one.read(success(level()));
  assert.equal(samePrograms(one.value().editor.program, changed), true);
});

test("play session: the value is the same object until something changes, and each change is told once", async () => {
  const one = openApp();
  assert.equal(one.session.state(), one.session.state());
  one.open();
  assert.deepEqual(
    one.told.map(({ kind }) => kind),
    ["reading"],
  );
  await one.read(success(level()));
  const value = one.session.state();
  assert.equal(one.session.state(), value);
  assert.equal(one.told.at(-1), value);
  assert.equal(one.told.length, 2);
  one.session.edit({ kind: "add", block: "move" });
  assert.equal(one.told.length, 3);
  one.session.run();
  assert.equal(one.told.length, 4);
  await one.answer(success(goal));
  assert.equal(one.told.length, 5);
  one.next();
  assert.equal(one.told.length, 6);
  one.session.pause();
  assert.equal(one.told.length, 7);
  one.session.goOn();
  assert.equal(one.told.length, 8);
  one.session.skip();
  assert.equal(one.told.length, 9);
  assert.equal(new Set(one.told).size, one.told.length);
  // A listener that throws would not be heard, so a call of one that has gone is counted.
  let late = 0;
  const stop = one.session.onChange(() => {
    late += 1;
  });
  stop();
  one.session.backToStart();
  assert.equal(one.told.length, 10);
  assert.equal(late, 0);
});
