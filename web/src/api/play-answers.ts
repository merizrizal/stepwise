// The readers of the two answers of the play screen, the one of a level read and the one of
// a run (ADR 0005 §3.6, GR-C2). An answer that does not have the form is lost. Only the form
// is checked: whether an outcome, a star or a count is right is for the server alone to say,
// and nothing here follows a program. A result is built from named members only, so that an
// extra member of an answer goes no further.

import { type Pathway, pathways } from "../keys.ts";
import { blockAt, blockTypes, type LevelLimits, type Program } from "../play/program.ts";
import { type ExpectedAnswer, isMembers, isWhole } from "./outcome.ts";

// The most steps that a trace can have: MaxSteps of internal/rules/run.go, which a test
// reads and compares (GR-C5).
export const maxSteps = 200;

// A grid is square and has 5 to 8 cells on each side (D-16, GR-B1).
const smallestSide = 5;
const largestSide = 8;

// The names as internal/rules writes them.
const directions = ["north", "east", "south", "west"] as const;
const runOutcomes = ["reached_goal", "hit_wall", "left_grid", "ended_short", "step_limit"] as const;
const stepEvents = [
  "moved",
  "turned_left",
  "turned_right",
  "hit_wall",
  "left_grid",
  "reached_goal",
] as const;

export type Direction = (typeof directions)[number];
export type RunOutcome = (typeof runOutcomes)[number];
export type StepEvent = (typeof stepEvents)[number];

export interface Cell {
  readonly x: number;
  readonly y: number;
}

// A level as it was read. It holds the three limits that a program is checked against.
export interface Level extends LevelLimits {
  readonly id: string;
  readonly version: number;
  readonly pathway: Pathway;
  readonly grid: { readonly width: number; readonly height: number };
  readonly walls: readonly Cell[];
  readonly start: Cell & { readonly direction: Direction };
  readonly goal: Cell;
  // null: the level has no star target.
  readonly starTarget: number | null;
}

export interface TraceStep {
  readonly step: number;
  // The places of the block that ran, as blockAt takes them.
  readonly block: readonly number[];
  readonly event: StepEvent;
  // Where the character stands and looks after the step.
  readonly position: Cell;
  readonly direction: Direction;
}

export interface JudgedRun {
  readonly outcome: RunOutcome;
  readonly star: boolean;
  readonly blockCount: number;
  readonly steps: readonly TraceStep[];
}

type Grid = Level["grid"];

function oneOf<T extends string>(names: readonly T[], value: unknown): T | undefined {
  return names.find((one) => one === value);
}

// One wrong entry makes the whole list wrong.
function readList<T>(
  value: unknown,
  read: (entry: unknown, place: number) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const list: T[] = [];
  for (const [place, entry] of value.entries()) {
    const one = read(entry, place);
    if (one === undefined) {
      return undefined;
    }
    list.push(one);
  }
  return list;
}

function readGrid(value: unknown): Grid | undefined {
  if (
    !isMembers(value) ||
    !isWhole(value.width, smallestSide) ||
    value.width > largestSide ||
    value.height !== value.width
  ) {
    return undefined;
  }
  return { width: value.width, height: value.width };
}

// A cell inside the grid.
function readCell(value: unknown, { width, height }: Grid): Cell | undefined {
  if (
    !isMembers(value) ||
    !isWhole(value.x, 0) ||
    !isWhole(value.y, 0) ||
    value.x >= width ||
    value.y >= height
  ) {
    return undefined;
  }
  return { x: value.x, y: value.y };
}

function readStart(value: unknown, grid: Grid): Level["start"] | undefined {
  const cell = readCell(value, grid);
  const direction = isMembers(value) ? oneOf(directions, value.direction) : undefined;
  return cell === undefined || direction === undefined ? undefined : { ...cell, direction };
}

// The answer to the reading of the level with this ID. Another ID is lost. The rules of the
// server for a level are not repeated beyond the form, the grid and the places in it.
export function levelAnswer(id: string): ExpectedAnswer<Level> {
  return {
    status: 200,
    withBearer: true,
    read(body) {
      if (
        !isMembers(body) ||
        body.schema_version !== 1 ||
        body.id !== id ||
        !isWhole(body.version, 1) ||
        typeof body.nesting_allowed !== "boolean" ||
        !isWhole(body.max_blocks, 1) ||
        // The member is left out when there is no target. null is another form.
        !(body.star_target === undefined || isWhole(body.star_target, 1))
      ) {
        return undefined;
      }
      const pathway = oneOf(pathways, body.pathway);
      const grid = readGrid(body.grid);
      if (pathway === undefined || grid === undefined) {
        return undefined;
      }
      const walls = readList(body.walls, (wall) => readCell(wall, grid));
      const start = readStart(body.start, grid);
      const goal = readCell(body.goal, grid);
      const allowedBlocks = readList(body.allowed_blocks, (name) => oneOf(blockTypes, name));
      if (
        walls === undefined ||
        start === undefined ||
        goal === undefined ||
        allowedBlocks === undefined
      ) {
        return undefined;
      }
      return {
        id,
        version: body.version,
        pathway,
        grid,
        walls,
        start,
        goal,
        allowedBlocks,
        nestingAllowed: body.nesting_allowed,
        maxBlocks: body.max_blocks,
        starTarget: body.star_target ?? null,
      };
    },
  };
}

// The entry at this place of a trace, counted from 0. Its step number is one more. Its path
// has to name a block of the program that was sent.
function readStep(
  entry: unknown,
  place: number,
  grid: Grid,
  program: Program,
): TraceStep | undefined {
  if (!isMembers(entry) || entry.step !== place + 1) {
    return undefined;
  }
  const block = readList(entry.block, (one) => (isWhole(one, 0) ? one : undefined));
  const event = oneOf(stepEvents, entry.event);
  const position = readCell(entry.position, grid);
  const direction = oneOf(directions, entry.direction);
  if (
    block === undefined ||
    blockAt(program, block) === undefined ||
    event === undefined ||
    position === undefined ||
    direction === undefined
  ) {
    return undefined;
  }
  return { step: entry.step, block, event, position, direction };
}

// The answer to a run of this program on this level.
export function runAnswer(level: Level, program: Program): ExpectedAnswer<JudgedRun> {
  return {
    status: 200,
    withBearer: true,
    read(body) {
      if (
        !isMembers(body) ||
        typeof body.star !== "boolean" ||
        !isWhole(body.block_count, 0) ||
        !Array.isArray(body.steps) ||
        body.steps.length > maxSteps
      ) {
        return undefined;
      }
      const outcome = oneOf(runOutcomes, body.outcome);
      const steps = readList(body.steps, (entry, place) =>
        readStep(entry, place, level.grid, program),
      );
      if (outcome === undefined || steps === undefined) {
        return undefined;
      }
      return { outcome, star: body.star, blockCount: body.block_count, steps };
    },
  };
}
