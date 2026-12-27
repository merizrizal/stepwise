import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Block,
  type BlockType,
  blockAt,
  blockTypes,
  countBlocks,
  type LevelLimits,
  type Misfit,
  misfitOf,
  type Program,
  samePrograms,
  wireForm,
} from "./program.ts";

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const right: Block = { type: "turn_right" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
const program = (...blocks: Block[]): Program => ({ blocks });
const moves = (count: number): Block[] => Array.from({ length: count }, () => move);

const everything: LevelLimits = { allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 };
const limits = (changes: Partial<LevelLimits>): LevelLimits => ({ ...everything, ...changes });
const allowing = (...types: BlockType[]): LevelLimits => limits({ allowedBlocks: types });

// The examples of R-P5.
for (const [words, example, count] of [
  ["move, move, turn_right, move", program(move, move, right, move), 4],
  ["repeat 3 { move, turn_left }", program(repeat(3, move, left)), 3],
  ["repeat 2 { repeat 3 { move } }", program(repeat(2, repeat(3, move))), 3],
  [
    "repeat 8 { repeat 5 { turn_left ×5 } }",
    program(repeat(8, repeat(5, left, left, left, left, left))),
    7,
  ],
  ["an empty program", program(), 0],
  ["repeat 4 { }", program(repeat(4)), 1],
] as const) {
  test(`program: ${words} counts ${count}`, () => {
    assert.equal(countBlocks(example), count);
  });
}

test("program: a repeat counts once besides its body, whatever its count", () => {
  for (const count of [2, 9]) {
    assert.equal(countBlocks(program(repeat(count, move))), 2);
    assert.equal(countBlocks(program(move, repeat(count, move, repeat(count, left)), move)), 6);
  }
});

const nested = program(repeat(2, repeat(3, move, left, right), move), left);

test("program: a path finds the block at each place, also inside two repeats", () => {
  for (const [path, block] of [
    [[0], repeat(2, repeat(3, move, left, right), move)],
    [[1], left],
    [[0, 0], repeat(3, move, left, right)],
    [[0, 1], move],
    [[0, 0, 0], move],
    [[0, 0, 1], left],
    [[0, 0, 2], right],
  ] as const) {
    assert.deepEqual(blockAt(nested, path), block, path.join());
  }
  assert.equal(blockAt(nested, [0]), nested.blocks[0]);
});

test("program: a path that the program does not have finds nothing", () => {
  for (const path of [
    [],
    [2],
    [0, 2],
    [0, 0, 3],
    [1, 0],
    [0, 1, 0],
    [0, 0, 0, 0],
    [2, 0],
    [-1],
    [0, -1],
    [0.5],
    [0, 0, 1.5],
    [Number.NaN],
    [0, Number.NaN],
  ]) {
    assert.equal(blockAt(nested, path), undefined, path.join());
  }
  assert.equal(blockAt(program(), [0]), undefined);
  assert.equal(blockAt(program(repeat(4)), [0, 0]), undefined);
});

test("program: equal programs that are different objects are the same", () => {
  for (const make of [
    () => program(),
    () => program({ type: "move" }, { type: "turn_left" }, { type: "turn_right" }),
    () => program(repeat(4)),
    () => program(repeat(2, repeat(9, { type: "move" }), { type: "turn_left" })),
  ]) {
    const one = make();
    const other = make();
    assert.notEqual(one, other);
    assert.equal(samePrograms(one, other), true, JSON.stringify(one));
  }
});

test("program: another block, count, order, depth or length is not the same", () => {
  for (const [one, other] of [
    [program(move), program(left)],
    [program(left), program(right)],
    [program(move), program()],
    [program(move), program(move, move)],
    [program(move, left), program(left, move)],
    [program(move), program(repeat(2, move))],
    [program(repeat(2)), program(move)],
    [program(repeat(2, move)), program(repeat(3, move))],
    [program(repeat(2)), program(repeat(2, move))],
    [program(repeat(2, move, left)), program(repeat(2, left, move))],
    [program(repeat(2, move)), program(repeat(2, repeat(2, move)))],
    [program(repeat(2, repeat(2, move))), program(repeat(2, repeat(3, move)))],
    [program(repeat(2, move), left), program(repeat(2, move, left))],
  ] as const) {
    const words = `${JSON.stringify(one)} and ${JSON.stringify(other)}`;
    assert.equal(samePrograms(one, other), false, words);
    assert.equal(samePrograms(other, one), false, words);
  }
});

test("program: the wire form is written as the server writes a program", () => {
  const written = program(move, repeat(2, left, repeat(9)), right);
  assert.equal(
    JSON.stringify(wireForm(written)),
    '{"blocks":[{"type":"move"},{"type":"repeat","count":2,"body":' +
      '[{"type":"turn_left"},{"type":"repeat","count":9,"body":[]}]},{"type":"turn_right"}]}',
  );
  assert.equal(JSON.stringify(wireForm(program())), '{"blocks":[]}');
});

test("program: the wire form holds the named members only", () => {
  const primitive = { type: "move", note: "one", count: 3, body: [move] } as const;
  const inner = { type: "turn_left", id: 7 } as const;
  const loop = { type: "repeat", count: 2, body: [inner, primitive], note: "two" } as const;
  const extended = { blocks: [primitive, loop], note: "three" };

  const sent = wireForm(extended);

  assert.deepEqual(sent, program(move, repeat(2, left, move)));
  assert.notEqual(sent.blocks, extended.blocks);
});

test("program: a program within the limits fits, also an empty one and an empty repeat", () => {
  for (const fitting of [
    program(),
    program(repeat(2)),
    program(repeat(2, repeat(9))),
    program(move, left, right, repeat(9, move, repeat(2, left)), repeat(2, repeat(2, right))),
    program(...moves(20)),
  ]) {
    assert.equal(misfitOf(fitting, everything), undefined, JSON.stringify(fitting));
  }
  assert.equal(
    misfitOf(program(move, left, right), {
      ...allowing("move", "turn_left", "turn_right"),
      nestingAllowed: false,
    }),
    undefined,
  );
});

test("program: a block that the level does not list does not fit, at the top and inside", () => {
  for (const type of blockTypes) {
    const block: Block = type === "repeat" ? repeat(2) : { type };
    const without = limits({ allowedBlocks: blockTypes.filter((one) => one !== type) });
    assert.equal(misfitOf(program(block), everything), undefined, type);
    assert.equal(misfitOf(program(block), without), "block-not-allowed", type);
    if (type !== "repeat") {
      assert.equal(misfitOf(program(repeat(2, block)), without), "block-not-allowed", type);
      assert.equal(
        misfitOf(program(repeat(2, repeat(2, block))), without),
        "block-not-allowed",
        type,
      );
    }
  }
});

test("program: a repeat in a repeat does not fit where nesting is off", () => {
  const off = limits({ nestingAllowed: false });
  for (const inside of [
    program(repeat(2, repeat(2, move))),
    program(repeat(2, repeat(2))),
    program(move, repeat(2, move, repeat(3, left))),
  ]) {
    assert.equal(misfitOf(inside, off), "nested-repeat", JSON.stringify(inside));
    assert.equal(misfitOf(inside, everything), undefined, JSON.stringify(inside));
  }
  assert.equal(misfitOf(program(repeat(2, move), repeat(2, left)), off), undefined);
});

test("program: a third repeat inside two does not fit, also where nesting is on", () => {
  assert.equal(misfitOf(program(repeat(2, repeat(2, move))), everything), undefined);
  for (const deep of [
    program(repeat(2, repeat(2, repeat(2, move)))),
    program(repeat(2, repeat(2, repeat(2)))),
    program(move, repeat(2, move, repeat(2, left, repeat(2)))),
    program(repeat(2, repeat(2, repeat(2, repeat(2))))),
  ]) {
    assert.equal(misfitOf(deep, everything), "too-deep", JSON.stringify(deep));
  }
});

test("program: a count outside 2 to 9 does not fit, and 2 and 9 do", () => {
  for (const count of [2, 9]) {
    assert.equal(misfitOf(program(repeat(count, move)), everything), undefined, `${count}`);
  }
  for (const count of [-2, 0, 1, 2.5, 10, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(misfitOf(program(repeat(count, move)), everything), "bad-count", `${count}`);
    assert.equal(
      misfitOf(program(repeat(2, repeat(count))), everything),
      "bad-count",
      `inside, ${count}`,
    );
  }
});

test("program: more blocks than the level allows do not fit", () => {
  const three = limits({ maxBlocks: 3 });
  for (const fitting of [
    program(...moves(3)),
    program(repeat(9, move, move)),
    program(repeat(2, move), move),
  ]) {
    assert.equal(misfitOf(fitting, three), undefined, JSON.stringify(fitting));
  }
  for (const long of [
    program(...moves(4)),
    program(repeat(9, move, move, move)),
    program(repeat(2, repeat(2, move)), move),
    program(repeat(2), repeat(2), repeat(2), repeat(2)),
  ]) {
    assert.equal(misfitOf(long, three), "too-long", JSON.stringify(long));
  }
  for (const most of [12, 20]) {
    assert.equal(misfitOf(program(...moves(most)), limits({ maxBlocks: most })), undefined);
    assert.equal(misfitOf(program(...moves(most + 1)), limits({ maxBlocks: most })), "too-long");
  }
});

test("program: of several reasons it gives the first in the order of the blocks, length last", () => {
  const noLeft = allowing("move", "turn_right", "repeat");
  const noNesting = limits({ nestingAllowed: false });
  const one = limits({ maxBlocks: 1 });
  const cases: readonly (readonly [Program, LevelLimits, Misfit])[] = [
    [program(left, repeat(10)), noLeft, "block-not-allowed"],
    [program(repeat(10, left)), noLeft, "bad-count"],
    [program(repeat(2, repeat(1))), noNesting, "nested-repeat"],
    [program(repeat(2, repeat(2, repeat(1)))), everything, "bad-count"],
    [program(repeat(2, repeat(2, repeat(2))), ...moves(20)), everything, "too-deep"],
    [program(move, repeat(10)), one, "bad-count"],
    [program(move, repeat(2)), one, "too-long"],
  ];
  for (const [bad, level, reason] of cases) {
    assert.equal(misfitOf(bad, level), reason, JSON.stringify(bad));
  }
});
