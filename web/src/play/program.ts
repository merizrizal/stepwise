// The program of a child in the browser: the same tree of blocks that the server reads
// (ADR 0005 §3.3). This module counts it, finds a block, compares two programs, checks
// whether a program fits a level and builds what is sent. Nothing here says where a program
// leads.

export const blockTypes = ["move", "turn_left", "turn_right", "repeat"] as const;

export type BlockType = (typeof blockTypes)[number];

export type Block =
  | { readonly type: Exclude<BlockType, "repeat"> }
  | { readonly type: "repeat"; readonly count: number; readonly body: readonly Block[] };

export interface Program {
  readonly blocks: readonly Block[];
}

// What a level says about a program.
export interface LevelLimits {
  readonly allowedBlocks: readonly BlockType[];
  readonly nestingAllowed: boolean;
  readonly maxBlocks: number;
}

// The bounds of FR-07, as in internal/rules/program.go. The depth is the number of repeats
// inside each other.
const minCount = 2;
const maxCount = 9;
const maxDepth = 2;

// The one counting rule (D-07, R-P5): every block counts once, and a repeat counts once
// besides the blocks in its body. Its count does not multiply them.
export function countBlocks({ blocks }: Program): number {
  let total = 0;
  for (const block of blocks) {
    total += 1;
    if (block.type === "repeat") {
      total += countBlocks({ blocks: block.body });
    }
  }
  return total;
}

// The block at a path of places, as a step of a trace names it: [0] is the first block,
// [2, 0] the first block in the body of the third. undefined: the program has no block
// there.
export function blockAt({ blocks }: Program, path: readonly number[]): Block | undefined {
  let list: readonly Block[] | undefined = blocks;
  let found: Block | undefined;
  for (const place of path) {
    found = list?.[place];
    list = found?.type === "repeat" ? found.body : undefined;
  }
  return found;
}

// Whether both have the same blocks in the same order, with the same counts.
export function samePrograms(one: Program, other: Program): boolean {
  return (
    one.blocks.length === other.blocks.length &&
    one.blocks.every((block, place) => sameBlock(block, other.blocks[place]))
  );
}

function sameBlock(one: Block, other: Block | undefined): boolean {
  if (one.type !== "repeat") {
    return other?.type === one.type;
  }
  return (
    other?.type === "repeat" &&
    other.count === one.count &&
    samePrograms({ blocks: one.body }, { blocks: other.body })
  );
}

// Why a program does not fit a level. "nested-repeat": a repeat in a repeat on a level that
// allows none. "too-deep": more than two repeats inside each other, on any level.
export type Misfit = "block-not-allowed" | "nested-repeat" | "bad-count" | "too-deep" | "too-long";

// Checks a program against a level as ValidateProgram of the server does (R-P4). The server
// checks again, and its answer is final. undefined: the program fits. Of several reasons it
// gives the first in the order of the server: block by block as they are written, each
// before its body, and the length last. An empty program and an empty repeat fit (R-P7).
export function misfitOf(program: Program, limits: LevelLimits): Misfit | undefined {
  return (
    misfitInside(program.blocks, limits, 0) ??
    (countBlocks(program) > limits.maxBlocks ? "too-long" : undefined)
  );
}

// depth: the number of repeats around these blocks.
function misfitInside(
  blocks: readonly Block[],
  limits: LevelLimits,
  depth: number,
): Misfit | undefined {
  for (const block of blocks) {
    if (!limits.allowedBlocks.includes(block.type)) {
      return "block-not-allowed";
    }
    if (block.type !== "repeat") {
      continue;
    }
    if (depth > 0 && !limits.nestingAllowed) {
      return "nested-repeat";
    }
    if (!Number.isInteger(block.count) || block.count < minCount || block.count > maxCount) {
      return "bad-count";
    }
    if (depth >= maxDepth) {
      return "too-deep";
    }
    const inside = misfitInside(block.body, limits, depth + 1);
    if (inside !== undefined) {
      return inside;
    }
  }
  return undefined;
}

// What is sent for a program. It is built from named members only, so that nothing else
// can go along, and count and body stand on a repeat only (R-P1).
export function wireForm({ blocks }: Program): Program {
  return {
    blocks: blocks.map(
      (block): Block =>
        block.type === "repeat"
          ? { type: block.type, count: block.count, body: wireForm({ blocks: block.body }).blocks }
          : { type: block.type },
    ),
  };
}
