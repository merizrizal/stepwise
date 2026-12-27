import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type {
  Direction,
  JudgedRun,
  RunOutcome,
  StepEvent,
  TraceStep,
} from "../api/play-answers.ts";
import { FakeClock } from "../storage/fakes.ts";
import type { Clock } from "../storage/locks.ts";
import {
  type Playback,
  type PlaybackParts,
  type PlaybackState,
  playback,
  stepMilliseconds,
} from "./playback.ts";

type Run = Pick<JudgedRun, "steps" | "outcome">;
type Start = PlaybackParts["start"];
type Kind = PlaybackState["kind"];

// The start of every golden level and of most traces here: the top left cell, looking east,
// as the Go helpers that golden_test.go names have it.
const start: Start = { x: 0, y: 0, direction: "east" };

// The fake clock, with a count of the timers that are open and of the times asked for.
function countingClock() {
  const fake = new FakeClock();
  const open = new Set<unknown>();
  const asked: number[] = [];
  let most = 0;
  const clock: Clock = {
    setTimeout(action, milliseconds) {
      const timer: unknown = fake.setTimeout(() => {
        open.delete(timer);
        action();
      }, milliseconds);
      open.add(timer);
      most = Math.max(most, open.size);
      asked.push(milliseconds);
      return timer;
    },
    clearTimeout(timer) {
      open.delete(timer);
      fake.clearTimeout(timer);
    },
  };
  return {
    clock,
    asked,
    open: () => open.size,
    most: () => most,
    pass: (milliseconds: number) => fake.pass(milliseconds),
  };
}

// A playback of this answer on a clock of its own. told holds what a listener saw.
function playing({ steps, outcome }: Run, from: Start = start) {
  const time = countingClock();
  const player = playback({ start: from, steps, outcome, clock: time.clock });
  const told: PlaybackState[] = [];
  player.onChange(() => told.push(player.state()));
  return {
    player,
    time,
    told,
    // Each step time passes on its own, because the fake clock runs a timer at most once in
    // one pass. The number is given, so that a faulty playback still ends the test.
    next(times = 1) {
      for (let passed = 0; passed < times; passed += 1) {
        time.pass(stepMilliseconds);
      }
    },
  };
}

// What a playback of this answer shows at a step; 0 is the start.
function stateOf(run: Run, kind: Kind, step: number, from: Start = start): PlaybackState {
  const one = run.steps[step - 1];
  const picture = {
    step,
    position: one?.position ?? { x: from.x, y: from.y },
    direction: one?.direction ?? from.direction,
    event: one?.event,
    block: one?.block,
  };
  return kind === "ended" ? { ...picture, kind, outcome: run.outcome } : { ...picture, kind };
}

const entry = (
  step: number,
  event: StepEvent,
  x: number,
  y: number,
  direction: Direction,
  block: readonly number[] = [step - 1],
): TraceStep => ({ step, block, event, position: { x, y }, direction });

// Four steps of a program that ends away from the goal.
const walk: Run = {
  outcome: "ended_short",
  steps: [
    entry(1, "moved", 1, 0, "east"),
    entry(2, "turned_right", 1, 0, "south"),
    entry(3, "moved", 1, 1, "south"),
    entry(4, "moved", 1, 2, "south"),
  ],
};
const noSteps: Run = { outcome: "ended_short", steps: [] };

// The steps of walk that the tests below take a control at: before the first one, the first,
// a middle one and the last one.
const places = [0, 1, 2, 4];

// Plays walk to a step, running or held there.
function at(step: number, kind: "running" | "held") {
  const game = playing(walk);
  game.next(step);
  if (kind === "held") {
    game.player.pause();
  }
  assert.deepEqual(game.player.state(), stateOf(walk, kind, step));
  return game;
}

