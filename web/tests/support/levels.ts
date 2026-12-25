// Level trees for a test, their import beside the running server, and runs that solve a
// level. The real import and the real server judge everything: what they refuse is an
// error here with their own reason, and nothing is tried a second time.
//
// The app itself sends no run, so these requests come from test code only. The ID of a
// profile goes into the header and into no error.

import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Pathway, pathways } from "../../src/keys.ts";
import { commandFolder } from "./build-commands.ts";
import { importTree, type StepwiseServer } from "./server.ts";

export interface TreeLevel {
  readonly id: string;
  // The latest version. Each one from 1 on has its file. Usually 1.
  readonly version?: number;
  // Whether the shortest way earns a star. Usually it does.
  readonly hasStarTarget?: boolean;
}

// The levels of each pathway in their order. A pathway that is left out has none, and
// one of the two needs a level.
//
// A stored version is never changed or taken away. So a plan for a later import has every
// level of the one before, with at least its version and the same star target. A level
// that no longer belongs to its pathway stands in "retired".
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

// Every level is a straight way along the upper edge.
const gridSizes: Record<Pathway, number> = { explorer: 5, builder: 6 };
const shortestWay = (pathway: Pathway) =>
  Array.from({ length: gridSizes[pathway] - 1 }, () => ({ type: "move" }));
// Reaches the goal as well, with two blocks more than a star allows.
const longerWay = (pathway: Pathway) => [
  { type: "turn_left" },
  { type: "turn_right" },
  ...shortestWay(pathway),
];

function levelDocument(
  pathway: Pathway,
  { id, hasStarTarget = true }: TreeLevel,
  version: number,
): string {
  const size = gridSizes[pathway];
  const blocks = shortestWay(pathway);
  return JSON.stringify({
    schema_version: 1,
    id,
    version,
    pathway,
    grid: { width: size, height: size },
    walls: [{ x: 2, y: 1 }],
    start: { x: 0, y: 0, direction: "east" },
    goal: { x: size - 1, y: 0 },
    allowed_blocks: ["move", "turn_left", "turn_right"],
    nesting_allowed: false,
    max_blocks: 12,
    ...(hasStarTarget ? { star_target: blocks.length } : {}),
    solution: { blocks },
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
      for (let version = 1; version <= (level.version ?? 1); version += 1) {
        write(`${level.id}.v${version}.json`, levelDocument(pathway, level, version));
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

export interface Solving {
  readonly pathway: Pathway;
  readonly id: string;
  // The server takes the latest one only. Usually 1.
  readonly version?: number;
  // What the run has to earn. The list keeps a star of an earlier run.
  readonly star: boolean;
}

// Sends one run that solves the level. It fails when the server refuses it, as for a
// locked level, or when the run did not end as it was asked for.
//
// A profile has 20 runs at once and then one more each second. This does not wait: the
// run after them fails with the name of the limit.
export async function solveLevel(
  server: Pick<StepwiseServer, "origin">,
  playerId: string,
  { pathway, id, version = 1, star }: Solving,
): Promise<void> {
  const blocks = star ? shortestWay(pathway) : longerWay(pathway);
  const run = { level_id: id, level_version: version, program: { blocks } };
  const result = await ask(server, playerId, "/api/v1/runs", run);
  if (result.outcome !== "reached_goal" || result.star !== star) {
    throw new Error(
      `The run of ${id} ended with "${result.outcome}" and star ${result.star}, not as asked.`,
    );
  }
}
