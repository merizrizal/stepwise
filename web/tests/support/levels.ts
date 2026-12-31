// Level trees for a test, their import beside the running server, and runs that solve a
// level. The real import and the real server judge everything: what they refuse is an
// error here with their own reason, and nothing is tried a second time.
//
// A level of a tree is the straight one, or has contents of its own, as the ones that are
// written by hand here. None of them is a level of the game.
//
// The runs here are for what a test needs done before the page is used, so they come from test code
// and not from the app. The ID of a profile goes into the header and into no error.

import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Cell, Direction, RunOutcome, StepEvent } from "../../src/api/play-answers.ts";
import { type Pathway, pathways } from "../../src/keys.ts";
import type { Block, BlockType } from "../../src/play/program.ts";
import { commandFolder } from "./build-commands.ts";
import { importTree, type StepwiseServer } from "./server.ts";

// What one version of a level holds. Its ID, version and pathway come from the tree.
export interface LevelContent {
  // The grid is square.
  readonly size: number;
  readonly walls: readonly Cell[];
  readonly start: Cell & { readonly direction: Direction };
  readonly goal: Cell;
  readonly allowedBlocks: readonly BlockType[];
  readonly nestingAllowed: boolean;
  readonly maxBlocks: number;
  // A level may have none.
  readonly starTarget?: number;
  // The shortest way to the goal, which is also the solution in the file.
  readonly way: readonly Block[];
  // Reaches the goal with more blocks, too many for the star. A level with a star target
  // needs one.
  readonly longerWay?: readonly Block[];
}

export interface TreeLevel {
  readonly id: string;
  // The latest version of a straight level. Each one from 1 on has its file. Usually 1.
  readonly version?: number;
  // Whether the shortest way of a straight level earns a star. Usually it does.
  readonly hasStarTarget?: boolean;
  // In place of the straight level: what each version holds, the first entry for version 1.
  // So the last one is the latest, and version and hasStarTarget are not given.
  readonly contents?: readonly LevelContent[];
}

// The levels of each pathway in their order. A pathway that is left out has none, and
// one of the two needs a level.
//
// A stored version is never changed or taken away. So a plan for a later import has every
// level of the one before, with at least its versions, each with the same content and star
// target. A level that no longer belongs to its pathway stands in "retired".
export interface TreePlan extends Partial<Record<Pathway, readonly TreeLevel[]>> {
  readonly retired?: Partial<Record<Pathway, readonly TreeLevel[]>>;
}

// "explorer-1", "explorer-2" and so on.
export function numberedLevels(
  pathway: Pathway,
  count: number,
  more: Omit<TreeLevel, "id"> = {},
): TreeLevel[] {
  return Array.from({ length: count }, (_, index) => ({ id: `${pathway}-${index + 1}`, ...more }));
}

const move = { type: "move" } as const;
const left = { type: "turn_left" } as const;
const right = { type: "turn_right" } as const;
const moves = (count: number): Block[] => Array.from({ length: count }, () => move);
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
// Two turns that change nothing, and two blocks more.
const detour = (way: readonly Block[]): Block[] => [left, right, ...way];
const cell = (x: number, y: number): Cell => ({ x, y });
const turning = ["move", "turn_left", "turn_right"] as const;
const everyBlock = [...turning, "repeat"] as const;

// The straight level is a way along the upper edge.
const gridSizes: Record<Pathway, number> = { explorer: 5, builder: 6 };
function straightLevel(pathway: Pathway, hasStarTarget = true): LevelContent {
  const size = gridSizes[pathway];
  const way = moves(size - 1);
  return {
    size,
    walls: [cell(2, 1)],
    start: { x: 0, y: 0, direction: "east" },
    goal: cell(size - 1, 0),
    allowedBlocks: turning,
    nestingAllowed: false,
    maxBlocks: 12,
    way,
    ...(hasStarTarget ? { starTarget: way.length, longerWay: detour(way) } : {}),
  };
}

const withContent = (id: string, content: LevelContent) => ({
  id,
  contents: [content] as const,
});