// Plays the rest of walk from the step that is shown, running: each step once and in order,
// then the result.
function playToTheEnd(game: ReturnType<typeof playing>, from: number): void {
  for (let step = from; step < walk.steps.length; step += 1) {
    game.next();
    assert.deepEqual(game.player.state(), stateOf(walk, "running", step + 1));
  }
  game.next();
  assert.deepEqual(game.player.state(), stateOf(walk, "ended", walk.steps.length));
  assert.equal(game.time.open(), 0);
}

const golden = new URL("../../../internal/rules/testdata/golden/", import.meta.url);
const goldenNames = [
  "ended_short",
  "goal_with_blocks_left",
  "hit_wall",
  "left_grid",
  "nested_repeat_reaches_goal",
  "reached_goal",
  "step_limit",
];

test("playback: each golden trace is one of the cases here", () => {
  const files = readdirSync(golden).sort();
  assert.deepEqual(
    files,
    goldenNames.map((name) => `${name}.golden.json`),
  );
});

for (const name of goldenNames) {
  test(`playback: the golden trace ${name} is played step by step, and the result comes last`, () => {
    const written: Run = JSON.parse(readFileSync(new URL(`${name}.golden.json`, golden), "utf8"));
    const count = written.steps.length;
    const game = playing(written);
    if (count > 0) {
      let shown = stateOf(written, "running", 0);
      assert.deepEqual(game.player.state(), shown);
      // One pass more than there are steps: the last one brings the result.
      for (let step = 1; step <= count + 1; step += 1) {
        const before = game.player.state();
        assert.equal(game.time.open(), 1);
        // Nothing changes before the whole step time has passed.
        game.time.pass(stepMilliseconds - 1);
        assert.equal(game.player.state(), before);
        game.time.pass(1);
        shown = step > count ? stateOf(written, "ended", count) : stateOf(written, "running", step);
        assert.deepEqual(game.player.state(), shown);
      }
      assert.equal(game.told.length, count + 1);
    }
    assert.deepEqual(game.player.state(), stateOf(written, "ended", count));
    assert.equal(game.time.open(), 0);
    const last = game.player.state();
    game.next(3);
    assert.equal(game.player.state(), last);
  });
}

// From the middle of a 5 by 5 grid: the cell beside it and the cell at the edge.
const sides = [
  { side: "north", beside: { x: 2, y: 1 }, edge: { x: 2, y: 0 } },
  { side: "east", beside: { x: 3, y: 2 }, edge: { x: 4, y: 2 } },
  { side: "south", beside: { x: 2, y: 3 }, edge: { x: 2, y: 4 } },
  { side: "west", beside: { x: 1, y: 2 }, edge: { x: 0, y: 2 } },
] as const;

for (const { side, beside, edge } of sides) {
  const middle: Start = { x: 2, y: 2, direction: side };

  test(`playback: before a wall to the ${side} the character tries and stays in its cell`, () => {
    const run: Run = {
      outcome: "hit_wall",
      steps: [
        entry(1, "moved", beside.x, beside.y, side),
        entry(2, "hit_wall", beside.x, beside.y, side),
      ],
    };
    const game = playing(run, middle);
    game.next(2);
    assert.deepEqual(game.player.state(), {
      kind: "running",
      step: 2,
      position: beside,
      direction: side,
      event: "hit_wall",
      block: [1],
    });
    game.next();
    assert.deepEqual(game.player.state(), stateOf(run, "ended", 2, middle));
  });

  test(`playback: at the edge to the ${side} the character tries and stays in its cell`, () => {
    const run: Run = {
      outcome: "left_grid",
      steps: [
        entry(1, "moved", beside.x, beside.y, side),
        entry(2, "moved", edge.x, edge.y, side),
        entry(3, "left_grid", edge.x, edge.y, side),
      ],
    };
    const game = playing(run, middle);
    game.next(3);
    assert.deepEqual(game.player.state(), {
      kind: "running",
      step: 3,
      position: edge,
      direction: side,
      event: "left_grid",
      block: [2],
    });
    game.next();
    assert.deepEqual(game.player.state(), stateOf(run, "ended", 3, middle));
  });
}

