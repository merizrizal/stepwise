import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type Block, countBlocks, misfitOf, type Program } from "../play/program.ts";
import { readAnswer } from "./outcome.ts";
import {
  type Cell,
  type Direction,
  type JudgedRun,
  type Level,
  levelAnswer,
  maxSteps,
  type RunOutcome,
  runAnswer,
  type StepEvent,
  type TraceStep,
} from "./play-answers.ts";

type Members = Record<string, unknown>;

const golden = new URL("../../../internal/rules/testdata/golden/", import.meta.url);
const runSource = readFileSync(new URL("../../../internal/rules/run.go", import.meta.url), "utf8");

// An answer with the status of a success. A text is sent as it is.
const answered = (body: unknown) => ({
  status: 200,
  body: typeof body === "string" ? body : JSON.stringify(body),
  retryAfter: null,
});

// The members of an object but one.
const without = (value: object, name: string): Members =>
  Object.fromEntries(Object.entries(value).filter(([member]) => member !== name));

// The level of the Go tests of the rules, as the server writes a level
// (internal/rules/client.go).
const explorer = {
  schema_version: 1,
  id: "explorer-01",
  version: 1,
  pathway: "explorer",
  grid: { width: 5, height: 5 },
  walls: [{ x: 2, y: 1 }],
  start: { x: 0, y: 0, direction: "east" },
  goal: { x: 4, y: 0 },
  allowed_blocks: ["move", "turn_left", "turn_right"],
  nesting_allowed: false,
  max_blocks: 12,
  star_target: 4,
};
const wallAhead = { ...explorer, walls: [{ x: 1, y: 0 }] };
const nesting = {
  ...explorer,
  pathway: "builder",
  grid: { width: 6, height: 6 },
  allowed_blocks: ["move", "turn_left", "turn_right", "repeat"],
  nesting_allowed: true,
  max_blocks: 20,
};

const explorerRead: Level = {
  id: "explorer-01",
  version: 1,
  pathway: "explorer",
  grid: { width: 5, height: 5 },
  walls: [{ x: 2, y: 1 }],
  start: { x: 0, y: 0, direction: "east" },
  goal: { x: 4, y: 0 },
  allowedBlocks: ["move", "turn_left", "turn_right"],
  nestingAllowed: false,
  maxBlocks: 12,
  starTarget: 4,
};

function levelRead(body: Members): Level {
  const outcome = readAnswer(answered(body), levelAnswer(String(body.id)));
  assert.ok(outcome.kind === "success", JSON.stringify(body));
  return outcome.data;
}