const turningWay = [...moves(2), right, ...moves(2), left, ...moves(2)];
// Three turns to the right are the one turn to the left.
const onlyRightWay = [...moves(2), right, right, right, ...moves(2)];
const stairWay = [repeat(5, move, right, move, left)];
const nestedWay = [repeat(2, repeat(3, move), right, repeat(3, move), left), move];
// 20 blocks, two repeats deep, and the last one reaches the goal.
const longestWay = [
  left,
  right,
  repeat(2, repeat(3, left, right, move), right, repeat(3, right, left, move), left),
  left,
  left,
  right,
  right,
  left,
  right,
  move,
];

// Levels written by hand, for what a straight way does not show.
export const testLevels = {
  // Explorer: walls and turns, 5 by 5.
  wallsAndTurns: withContent("walls-and-turns", {
    size: 5,
    walls: [cell(3, 0), cell(3, 1), cell(1, 2)],
    start: { x: 0, y: 0, direction: "east" },
    goal: cell(4, 2),
    allowedBlocks: turning,
    nestingAllowed: false,
    maxBlocks: 12,
    starTarget: 8,
    way: turningWay,
    longerWay: detour(turningWay),
  }),
  // Explorer: a palette of two blocks.
  fewBlocks: withContent("few-blocks", {
    size: 5,
    walls: [cell(1, 3)],
    start: { x: 0, y: 4, direction: "east" },
    goal: cell(2, 2),
    allowedBlocks: ["move", "turn_right"],
    nestingAllowed: false,
    maxBlocks: 12,
    starTarget: 7,
    way: onlyRightWay,
    longerWay: [right, right, right, right, ...onlyRightWay],
  }),
  // Explorer: no star target.
  noStarTarget: withContent("no-star-target", {
    size: 5,
    walls: [cell(2, 3)],
    start: { x: 4, y: 4, direction: "west" },
    goal: cell(1, 2),
    allowedBlocks: turning,
    nestingAllowed: false,
    maxBlocks: 12,
    way: [...moves(3), right, ...moves(2)],
  }),
  // Explorer: "repeat", 6 by 6, a stair of five steps between walls.
  explorerRepeat: withContent("explorer-repeat", {
    size: 6,
    walls: [
      cell(2, 0),
      cell(0, 1),
      cell(3, 1),
      cell(1, 2),
      cell(4, 2),
      cell(2, 3),
      cell(5, 3),
      cell(3, 4),
    ],
    start: { x: 0, y: 0, direction: "east" },
    goal: cell(5, 5),
    allowedBlocks: everyBlock,
    nestingAllowed: false,
    maxBlocks: 12,
    starTarget: 5,
    way: stairWay,
    longerWay: detour(stairWay),
  }),
  // Builder: "repeat" without nesting, 7 by 7.
  builderRepeat: withContent("builder-repeat", {
    size: 7,
    walls: [cell(3, 3), cell(1, 5), cell(4, 2), cell(2, 1)],
    start: { x: 0, y: 6, direction: "east" },
    goal: cell(6, 0),
    allowedBlocks: everyBlock,
    nestingAllowed: false,
    maxBlocks: 20,
    starTarget: 5,
    way: [repeat(6, move), left, repeat(6, move)],
    longerWay: [...moves(6), left, ...moves(6)],
  }),
  // Builder: nesting, 8 by 8, with a longer way of 20 blocks. The endless program below
  // runs on it.
  builderNested: withContent("builder-nested", {
    size: 8,
    walls: [
      cell(4, 0),
      cell(0, 4),
      cell(2, 2),
      cell(5, 2),
      cell(3, 4),
      cell(7, 3),
      cell(5, 6),
      cell(6, 7),
    ],
    start: { x: 0, y: 0, direction: "east" },
    goal: cell(7, 6),
    allowedBlocks: everyBlock,
    nestingAllowed: true,
    maxBlocks: 20,
    starTarget: 8,
    way: nestedWay,
    longerWay: longestWay,
  }),
};

// Turns only, on a level with nesting: 9 times 9 times 3 steps are 243, and a run ends
// after 200.
export const endlessWay: readonly Block[] = [repeat(9, repeat(9, left, left, left))];

// Every level written by hand, each at a position where the import allows it, with straight
// levels in front. None stands behind position 9.
export const testTree = {
  explorer: [
    testLevels.wallsAndTurns,
    testLevels.fewBlocks,
    testLevels.noStarTarget,
    ...numberedLevels("explorer", 8).slice(3),
    testLevels.explorerRepeat,
  ],
  builder: [
    ...numberedLevels("builder", 3),
    testLevels.builderRepeat,
    ...numberedLevels("builder", 8).slice(4),
    testLevels.builderNested,
  ],
} satisfies TreePlan;