test("playback: before the first step the character is at the start that was given", () => {
  const from: Start = { x: 3, y: 4, direction: "west" };
  const game = playing(walk, from);
  assert.deepEqual(game.player.state(), {
    kind: "running",
    step: 0,
    position: { x: 3, y: 4 },
    direction: "west",
    event: undefined,
    block: undefined,
  });
});

test("playback: position and direction are those of the entry, also where no movement leads there", () => {
  const run: Run = {
    outcome: "step_limit",
    steps: [
      // A turn whose entry lies two cells further and looks another way than a left turn.
      entry(1, "turned_left", 2, 0, "south"),
      // A move that moves nothing and turns.
      entry(2, "moved", 2, 0, "west"),
      // A turn that looks two cells away.
      entry(3, "turned_right", 0, 4, "north"),
    ],
  };
  const game = playing(run);
  for (const [index, { position, direction }] of run.steps.entries()) {
    game.next();
    assert.deepEqual(game.player.state(), stateOf(run, "running", index + 1));
    assert.deepEqual(
      [game.player.state().position, game.player.state().direction],
      [position, direction],
    );
  }
});

test("playback: the result is the outcome of the answer, whatever the last step says", () => {
  const cases: readonly [RunOutcome, readonly TraceStep[]][] = [
    ["reached_goal", [entry(1, "moved", 1, 0, "east")]],
    ["ended_short", [entry(1, "reached_goal", 1, 0, "east")]],
    ["hit_wall", [entry(1, "turned_left", 0, 0, "north")]],
    ["left_grid", [entry(1, "hit_wall", 0, 0, "east")]],
    ["step_limit", [entry(1, "left_grid", 0, 0, "east")]],
    ["reached_goal", []],
  ];
  for (const [outcome, steps] of cases) {
    const game = playing({ outcome, steps });
    game.next(steps.length + 1);
    assert.deepEqual(game.player.state(), stateOf({ outcome, steps }, "ended", steps.length));
  }
});

test("playback: the block that runs is named by the path of the entry, also in nested repeats", () => {
  const paths = [[0, 0, 0], [0, 0, 1], [0, 0, 0], [0, 1], [1], [2, 0]];
  const run: Run = {
    outcome: "ended_short",
    steps: paths.map((path, index) => entry(index + 1, "turned_left", 0, 0, "north", path)),
  };
  const game = playing(run);
  assert.equal(game.player.state().block, undefined);
  for (const path of paths) {
    game.next();
    assert.deepEqual(game.player.state().block, path);
  }
});

test("playback: no result can be seen before the end, in the first playback and in a repeated one", () => {
  // step_limit names no event, so it can stand nowhere in a state before the end.
  const run: Run = { outcome: "step_limit", steps: walk.steps };
  const hidden = (state: PlaybackState) => {
    assert.notEqual(state.kind, "ended");
    assert.equal("outcome" in state, false);
    assert.equal(JSON.stringify(state).includes("step_limit"), false);
  };
  const game = playing(run);
  for (const round of [1, 2, 3]) {
    for (let step = 0; step <= run.steps.length; step += 1) {
      assert.equal(game.player.state().step, step, `round ${round}`);
      hidden(game.player.state());
      game.player.pause();
      hidden(game.player.state());
      game.player.goOn();
      hidden(game.player.state());
      game.next();
    }
    assert.deepEqual(game.player.state(), stateOf(run, "ended", run.steps.length));
    game.told.length = 0;
    game.player.backToStart();
    hidden(game.player.state());
    game.player.goOn();
    hidden(game.player.state());
    for (const state of game.told) {
      hidden(state);
    }
  }
});