const move: Block = { type: "move" };
const turnLeft: Block = { type: "turn_left" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
const program = (...blocks: Block[]): Program => ({ blocks });

// The seven golden cases: the level and the program of each, as golden_test.go and its
// helpers write them.
const goldenCases: readonly { name: string; level: Members; sent: Program }[] = [
  { name: "reached_goal", level: explorer, sent: program(move, move, move, move) },
  { name: "hit_wall", level: wallAhead, sent: program(move, turnLeft) },
  { name: "left_grid", level: explorer, sent: program(turnLeft, move) },
  { name: "ended_short", level: explorer, sent: program() },
  {
    name: "step_limit",
    level: nesting,
    sent: program(repeat(8, repeat(5, turnLeft, turnLeft, turnLeft, turnLeft, turnLeft)), turnLeft),
  },
  { name: "nested_repeat_reaches_goal", level: nesting, sent: program(repeat(2, repeat(2, move))) },
  {
    name: "goal_with_blocks_left",
    level: explorer,
    sent: program(move, move, move, move, turnLeft, move),
  },
];

// A run for the wrong forms: its program has the paths [0], [0, 0], [0, 1] and [1].
const sentProgram = program(repeat(2, move, turnLeft), move);

const step = (
  number: number,
  block: number[],
  event: StepEvent,
  position: Cell,
  direction: Direction,
): TraceStep => ({ step: number, block, event, position, direction });

const first = step(1, [0, 0], "moved", { x: 1, y: 0 }, "east");
const second = step(2, [0, 1], "turned_left", { x: 1, y: 0 }, "north");
const third = step(3, [1], "left_grid", { x: 1, y: 0 }, "north");
const runBody = {
  outcome: "left_grid",
  star: false,
  block_count: 4,
  steps: [first, second, third],
};

// The run with another second step.
const changedStep = (changes: Members) => ({
  ...runBody,
  steps: [first, { ...second, ...changes }, third],
});

const turns = (count: number) => ({
  ...runBody,
  outcome: "step_limit",
  steps: Array.from({ length: count }, (_, at) =>
    step(at + 1, [1], "turned_left", { x: 0, y: 0 }, "north"),
  ),
});

function runRead(body: unknown): JudgedRun {
  const outcome = readAnswer(answered(body), runAnswer(levelRead(nesting), sentProgram));
  assert.ok(outcome.kind === "success", JSON.stringify(body));
  return outcome.data;
}

test("level answer: a right answer is read with every member, the version too", () => {
  assert.deepEqual(levelRead(explorer), explorerRead);
  assert.deepEqual(levelRead({ ...without(nesting, "star_target"), version: 7 }), {
    ...explorerRead,
    version: 7,
    pathway: "builder",
    grid: { width: 6, height: 6 },
    allowedBlocks: ["move", "turn_left", "turn_right", "repeat"],
    nestingAllowed: true,
    maxBlocks: 20,
    starTarget: null,
  });
});

test("level answer: every grid from 5 by 5 to 8 by 8 is read, to its last cell", () => {
  for (const side of [5, 6, 7, 8]) {
    const corner = { x: side - 1, y: side - 1 };
    const read = levelRead({
      ...nesting,
      grid: { width: side, height: side },
      walls: [{ x: side - 1, y: 0 }],
      start: { ...corner, direction: "west" },
      goal: { x: 0, y: side - 1 },
    });
    assert.deepEqual(read.grid, { width: side, height: side });
    assert.deepEqual(read.start, { ...corner, direction: "west" });
  }
});

test("level answer: every start direction, no walls and each longest program are read", () => {
  for (const direction of ["north", "east", "south", "west"]) {
    const read = levelRead({ ...explorer, start: { x: 0, y: 0, direction } });
    assert.equal(read.start.direction, direction);
  }
  assert.deepEqual(levelRead({ ...explorer, walls: [] }).walls, []);
  for (const longest of [1, 12, 20]) {
    assert.equal(levelRead({ ...explorer, max_blocks: longest }).maxBlocks, longest);
  }
});

test("level answer: a level rule of the server that the contract does not name is not repeated", () => {
  // The server refuses each of these levels at import. The reader checks the form only.
  const odd: Members[] = [
    { walls: [{ x: 0, y: 0 }] },
    {
      walls: [
        { x: 2, y: 1 },
        { x: 2, y: 1 },
      ],
    },
    { goal: { x: 0, y: 0 } },
    { allowed_blocks: [] },
    { star_target: 13 },
    { nesting_allowed: true },
    { grid: { width: 8, height: 8 } },
  ];
  for (const changes of odd) {
    levelRead({ ...explorer, ...changes });
  }
});

test("level answer: an extra member goes no further", () => {
  const read = levelRead({
    ...explorer,
    extra: "kept out",
    grid: { ...explorer.grid, extra: 1 },
    walls: [{ x: 2, y: 1, extra: 1 }],
    start: { ...explorer.start, extra: 1 },
    goal: { ...explorer.goal, extra: 1 },
  });
  assert.deepEqual(read, explorerRead);
});

const atStart = (changes: Members) => ({ ...explorer, start: { ...explorer.start, ...changes } });

const wrongLevels: readonly [string, unknown][] = [
  ["a text that is no JSON", "{"],
  ["a page instead of JSON", "<!DOCTYPE html><title>Login</title>"],
  ["an empty body", ""],
  ["null", "null"],
  ["a list", [explorer]],
  ["schema_version 2", { ...explorer, schema_version: 2 }],
  ["schema_version as a text", { ...explorer, schema_version: "1" }],
  ["another level ID", { ...explorer, id: "explorer-02" }],
  ["an ID that is no text", { ...explorer, id: 1 }],
  ["version 0", { ...explorer, version: 0 }],
  ["a version that is no whole number", { ...explorer, version: 1.5 }],
  ["a version as a text", { ...explorer, version: "1" }],
  ["an unknown pathway", { ...explorer, pathway: "wizard" }],
  ["a grid that is no object", { ...explorer, grid: 5 }],
  ["a grid that is not square", { ...explorer, grid: { width: 5, height: 6 } }],
  ["a grid 4 by 4", { ...explorer, grid: { width: 4, height: 4 }, goal: { x: 3, y: 0 } }],
  ["a grid 9 by 9", { ...explorer, grid: { width: 9, height: 9 } }],
  ["a grid side as a text", { ...explorer, grid: { width: "5", height: "5" } }],
  ["grid.width missing", { ...explorer, grid: { height: 5 } }],
  ["grid.height missing", { ...explorer, grid: { width: 5 } }],
  ["walls that are no list", { ...explorer, walls: {} }],
  ["walls that are null", { ...explorer, walls: null }],
  ["a wall that is no object", { ...explorer, walls: [[2, 1]] }],
  ["a wall without x", { ...explorer, walls: [{ y: 1 }] }],
  ["a wall without y", { ...explorer, walls: [{ x: 2 }] }],
  [
    "a wall right of the grid",
    {
      ...explorer,
      walls: [
        { x: 2, y: 1 },
        { x: 5, y: 1 },
      ],
    },
  ],
  ["a wall below the grid", { ...explorer, walls: [{ x: 2, y: 5 }] }],
  ["a wall left of the grid", { ...explorer, walls: [{ x: -1, y: 1 }] }],
  ["a start that is no object", { ...explorer, start: null }],
  ["start.x missing", { ...explorer, start: without(explorer.start, "x") }],
  ["start.y missing", { ...explorer, start: without(explorer.start, "y") }],
  ["start.direction missing", { ...explorer, start: without(explorer.start, "direction") }],
  ["an unknown start direction", atStart({ direction: "up" })],
  ["a start outside the grid", atStart({ x: 5 })],
  ["goal.x missing", { ...explorer, goal: { y: 0 } }],
  ["goal.y missing", { ...explorer, goal: { x: 4 } }],
  ["a goal outside the grid", { ...explorer, goal: { x: 4, y: 5 } }],
  ["a goal that is no whole number", { ...explorer, goal: { x: 3.5, y: 0 } }],
  ["allowed blocks that are no list", { ...explorer, allowed_blocks: "move" }],
  ["an unknown block", { ...explorer, allowed_blocks: ["move", "jump"] }],
  ["a block that is no text", { ...explorer, allowed_blocks: [1] }],
  ["nesting_allowed as a text", { ...explorer, nesting_allowed: "false" }],
  ["nesting_allowed as 0", { ...explorer, nesting_allowed: 0 }],
  ["max_blocks 0", { ...explorer, max_blocks: 0 }],
  ["max_blocks that is no whole number", { ...explorer, max_blocks: 12.5 }],
  ["max_blocks as a text", { ...explorer, max_blocks: "12" }],
  ["star_target null", { ...explorer, star_target: null }],
  ["star_target 0", { ...explorer, star_target: 0 }],
  ["a star_target that is no whole number", { ...explorer, star_target: 4.5 }],
  ["star_target as a text", { ...explorer, star_target: "4" }],
  // Every member but the star target, which may be left out.
  ...[
    "schema_version",
    "id",
    "version",
    "pathway",
    "grid",
    "walls",
    "start",
    "goal",
    "allowed_blocks",
    "nesting_allowed",
    "max_blocks",
  ].map((name): [string, unknown] => [`${name} missing`, without(explorer, name)]),
];

for (const [name, body] of wrongLevels) {
  test(`level answer: ${name} is lost`, () => {
    const outcome = readAnswer(answered(body), levelAnswer(explorer.id));
    assert.deepEqual(outcome, { kind: "lost" });
  });
}

test("run answer: each golden file is one of the cases here", () => {
  const files = readdirSync(golden).sort();
  assert.deepEqual(files, goldenCases.map(({ name }) => `${name}.golden.json`).sort());
  assert.equal(files.length, 7);
});

for (const { name, level, sent } of goldenCases) {
  test(`run answer: the golden file ${name} is read with every step`, () => {
    const text = readFileSync(new URL(`${name}.golden.json`, golden), "utf8");
    const written = JSON.parse(text);
    const read = levelRead(level);
    // The level and the program written here are those of the file.
    assert.equal(misfitOf(sent, read), undefined);
    assert.equal(countBlocks(sent), written.block_count);
    assert.deepEqual(readAnswer(answered(text), runAnswer(read, sent)), {
      kind: "success",
      data: {
        outcome: written.outcome,
        star: written.star,
        blockCount: written.block_count,
        steps: written.steps,
      },
    });
  });
}

// The names that run.go gives to one of its types.
function serverNames(type: "Outcome" | "Event" | "Direction"): string[] {
  const line = new RegExp(`^\\t${type}\\w+\\s+${type} = "([a-z_]+)"$`, "gm");
  return [...runSource.matchAll(line)].map((found) => String(found[1]));
}

test("run answer: every outcome, event and direction that run.go names is accepted", () => {
  const outcomes = serverNames("Outcome") as RunOutcome[];
  const events = serverNames("Event") as StepEvent[];
  const directions = serverNames("Direction") as Direction[];
  assert.deepEqual([outcomes.length, events.length, directions.length], [5, 6, 4]);
  for (const outcome of outcomes) {
    assert.equal(runRead({ ...runBody, outcome }).outcome, outcome);
  }
  for (const event of events) {
    assert.equal(runRead(changedStep({ event })).steps[1]?.event, event);
  }
  for (const direction of directions) {
    assert.equal(runRead(changedStep({ direction })).steps[1]?.direction, direction);
  }
});

test("run answer: 200 steps are read", () => {
  assert.equal(runRead(turns(200)).steps.length, 200);
});

test("run answer: a trace that does not follow from the program is accepted", () => {
  // A turn whose entry lies two cells further, and a move named for the turn block.
  const further = { event: "turned_left", position: { x: 3, y: 0 } };
  assert.deepEqual(runRead(changedStep(further)).steps[1]?.position, { x: 3, y: 0 });
  assert.equal(runRead(changedStep({ event: "moved" })).steps[1]?.event, "moved");
});

test("run answer: an outcome that does not fit the last event is accepted", () => {
  assert.equal(runRead({ ...runBody, outcome: "reached_goal" }).outcome, "reached_goal");
  assert.equal(runRead({ ...runBody, outcome: "ended_short", steps: [] }).steps.length, 0);
  assert.equal(runRead({ ...runBody, outcome: "hit_wall", steps: [] }).outcome, "hit_wall");
});

test("run answer: a star and a block count that do not fit the program are accepted", () => {
  const read = runRead({ ...runBody, star: true, block_count: 99 });
  assert.deepEqual([read.star, read.blockCount], [true, 99]);
  assert.equal(runRead({ ...runBody, block_count: 0 }).blockCount, 0);
});

test("run answer: an extra member goes no further", () => {
  const read = runRead({
    ...changedStep({ extra: 1, position: { ...second.position, extra: 1 } }),
    extra: "kept out",
  });
  assert.deepEqual(read, {
    outcome: "left_grid",
    star: false,
    blockCount: 4,
    steps: [first, second, third],
  });
});

const at = (position: unknown) => changedStep({ position });
const along = (block: unknown) => changedStep({ block });

const wrongRuns: readonly [string, unknown][] = [
  ["a text that is no JSON", "{"],
  ["a page instead of JSON", "<!DOCTYPE html><title>Login</title>"],
  ["an empty body", ""],
  ["null", "null"],
  ["a list", [runBody]],
  ["an unknown outcome", { ...runBody, outcome: "won" }],
  ["an outcome that is no text", { ...runBody, outcome: 1 }],
  ["a star as a text", { ...runBody, star: "false" }],
  ["a star as 0", { ...runBody, star: 0 }],
  ["a star that is null", { ...runBody, star: null }],
  ["a block_count that is no whole number", { ...runBody, block_count: 4.5 }],
  ["a block_count as a text", { ...runBody, block_count: "4" }],
  ["a negative block_count", { ...runBody, block_count: -1 }],
  ["steps that are no list", { ...runBody, steps: {} }],
  ["steps that are null", { ...runBody, steps: null }],
  ["201 steps", turns(201)],
  ["a step that is no object", { ...runBody, steps: [first, null, third] }],
  ["a step number that is repeated", changedStep({ step: 1 })],
  ["a step number that is left out", changedStep({ step: 3 })],
  ["a first step numbered 0", { ...runBody, steps: [{ ...first, step: 0 }] }],
  ["a step number as a text", changedStep({ step: "2" })],
  ["an unknown event", changedStep({ event: "jumped" })],
  ["an unknown direction", changedStep({ direction: "up" })],
  ["a position that is no object", at([1, 0])],
  ["a position right of the grid", at({ x: 6, y: 0 })],
  ["a position below the grid", at({ x: 1, y: 6 })],
  ["a position left of the grid", at({ x: -1, y: 0 })],
  ["a position above the grid", at({ x: 1, y: -1 })],
  ["a position that is no whole number", at({ x: 0.5, y: 0 })],
  ["a position as a text", at({ x: "1", y: 0 })],
  ["position.x missing", at({ y: 0 })],
  ["position.y missing", at({ x: 1 })],
  ["a path behind the last block", along([2])],
  ["a path behind the last block of a body", along([0, 2])],
  ["a path below a block that is no repeat", along([1, 0])],
  ["a path deeper than the program", along([0, 0, 0])],
  ["an empty path", along([])],
  ["a path that is no list", along(1)],
  ["a path with a negative place", along([-1])],
  ["a path with a broken place", along([0.5])],
  ["a path with a place as a text", along(["1"])],
  ["a path with a word as its place", along(["length"])],
  ...["outcome", "star", "block_count", "steps"].map((name): [string, unknown] => [
    `${name} missing`,
    without(runBody, name),
  ]),
  ...["step", "block", "event", "position", "direction"].map((name): [string, unknown] => [
    `${name} of a step missing`,
    { ...runBody, steps: [first, without(second, name), third] },
  ]),
];

for (const [name, body] of wrongRuns) {
  test(`run answer: ${name} is lost`, () => {
    const expected = runAnswer(levelRead(nesting), sentProgram);
    assert.deepEqual(readAnswer(answered(body), expected), { kind: "lost" });
  });
}

function readStepLimit(source: string): number {
  const limit = /^const MaxSteps = ([0-9]+)$/m.exec(source)?.[1];
  assert.ok(limit !== undefined, "no constant MaxSteps");
  return Number(limit);
}

function compareStepLimit(source: string): string[] {
  const server = readStepLimit(source);
  return server === maxSteps ? [] : [`the server allows ${server} steps, the app ${maxSteps}`];
}

function changedRunSource(to: string): string {
  const changed = runSource.replace(`const MaxSteps = ${maxSteps}`, () => to);
  assert.notEqual(changed, runSource);
  return changed;
}

test("step limit: the app allows as many steps as MaxSteps of run.go", () => {
  assert.deepEqual(compareStepLimit(runSource), []);
});

test("step limit: a changed copy of run.go is reported", () => {
  const changed = changedRunSource(`const MaxSteps = ${maxSteps + 1}`);
  assert.deepEqual(compareStepLimit(changed), [
    `the server allows ${maxSteps + 1} steps, the app ${maxSteps}`,
  ]);
});

test("step limit: a text without the constant is an error", () => {
  const texts = [
    "",
    changedRunSource(""),
    changedRunSource(`// const MaxSteps = ${maxSteps}`),
    changedRunSource("const MaxSteps = limit"),
    changedRunSource(`const maxSteps = ${maxSteps}`),
  ];
  for (const source of texts) {
    assert.throws(() => compareStepLimit(source), /no constant MaxSteps/);
  }
});