// What each version of a level holds, from version 1 on.
function contentsOf(
  pathway: Pathway,
  { id, version, hasStarTarget, contents }: TreeLevel,
): readonly LevelContent[] {
  if (contents === undefined) {
    return Array.from({ length: version ?? 1 }, () => straightLevel(pathway, hasStarTarget));
  }
  if (contents.length === 0 || version !== undefined || hasStarTarget !== undefined) {
    throw new Error(`${id} needs one content for each version, and nothing beside them.`);
  }
  return contents;
}

function levelDocument(
  pathway: Pathway,
  id: string,
  version: number,
  content: LevelContent,
): string {
  const { size, starTarget } = content;
  return JSON.stringify({
    schema_version: 1,
    id,
    version,
    pathway,
    grid: { width: size, height: size },
    walls: content.walls,
    start: content.start,
    goal: content.goal,
    allowed_blocks: content.allowedBlocks,
    nesting_allowed: content.nestingAllowed,
    max_blocks: content.maxBlocks,
    ...(starTarget === undefined ? {} : { star_target: starTarget }),
    solution: { blocks: content.way },
  });
}

// Gives the directory of a new tree, for the start of a server. The end of the run
// removes it. The tree is not checked here, because each import does that.
export function writeTree(plan: TreePlan): string {
  const tree = mkdtempSync(join(commandFolder(), "levels-"));
  for (const pathway of pathways) {
    const order = plan[pathway] ?? [];
    const retired = plan.retired?.[pathway] ?? [];
    mkdirSync(join(tree, pathway));
    const write = (name: string, text: string) => writeFileSync(join(tree, pathway, name), text);
    const lines = (levels: readonly TreeLevel[]) => levels.map(({ id }) => `${id}\n`).join("");
    write("order.txt", lines(order));
    write("retired.txt", lines(retired));
    for (const level of [...order, ...retired]) {
      for (const [at, content] of contentsOf(pathway, level).entries()) {
        write(`${level.id}.v${at + 1}.json`, levelDocument(pathway, level.id, at + 1, content));
      }
    }
  }
  return tree;
}

// Stores a new tree beside the running server. The next list that it gives has it.
export async function importLevels(
  { database }: Pick<StepwiseServer, "database">,
  plan: TreePlan,
): Promise<void> {
  // The import would make a new one, which no server reads and nobody removes.
  if (!existsSync(database)) {
    throw new Error("There is no database: the server was stopped.");
  }
  await importTree(writeTree(plan), database);
}

// Far above the time of an answer, and below the 30 s of a test.
const answerLimit = 10_000;

// Gives the parsed body of a 200, and an error for everything else.
async function ask(
  { origin }: Pick<StepwiseServer, "origin">,
  playerId: string,
  path: string,
  content?: object,
): Promise<Record<string, unknown>> {
  const request = `${content ? "POST" : "GET"} ${path}`;
  let answer: Response;
  let body: Record<string, unknown> | undefined;
  try {
    answer = await fetch(origin + path, {
      method: content ? "POST" : "GET",
      headers: { Authorization: `Bearer ${playerId}`, "Content-Type": "application/json" },
      body: content ? JSON.stringify(content) : null,
      signal: AbortSignal.timeout(answerLimit),
    });
    const text = await answer.text();
    try {
      body = JSON.parse(text);
    } catch {
      // Not from the server itself. The status says enough.
    }
  } catch {
    // The text of this error can hold the header and so the ID.
    throw new Error(`${request} has no answer.`);
  }
  if (answer.status !== 200 || !body) {
    const { code = "no code", limit } = (body?.error ?? {}) as Record<string, unknown>;
    const reason = limit === undefined ? code : `${code} (${limit})`;
    throw new Error(`${request} was refused: ${answer.status} ${reason}`);
  }
  return body;
}

export interface ListedLevel {
  readonly id: string;
  readonly version: number;
  readonly position: number;
  readonly state: string;
  readonly star: boolean;
  readonly best_blocks: number | null;
}