test("playback: the step time is from 250 to 600 ms, and every timer is set for it", () => {
  assert.ok(stepMilliseconds >= 250 && stepMilliseconds <= 600);
  const game = playing(walk);
  game.next(2);
  game.player.pause();
  game.player.goOn();
  game.next(3);
  assert.deepEqual(
    game.time.asked,
    game.time.asked.map(() => stepMilliseconds),
  );
  assert.equal(game.time.asked.length, 6);
});

test("playback: pause holds the step that is shown, and going on continues from it", () => {
  for (const step of places) {
    const game = at(step, "running");
    game.player.pause();
    assert.deepEqual(game.player.state(), stateOf(walk, "held", step));
    assert.equal(game.time.open(), 0);
    const held = game.player.state();
    game.next(10);
    assert.equal(game.player.state(), held);
    game.player.goOn();
    assert.deepEqual(game.player.state(), stateOf(walk, "running", step));
    assert.equal(game.time.open(), 1);
    playToTheEnd(game, step);
  }
});

test("playback: going on waits a whole step time, also after a pause in the middle of one", () => {
  const game = at(1, "running");
  game.time.pass(stepMilliseconds - 100);
  game.player.pause();
  game.time.pass(10 * stepMilliseconds);
  game.player.goOn();
  game.time.pass(stepMilliseconds - 1);
  assert.deepEqual(game.player.state(), stateOf(walk, "running", 1));
  game.time.pass(1);
  assert.deepEqual(game.player.state(), stateOf(walk, "running", 2));
});

test("playback: back to start shows the start and holds there, from every step, running or held", () => {
  for (const kind of ["running", "held"] as const) {
    for (const step of places) {
      const game = at(step, kind);
      game.player.backToStart();
      assert.deepEqual(game.player.state(), stateOf(walk, "held", 0));
      assert.equal(game.time.open(), 0);
      const held = game.player.state();
      game.next(10);
      assert.equal(game.player.state(), held);
      // Going on plays the same steps again.
      game.player.goOn();
      assert.deepEqual(game.player.state(), stateOf(walk, "running", 0));
      playToTheEnd(game, 0);
    }
  }
});

test("playback: skip shows the last step and gives the result at once, from every step", () => {
  for (const kind of ["running", "held"] as const) {
    for (const step of places) {
      const game = at(step, kind);
      game.told.length = 0;
      game.player.skip();
      assert.deepEqual(game.player.state(), stateOf(walk, "ended", 4));
      assert.equal(game.told.length, 1);
      assert.equal(game.time.open(), 0);
      const ended = game.player.state();
      game.next(10);
      assert.equal(game.player.state(), ended);
    }
  }
});

test("playback: after the result, back to start hides it and going on plays the same steps again", () => {
  const cases: readonly Run[] = [
    { outcome: "reached_goal", steps: walk.steps },
    { outcome: "hit_wall", steps: walk.steps },
  ];
  for (const run of cases) {
    const game = playing(run);
    game.next(5);
    for (const round of [1, 2]) {
      assert.deepEqual(game.player.state(), stateOf(run, "ended", 4), `round ${round}`);
      game.player.backToStart();
      assert.deepEqual(game.player.state(), stateOf(run, "held", 0));
      assert.equal(game.time.open(), 0);
      game.next(10);
      assert.deepEqual(game.player.state(), stateOf(run, "held", 0));
      game.player.goOn();
      for (let step = 1; step <= 4; step += 1) {
        game.next();
        assert.deepEqual(game.player.state(), stateOf(run, "running", step));
      }
      game.next();
    }
  }
});

test("playback: without steps the result is there at once with the character at the start", () => {
  const from: Start = { x: 2, y: 3, direction: "north" };
  const game = playing(noSteps, from);
  assert.deepEqual(game.player.state(), {
    kind: "ended",
    step: 0,
    position: { x: 2, y: 3 },
    direction: "north",
    event: undefined,
    block: undefined,
    outcome: "ended_short",
  });
  assert.equal(game.time.asked.length, 0);
  const ended = game.player.state();
  game.next(3);
  assert.equal(game.player.state(), ended);
  assert.equal(game.told.length, 0);
});

test("playback: skip leads to the end of 200 steps at once", () => {
  const run: Run = {
    outcome: "step_limit",
    steps: Array.from({ length: 200 }, (_, index) =>
      entry(index + 1, "turned_left", 0, 0, "north", [0]),
    ),
  };
  const game = playing(run);
  game.player.skip();
  assert.deepEqual(game.player.state(), stateOf(run, "ended", 200));
  assert.equal(game.time.open(), 0);
});

// The table of GR-A10: what each control does in each state of a playback. A cell holds what
// is shown afterwards, or null where the control rests.
type Control = "pause" | "goOn" | "backToStart" | "skip";
type Effect = readonly [Kind, number] | null;

interface Row {
  readonly state: string;
  readonly run: Run;
  readonly reach: (game: ReturnType<typeof playing>) => void;
  readonly pause: Effect;
  readonly goOn: Effect;
  readonly backToStart: Effect;
  readonly skip: Effect;
}

const resting = { pause: null, goOn: null, backToStart: null, skip: null };

const rows: readonly Row[] = [
  {
    state: "running before the first step",
    run: walk,
    reach: () => {},
    pause: ["held", 0],
    goOn: null,
    backToStart: ["held", 0],
    skip: ["ended", 4],
  },
  {
    state: "running at a middle step",
    run: walk,
    reach: (game) => game.next(2),
    pause: ["held", 2],
    goOn: null,
    backToStart: ["held", 0],
    skip: ["ended", 4],
  },
  {
    state: "running at the last step",
    run: walk,
    reach: (game) => game.next(4),
    pause: ["held", 4],
    goOn: null,
    backToStart: ["held", 0],
    skip: ["ended", 4],
  },
  {
    state: "held before the first step",
    run: walk,
    reach: (game) => game.player.pause(),
    pause: null,
    goOn: ["running", 0],
    backToStart: null,
    skip: ["ended", 4],
  },
  {
    state: "held at a middle step",
    run: walk,
    reach: (game) => {
      game.next(2);
      game.player.pause();
    },
    pause: null,
    goOn: ["running", 2],
    backToStart: ["held", 0],
    skip: ["ended", 4],
  },
  {
    state: "held at the last step",
    run: walk,
    reach: (game) => {
      game.next(4);
      game.player.pause();
    },
    pause: null,
    goOn: ["running", 4],
    backToStart: ["held", 0],
    skip: ["ended", 4],
  },
  {
    state: "with the result shown",
    run: walk,
    reach: (game) => game.next(5),
    pause: null,
    goOn: null,
    backToStart: ["held", 0],
    skip: null,
  },
  // After back to start from the result, the states of a running and a held playback hold again.
  {
    state: "held before the first step again after the result",
    run: walk,
    reach: (game) => {
      game.next(5);
      game.player.backToStart();
    },
    pause: null,
    goOn: ["running", 0],
    backToStart: null,
    skip: ["ended", 4],
  },
  {
    state: "running at a middle step again after the result",
    run: walk,
    reach: (game) => {
      game.next(5);
      game.player.backToStart();
      game.player.goOn();
      game.next(2);
    },
    pause: ["held", 2],
    goOn: null,
    backToStart: ["held", 0],
    skip: ["ended", 4],
  },
  {
    state: "with the result of an answer without steps",
    run: noSteps,
    reach: () => {},
    ...resting,
  },
  {
    state: "with nothing to play, closed while it ran",
    run: walk,
    reach: (game) => {
      game.next(2);
      game.player.close();
    },
    ...resting,
  },
  {
    state: "with nothing to play, closed after the result",
    run: walk,
    reach: (game) => {
      game.next(5);
      game.player.close();
    },
    ...resting,
  },
];