// The list as the server gives it at this moment, not as the app reads it.
export async function listLevels(
  server: Pick<StepwiseServer, "origin">,
  playerId: string,
  pathway: Pathway,
): Promise<ListedLevel[]> {
  const body = await ask(server, playerId, `/api/v1/pathways/${pathway}/levels`);
  if (body.pathway !== pathway || !Array.isArray(body.levels)) {
    throw new Error("The answer is no list of this pathway.");
  }
  return body.levels;
}

interface RunAnswer {
  readonly outcome: RunOutcome;
  readonly star: boolean;
  readonly block_count: number;
  readonly steps: readonly { readonly step: number; readonly event: StepEvent }[];
}

// Sends one run and gives what the server says, whatever the outcome. It fails when the
// server refuses the run.
//
// A profile has 20 runs at once and then one more each second. This does not wait: the
// run after them fails with the name of the limit.
export async function runLevel(
  server: Pick<StepwiseServer, "origin">,
  playerId: string,
  { id, version = 1 }: { readonly id: string; readonly version?: number },
  blocks: readonly Block[],
): Promise<RunAnswer> {
  const run = { level_id: id, level_version: version, program: { blocks } };
  return (await ask(server, playerId, "/api/v1/runs", run)) as unknown as RunAnswer;
}

// The runs that a new profile has at once.
const runsAtOnce = 20;

// Uses up the runs of a profile that has run nothing yet: sends all that it has at once, all
// together, and then one more, which the server has to refuse with the limit of the profile. The
// first run has the given program and the others an empty one. The server gives a run back one
// second after the first of them, so whatever is to be refused as well has to be sent at once.
// Nothing is tried a second time.
export async function useUpRuns(
  server: Pick<StepwiseServer, "origin">,
  playerId: string,
  level: { readonly id: string; readonly version?: number },
  first: readonly Block[],
): Promise<void> {
  await Promise.all(
    Array.from({ length: runsAtOnce }, (_, at) =>
      runLevel(server, playerId, level, at === 0 ? first : []),
    ),
  );
  const reason = await runLevel(server, playerId, level, []).then(
    () => "it was let through",
    (error: Error) => error.message,
  );
  if (!reason.endsWith("429 rate_limited (run_player)")) {
    throw new Error(`The runs of the profile are not used up: ${reason}`);
  }
}

export interface Solving {
  readonly pathway: Pathway;
  readonly id: string;
  // The server takes the latest one only. Usually 1.
  readonly version?: number;
  // What the run has to earn. The list keeps a star of an earlier run.
  readonly star: boolean;
  // What this version holds. Without it the level is a straight one.
  readonly content?: LevelContent;
}

// Sends one run that solves the level: its way for a star, and its longer way for none. A
// level without a star target has its way alone. It fails when the server refuses the run,
// as for a locked level, or when the run did not end as it was asked for.
export async function solveLevel(
  server: Pick<StepwiseServer, "origin">,
  playerId: string,
  { pathway, id, version = 1, star, content = straightLevel(pathway) }: Solving,
): Promise<void> {
  const blocks = star ? content.way : (content.longerWay ?? content.way);
  const result = await runLevel(server, playerId, { id, version }, blocks);
  if (result.outcome !== "reached_goal" || result.star !== star) {
    throw new Error(
      `The run of ${id} ended with "${result.outcome}" and star ${result.star}, not as asked.`,
    );
  }
}

// The highest position that a new player is brought to, which takes 8 runs.
const highestPosition = 9;

// Brings a new player to a position of a pathway: solves every level before it in order,
// each by its way, with the star where there is a target. The plan is the one that the
// server has.
export async function solveBefore(
  server: Pick<StepwiseServer, "origin">,
  playerId: string,
  plan: TreePlan,
  pathway: Pathway,
  position: number,
): Promise<void> {
  const order = plan[pathway] ?? [];
  if (position < 1 || position > Math.min(order.length, highestPosition)) {
    throw new Error(`No player is brought to position ${position} of ${order.length}.`);
  }
  for (const level of order.slice(0, position - 1)) {
    const contents = contentsOf(pathway, level);
    const content = contents.at(-1) as LevelContent;
    const star = content.starTarget !== undefined;
    const solving = { pathway, id: level.id, version: contents.length, star, content };
    await solveLevel(server, playerId, solving);
  }
}