const effects: Record<Control, string> = {
  pause: "holds the step that is shown",
  goOn: "goes on from the step that is shown",
  backToStart: "shows the start without a result and holds there",
  skip: "shows the last step and the result",
};

for (const row of rows) {
  for (const control of ["pause", "goOn", "backToStart", "skip"] as const) {
    const effect = row[control];
    const does = effect === null ? "rests" : effects[control];

    test(`playback: ${row.state}, ${control} ${does}`, () => {
      const game = playing(row.run);
      row.reach(game);
      const before = game.player.state();
      const open = game.time.open();
      const asked = game.time.asked.length;
      game.told.length = 0;
      game.player[control]();
      if (effect === null) {
        // Nothing changes, nobody is told and the timers stay as they were.
        assert.equal(game.player.state(), before);
        assert.equal(game.told.length, 0);
        assert.equal(game.time.open(), open);
        assert.equal(game.time.asked.length, asked);
        return;
      }
      const [kind, step] = effect;
      assert.deepEqual(game.player.state(), stateOf(row.run, kind, step));
      assert.deepEqual(game.told, [game.player.state()]);
      assert.equal(game.time.open(), kind === "running" ? 1 : 0);
    });
  }
}

test("playback: a control that rests does not begin the time of the step again", () => {
  const game = at(1, "running");
  game.time.pass(stepMilliseconds - 100);
  game.player.goOn();
  game.time.pass(100);
  assert.deepEqual(game.player.state(), stateOf(walk, "running", 2));
});

test("playback: two controls quickly after each other leave one timer at most", () => {
  const controls = ["pause", "goOn", "backToStart", "skip", "close"] as const;
  const reaches: readonly ((game: ReturnType<typeof playing>) => void)[] = [
    (game) => game.next(2),
    (game) => {
      game.next(2);
      game.player.pause();
    },
    (game) => game.next(5),
  ];
  for (const reach of reaches) {
    for (const first of controls) {
      for (const second of controls) {
        const name = `${first}, then ${second}`;
        const game = playing(walk);
        reach(game);
        game.player[first]();
        game.player[second]();
        const runs = first !== "close" && second !== "close";
        const { kind, step } = game.player.state();
        assert.equal(game.time.open(), runs && kind === "running" ? 1 : 0, name);
        assert.ok(game.time.most() <= 1, name);
        const before = game.player.state();
        game.next();
        if (runs && kind === "running") {
          // One step on, never two. After the last one the result.
          assert.deepEqual(
            game.player.state(),
            step < 4 ? stateOf(walk, "running", step + 1) : stateOf(walk, "ended", 4),
            name,
          );
        } else {
          assert.equal(game.player.state(), before, name);
        }
      }
    }
  }
});

test("playback: pause and go on many times leave one timer, and the steps keep their time", () => {
  const game = at(1, "running");
  for (let tap = 0; tap < 20; tap += 1) {
    game.player.pause();
    game.player.goOn();
    assert.equal(game.time.open(), 1);
  }
  assert.equal(game.time.most(), 1);
  game.time.pass(stepMilliseconds);
  assert.deepEqual(game.player.state(), stateOf(walk, "running", 2));
});

test("playback: a control that a listener takes at a change leaves no timer behind", () => {
  const cases: readonly [Control | "close", PlaybackState][] = [
    ["pause", stateOf(walk, "held", 1)],
    ["backToStart", stateOf(walk, "held", 0)],
    ["skip", stateOf(walk, "ended", 4)],
    ["close", stateOf(walk, "running", 1)],
  ];
  for (const [control, expected] of cases) {
    const game = playing(walk);
    const stop = game.player.onChange(() => {
      stop();
      game.player[control]();
    });
    game.next();
    assert.deepEqual(game.player.state(), expected, control);
    assert.equal(game.time.open(), 0, control);
    game.next(3);
    assert.deepEqual(game.player.state(), expected, control);
  }
});

test("playback: after it is closed, no timer stays and nobody is told", () => {
  for (const step of places) {
    for (const kind of ["running", "held"] as const) {
      const game = at(step, kind);
      game.told.length = 0;
      const before = game.player.state();
      game.player.close();
      game.player.close();
      assert.equal(game.time.open(), 0);
      game.next(10);
      for (const control of ["pause", "goOn", "backToStart", "skip"] as const) {
        game.player[control]();
      }
      assert.equal(game.player.state(), before);
      assert.equal(game.told.length, 0);
      assert.equal(game.time.open(), 0);
    }
  }
});

test("playback: a listener that has gone is told no more, and each playback tells its own", () => {
  const first = playing(walk);
  const second = playing(walk);
  let told = 0;
  const stop = first.player.onChange(() => {
    told += 1;
  });
  first.next();
  assert.equal(told, 1);
  stop();
  first.next();
  assert.equal(told, 1);
  assert.equal(first.told.length, 2);
  assert.equal(second.told.length, 0);
});

test("playback: the state is the same object until something changes", () => {
  const player: Playback = playing(walk).player;
  assert.equal(player.state(), player.state());
});

// What the module may import. None of them holds a program or a level.
const imports = ["../api/play-answers.ts", "../app/navigation.ts", "../storage/locks.ts"];

// What the module may not name. Its time comes from the clock that is given.
const forbidden = [
  /program/i,
  /wall/i,
  /\bLevel\b/,
  /\bdocument\b/,
  /\bwindow\b/,
  /(?<!clock\.)\bsetTimeout\(/,
  /\bsetInterval\b/,
  /\brequestAnimationFrame\b/,
  /transitionend|animationend/,
];

function faultsOfSource(text: string): string[] {
  return [
    ...[...text.matchAll(/(?:from|import) *\(?"([^"]+)"/g)]
      .map((found) => String(found[1]))
      .filter((path) => !imports.includes(path))
      .map((path) => `imports ${path}`),
    ...forbidden.filter((word) => word.test(text)).map((word) => `names ${word.source}`),
  ];
}

const source = readFileSync(new URL("./playback.ts", import.meta.url), "utf8");

test("playback: the module is given no program and no walls, and has no page or timer of its own", () => {
  assert.deepEqual(faultsOfSource(source), []);
  // The search finds what it looks for.
  const planted = [
    'import { blockAt } from "./program.ts";',
    'import type { Block } from "./editor.ts";',
    'const one = await import("../api/client.ts");',
    "const walls = [];",
    'import type { Level } from "../api/play-answers.ts";',
    "setTimeout(next, 10);",
    "window.requestAnimationFrame(next);",
  ];
  for (const line of planted) {
    assert.notDeepEqual(faultsOfSource(`${source}\n${line}`), [], line);
  }
});

// A constant of a module whose name says that it is the time of a step.
const stepTime =
  /\b(?:const|let|var)\s+(\w*(?:step|tick)\w*(?:milliseconds|ms|time|delay|duration|interval|speed|pace)\w*)/gi;

const stepTimes = (files: readonly { path: string; text: string }[]): string[] =>
  files.flatMap(({ path, text }) =>
    [...text.matchAll(stepTime)].map((found) => `${path}: ${found[1]}`),
  );

test("playback: the step time is written once in web/src", () => {
  const root = new URL("../", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"))
    .map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));
  assert.ok(files.length > 20);
  assert.deepEqual(stepTimes(files), ["play/playback.ts: stepMilliseconds"]);
  assert.deepEqual(stepTimes([{ path: "x.ts", text: "const stepDelay = 300;" }]), [
    "x.ts: stepDelay",
  ]);
  assert.deepEqual(stepTimes([{ path: "x.ts", text: "export const msPerStepTime = 300;" }]), [
    "x.ts: msPerStepTime",
  ]);
});
