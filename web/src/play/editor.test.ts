import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type EditorAction,
  type EditorAnswer,
  type EditorState,
  edit,
  openEditor,
  type Path,
  type Refusal,
  rests,
} from "./editor.ts";
import {
  type Block,
  type BlockType,
  blockAt,
  blockTypes,
  countBlocks,
  type LevelLimits,
  misfitOf,
  type Program,
  samePrograms,
} from "./program.ts";

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const right: Block = { type: "turn_right" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
const program = (...blocks: Block[]): Program => ({ blocks });
const moves = (count: number): Block[] => Array.from({ length: count }, () => move);

const everything: LevelLimits = { allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 };
const limits = (changes: Partial<LevelLimits>): LevelLimits => ({ ...everything, ...changes });
const noNesting = limits({ nestingAllowed: false });

const add = (block: BlockType): EditorAction => ({ kind: "add", block });
const select = (...path: number[]): EditorAction => ({ kind: "select", path });
const back: EditorAction = { kind: "place-back" };
const on: EditorAction = { kind: "place-on" };
const earlier: EditorAction = { kind: "earlier" };
const later: EditorAction = { kind: "later" };
const into: EditorAction = { kind: "into" };
const out: EditorAction = { kind: "out" };
const fewer: EditorAction = { kind: "fewer" };
const more: EditorAction = { kind: "more" };
const remove: EditorAction = { kind: "remove" };
const blockControls = [earlier, later, into, out, fewer, more, remove];
const controls = [back, on, ...blockControls];

// A state written short: m, l and r are the three plain blocks, "3[ … ]" is a repeat with
// the count 3, "|" is the insertion place and "*" stands before the chosen block.
const plain = new Map<string, Block>([
  ["m", move],
  ["l", left],
  ["r", right],
]);
const letters = { move: "m", turn_left: "l", turn_right: "r" } as const;

function stateOf(text: string): EditorState {
  const words = text.split(" ").filter(Boolean);
  let place: Path | undefined;
  let selected: Path | undefined;
  let at = 0;
  const read = (list: Path): Block[] => {
    const blocks: Block[] = [];
    while (at < words.length) {
      const word = words[at] ?? "";
      at += 1;
      if (word === "]") {
        break;
      }
      if (word === "|") {
        place = [...list, blocks.length];
        continue;
      }
      const path = [...list, blocks.length];
      const name = word.replace("*", "");
      if (name !== word) {
        selected = path;
      }
      blocks.push(
        name.endsWith("[")
          ? repeat(Number(name.slice(0, -1)), ...read(path))
          : (plain.get(name) ?? assert.fail(`no block is written "${word}"`)),
      );
    }
    return blocks;
  };
  const blocks = read([]);
  return { program: { blocks }, place: place ?? assert.fail(`no place in "${text}"`), selected };
}

const same = (one: Path | undefined, other: Path): boolean => one?.join() === other.join();

function textOf({ program: written, place, selected }: EditorState): string {
  const write = (blocks: readonly Block[], list: Path): string[] => {
    const words: string[] = [];
    for (let index = 0; index <= blocks.length; index += 1) {
      const path = [...list, index];
      if (same(place, path)) {
        words.push("|");
      }
      const block = blocks[index];
      if (block === undefined) {
        continue;
      }
      const mark = same(selected, path) ? "*" : "";
      if (block.type === "repeat") {
        words.push(`${mark}${block.count}[`, ...write(block.body, path), "]");
      } else {
        words.push(`${mark}${letters[block.type]}`);
      }
    }
    return words;
  };
  return write(written.blocks, []).join(" ");
}

// Nothing that is given to the editor can be changed by it.
function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const one of Object.values(value)) {
      frozen(one);
    }
    Object.freeze(value);
  }
  return value;
}

// One tap on a written state: the state that it gives, written the same way, or the reason
// of a refusal, or "nothing". A refused tap and one with nothing to do give the very state
// that came in.
function tap(before: string, action: EditorAction, level: LevelLimits = everything): string {
  const state = frozen(stateOf(before));
  assert.equal(textOf(state), before, "the state is written in the one way");
  const answer = edit(state, action, level);
  if (answer.kind === "changed") {
    assert.notEqual(textOf(answer.state), before, "a change changes something");
    return textOf(answer.state);
  }
  assert.equal(answer.state, state, `${answer.kind}: the state that came in`);
  return answer.kind === "refused" ? answer.reason : "nothing";
}

type Case = readonly [before: string, action: EditorAction, after: string];

function check(cases: readonly Case[], level: LevelLimits = everything): void {
  for (const [before, action, after] of cases) {
    assert.equal(tap(before, action, level), after, `${JSON.stringify(action)} on "${before}"`);
  }
}

// Every list of blocks of a block program, with the path that names it.
function listsIn(
  blocks: readonly Block[],
  path: Path = [],
): { path: Path; blocks: readonly Block[] }[] {
  return [
    { path, blocks },
    ...blocks.flatMap((block, index) =>
      block.type === "repeat" ? listsIn(block.body, [...path, index]) : [],
    ),
  ];
}

const placesOf = ({ blocks }: Program): Path[] =>
  listsIn(blocks).flatMap((list) =>
    Array.from({ length: list.blocks.length + 1 }, (_, index) => [...list.path, index]),
  );

const blockPathsOf = ({ blocks }: Program): Path[] =>
  listsIn(blocks).flatMap((list) => list.blocks.map((_, index) => [...list.path, index]));

// Every program of up to this many blocks that the level allows, with these plain blocks and
// these counts. Written here by itself, so that nothing of the editor decides what counts.
function programsUpTo(
  size: number,
  plainBlocks: readonly Block[],
  counts: readonly number[],
  nesting: boolean,
): Program[] {
  // depth: the number of repeats around.
  const listsOfSize = (count: number, depth: number): Block[][] =>
    count === 0
      ? [[]]
      : Array.from({ length: count }, (_, rest) => count - rest).flatMap((first) =>
          blocksOfSize(first, depth).flatMap((block) =>
            listsOfSize(count - first, depth).map((list) => [block, ...list]),
          ),
        );
  const blocksOfSize = (count: number, depth: number): Block[] => {
    const repeats =
      depth === 0 || (nesting && depth < 2)
        ? listsOfSize(count - 1, depth + 1).flatMap((body) =>
            counts.map((times) => repeat(times, ...body)),
          )
        : [];
    return count === 1 ? [...plainBlocks, ...repeats] : repeats;
  };
  return Array.from({ length: size + 1 }, (_, count) => listsOfSize(count, 0)).flatMap((lists) =>
    lists.map((blocks) => ({ blocks })),
  );
}

test("editor test: a written state is this state", () => {
  assert.deepEqual(stateOf("m 2[ *l | ] r"), {
    program: program(move, repeat(2, left), right),
    place: [1, 1],
    selected: [1, 0],
  });
  assert.deepEqual(stateOf("| 9[ ]"), {
    program: program(repeat(9)),
    place: [0],
    selected: undefined,
  });
  for (const text of ["|", "m 2[ 3[ r | ] l ] 4[ ] m", "*2[ ] | 3[ 4[ m ] ]"]) {
    assert.equal(textOf(stateOf(text)), text);
  }
});

test("editor: a state begins with the place at the end and no chosen block", () => {
  for (const kept of [program(), program(move, left), program(move, repeat(2, left))]) {
    const state = openEditor(frozen(kept));
    assert.equal(state.program, kept);
    assert.equal(state.selected, undefined);
    assert.deepEqual(state.place, [kept.blocks.length]);
  }
  assert.equal(textOf(openEditor(program(move, repeat(2, left)))), "m 2[ l ] |");
});

test("editor: a tap puts each block at the start, in the middle and at the end", () => {
  for (const [block, letter] of [
    ["move", "m"],
    ["turn_left", "l"],
    ["turn_right", "r"],
  ] as const) {
    check([
      ["|", add(block), `${letter} |`],
      ["| m l", add(block), `${letter} | m l`],
      ["m | l", add(block), `m ${letter} | l`],
      ["m l |", add(block), `m l ${letter} |`],
    ]);
  }
});

test("editor: a tap puts a block into an empty and a filled repeat, at depth 1 and 2", () => {
  check([
    ["2[ | ]", add("move"), "2[ m | ]"],
    ["m 2[ | ] r", add("turn_left"), "m 2[ l | ] r"],
    ["2[ | l r ]", add("move"), "2[ m | l r ]"],
    ["2[ l | r ]", add("move"), "2[ l m | r ]"],
    ["2[ l r | ] m", add("move"), "2[ l r m | ] m"],
    ["2[ 3[ | ] ]", add("move"), "2[ 3[ m | ] ]"],
    ["2[ l 3[ | r ] ]", add("move"), "2[ l 3[ m | r ] ]"],
    ["2[ 3[ r | ] l ]", add("move"), "2[ 3[ r m | ] l ]"],
    ["2[ 3[ r ] | ]", add("move"), "2[ 3[ r ] m | ]"],
  ]);
});

test("editor: a new repeat starts with the count 2, and the place goes inside it", () => {
  check([
    ["|", add("repeat"), "2[ | ]"],
    ["m | l", add("repeat"), "m 2[ | ] l"],
    ["3[ | m ]", add("repeat"), "3[ 2[ | ] m ]"],
  ]);
  const answer = edit(openEditor(program()), add("repeat"), everything);
  assert.equal(answer.kind, "changed");
  assert.deepEqual(answer.state.program, program(repeat(2)));
});

test("editor: a tap on a block chooses it and puts the place behind it, at every depth", () => {
  check([
    ["m l r |", select(0), "*m | l r"],
    ["| m l r", select(2), "m l *r |"],
    ["m 2[ l r ] |", select(1), "m *2[ l r ] |"],
    ["| m 2[ l r ]", select(1, 1), "m 2[ l *r | ]"],
    ["| m 2[ l 3[ r ] ]", select(1, 1, 0), "m 2[ l 3[ *r | ] ]"],
    ["| m 2[ l 3[ r ] ]", select(1, 1), "m 2[ l *3[ r ] | ]"],
    ["*m | l", select(1), "m *l |"],
    ["m *2[ l ] |", select(1, 0), "m 2[ *l | ]"],
    ["2[ 3[ *l | ] m ]", select(0, 1), "2[ 3[ l ] *m | ]"],
  ]);
});

test("editor: a tap on the chosen block, or where no block is, has nothing to do", () => {
  check([
    ["*m | l", select(0), "nothing"],
    ["m 2[ *l | ]", select(1, 0), "nothing"],
    ["m | l", select(2), "nothing"],
    ["m | l", select(), "nothing"],
    ["m | l", select(0, 0), "nothing"],
    ["| 2[ ]", select(0, 0), "nothing"],
    ["|", select(0), "nothing"],
    ["| m", select(-1), "nothing"],
  ]);
});

test("editor: adding a block lets the chosen one go", () => {
  check([
    ["*m | l", add("turn_right"), "m r | l"],
    ["m *2[ l ] |", add("move"), "m 2[ l ] m |"],
    ["2[ *l | ]", add("repeat"), "2[ l 2[ | ] ]"],
  ]);
});

// Every place of one nested program, in the order in which the program is read.
const walk = [
  "| m 2[ l 3[ r ] ] 4[ ] m",
  "m | 2[ l 3[ r ] ] 4[ ] m",
  "m 2[ | l 3[ r ] ] 4[ ] m",
  "m 2[ l | 3[ r ] ] 4[ ] m",
  "m 2[ l 3[ | r ] ] 4[ ] m",
  "m 2[ l 3[ r | ] ] 4[ ] m",
  "m 2[ l 3[ r ] | ] 4[ ] m",
  "m 2[ l 3[ r ] ] | 4[ ] m",
  "m 2[ l 3[ r ] ] 4[ | ] m",
  "m 2[ l 3[ r ] ] 4[ ] | m",
  "m 2[ l 3[ r ] ] 4[ ] m |",
];

test("editor: the place controls reach every place of a nested program, in both directions", () => {
  for (const [index, before] of walk.entries()) {
    assert.equal(tap(before, on), walk[index + 1] ?? "nothing", `on from "${before}"`);
    assert.equal(tap(before, back), walk[index - 1] ?? "nothing", `back from "${before}"`);
  }
  // The list above is all the places that this program has.
  assert.equal(walk.length, placesOf(stateOf(walk[0] ?? "").program).length);
});

test("editor: the place controls reach every place of every small program", () => {
  const programs = programsUpTo(4, [move, left], [2], true);
  for (const written of programs) {
    const expected = new Set(placesOf(written).map((place) => place.join()));
    // From the end back to the start, and from the start on to the end.
    let state = openEditor(written);
    for (const action of [back, on]) {
      const seen = [state.place.join()];
      let answer = edit(state, action, everything);
      while (answer.kind === "changed" && seen.length <= expected.size) {
        state = answer.state;
        seen.push(state.place.join());
        answer = edit(state, action, everything);
      }
      assert.equal(answer.kind, "nothing");
      assert.deepEqual(new Set(seen), expected, JSON.stringify(written));
      assert.equal(seen.length, expected.size, "each place once");
    }
    assert.deepEqual(state.place, [written.blocks.length]);
  }
});

test("editor: a move of the place lets the chosen block go", () => {
  check([
    ["m *l | r", back, "m | l r"],
    ["m *l | r", on, "m l r |"],
    ["*m |", back, "| m"],
    ["2[ *m | ]", on, "2[ m ] |"],
    // At the end there is nothing to do, so the block stays chosen.
    ["*m |", on, "nothing"],
  ]);
});

test("editor: at the first and at the last place the place controls have nothing to do", () => {
  check([
    ["|", back, "nothing"],
    ["|", on, "nothing"],
    ["| m", back, "nothing"],
    ["m |", on, "nothing"],
    ["| 2[ m ]", back, "nothing"],
    ["2[ m ] |", on, "nothing"],
  ]);
});

test("editor: earlier and later move the chosen block among its neighbours, at every depth", () => {
  check([
    ["*m | l r", later, "l *m | r"],
    ["l *m | r", later, "l r *m |"],
    ["l r *m |", earlier, "l *m | r"],
    ["l *m | r", earlier, "*m | l r"],
    ["2[ *l | r ]", later, "2[ r *l | ]"],
    ["2[ r *l | ] m", earlier, "2[ *l | r ] m"],
    ["m 2[ 3[ m *l | ] ] r", earlier, "m 2[ 3[ *l | m ] ] r"],
    ["2[ 3[ *m | l ] ] r", later, "2[ 3[ l *m | ] ] r"],
    // A repeat goes with its content, and a block passes a repeat as one block.
    ["m *2[ l r ] | r", earlier, "*2[ l r ] | m r"],
    ["m *2[ l r ] | r", later, "m r *2[ l r ] |"],
    ["2[ m ] *l |", earlier, "*l | 2[ m ]"],
    ["*l | 2[ m ]", later, "2[ m ] *l |"],
  ]);
});

test("editor: earlier at the first of a list and later at its last have nothing to do", () => {
  check([
    ["|", earlier, "nothing"],
    ["*m | l", earlier, "nothing"],
    ["l *m |", later, "nothing"],
    ["m 2[ *l | ] r", earlier, "nothing"],
    ["m 2[ *l | ] r", later, "nothing"],
    ["2[ 3[ *l | m ] r ]", earlier, "nothing"],
    ["2[ m 3[ l ] *r | ]", later, "nothing"],
  ]);
});

test("editor: into puts a block at the end of the repeat before it", () => {
  check([
    ["2[ l ] *m |", into, "2[ l *m | ]"],
    ["2[ ] *m | r", into, "2[ *m | ] r"],
    ["2[ 3[ l ] *m | ]", into, "2[ 3[ l *m | ] ]"],
    ["r 2[ l r ] *m | r", into, "r 2[ l r *m | ] r"],
  ]);
});

test("editor: without a repeat before it, into puts a block at the start of the one behind", () => {
  check([
    ["*m | 2[ l ]", into, "2[ *m | l ]"],
    ["r *m | 2[ ]", into, "r 2[ *m | ]"],
    ["2[ *m | 3[ l ] ]", into, "2[ 3[ *m | l ] ]"],
  ]);
});

test("editor: with a repeat on both sides, into takes the one before", () => {
  check([["3[ l ] *m | 4[ r ]", into, "3[ l *m | ] 4[ r ]"]]);
});

test("editor: into without a repeat beside the block has nothing to do", () => {
  check([
    ["*m |", into, "nothing"],
    ["l *m | r", into, "nothing"],
    ["2[ l *m | ]", into, "nothing"],
    ["2[ ] l *m | r", into, "nothing"],
    ["*2[ m ] | l", into, "nothing"],
    ["|", into, "nothing"],
  ]);
});

test("editor: out puts a block behind the repeat that holds it, at depth 1 and 2", () => {
  check([
    ["2[ l *m | r ]", out, "2[ l r ] *m |"],
    ["2[ *m | ] r", out, "2[ ] *m | r"],
    ["2[ 3[ *m | l ] r ]", out, "2[ 3[ l ] *m | r ]"],
    ["m 2[ l *3[ r ] | ]", out, "m 2[ l ] *3[ r ] |"],
    ["l 2[ m 3[ r *m | ] ] l", out, "l 2[ m 3[ r ] *m | ] l"],
  ]);
});

test("editor: out at the top has nothing to do", () => {
  check([
    ["*m |", out, "nothing"],
    ["m *2[ l ] |", out, "nothing"],
    ["|", out, "nothing"],
  ]);
});

test("editor: fewer and more change the count of the chosen repeat by one", () => {
  check([
    ["*3[ m ] | l", more, "*4[ m ] | l"],
    ["*3[ m ] | l", fewer, "*2[ m ] | l"],
    ["2[ *5[ ] | ]", fewer, "2[ *4[ ] | ]"],
    ["m *2[ 3[ l ] ] | m", more, "m *3[ 3[ l ] ] | m"],
  ]);
});

test("editor: the count goes from 2 to 9 and back, one step for each tap", () => {
  let state = stateOf("*2[ m ] |");
  for (const action of [more, fewer]) {
    const seen: string[] = [];
    let answer: EditorAnswer = edit(state, action, everything);
    // Seven steps lead from one end to the other.
    while (answer.kind === "changed" && seen.length < 9) {
      state = answer.state;
      seen.push(textOf(state));
      answer = edit(state, action, everything);
    }
    assert.equal(answer.kind, "nothing");
    const counts: number[] = action === more ? [3, 4, 5, 6, 7, 8, 9] : [8, 7, 6, 5, 4, 3, 2];
    assert.deepEqual(
      seen,
      counts.map((count) => `*${count}[ m ] |`),
    );
  }
});

test("editor: fewer at 2 and more at 9 have nothing to do, they are no refusals", () => {
  check([
    ["*2[ m ] |", fewer, "nothing"],
    ["*9[ m ] |", more, "nothing"],
    ["2[ *2[ ] | ]", fewer, "nothing"],
    ["2[ *9[ ] | ]", more, "nothing"],
  ]);
});

test("editor: fewer and more have nothing to do on a block that is no repeat", () => {
  for (const block of ["m", "l", "r"]) {
    check([
      [`*${block} |`, fewer, "nothing"],
      [`*${block} |`, more, "nothing"],
      [`2[ *${block} | ]`, more, "nothing"],
    ]);
  }
});

test("editor: removing a block leaves the place where it stood", () => {
  check([
    ["m *l | r", remove, "m | r"],
    ["*m | l", remove, "| l"],
    ["m *l |", remove, "m |"],
    ["*m |", remove, "|"],
    ["2[ *l | r ]", remove, "2[ | r ]"],
    ["2[ 3[ m *l | ] ]", remove, "2[ 3[ m | ] ]"],
    ["m *2[ ] | r", remove, "m | r"],
  ]);
});

test("editor: removing a repeat leaves its content in its place, in order, at every depth", () => {
  check([
    ["m *2[ l r ] | m", remove, "m l r | m"],
    ["*2[ l 3[ r m ] ] | m", remove, "l 3[ r m ] | m"],
    ["2[ l *3[ r m ] | l ]", remove, "2[ l r m | l ]"],
    ["l *9[ 2[ r ] 3[ m ] ] |", remove, "l 2[ r ] 3[ m ] |"],
  ]);
});

test("editor: removing any block takes one away and keeps the order of the others", () => {
  const nested = program(move, repeat(3, left, repeat(4, right, move), left), repeat(2), right);
  // Each block in the order of reading, a repeat before its content.
  const read = (blocks: readonly Block[], list: Path = []): { path: Path; name: string }[] =>
    blocks.flatMap((block, index) => {
      const path = [...list, index];
      return block.type === "repeat"
        ? [{ path, name: `${block.type} ${block.count}` }, ...read(block.body, path)]
        : [{ path, name: block.type }];
    });
  const before = read(nested.blocks);
  assert.equal(before.length, countBlocks(nested));
  for (const [gone, { path }] of before.entries()) {
    const chosen = edit(openEditor(nested), select(...path), everything);
    const removed = edit(chosen.state, remove, everything);
    assert.equal(removed.kind, "changed", path.join());
    assert.equal(removed.state.selected, undefined);
    assert.equal(countBlocks(removed.state.program), countBlocks(nested) - 1, path.join());
    assert.deepEqual(
      read(removed.state.program.blocks).map(({ name }) => name),
      before.filter((_, at) => at !== gone).map(({ name }) => name),
      path.join(),
    );
    assert.equal(misfitOf(removed.state.program, everything), undefined, path.join());
  }
});

test("editor: without a chosen block, no control of a block has anything to do", () => {
  for (const state of ["|", "m l | r", "m 2[ | l ] 3[ m ]", "2[ 2[ m ] ] |"]) {
    for (const action of blockControls) {
      assert.equal(tap(state, action), "nothing", `${action.kind} on "${state}"`);
    }
  }
});

test("editor: at the longest program a further block is refused as too long", () => {
  const three = limits({ maxBlocks: 3 });
  for (const block of blockTypes) {
    check(
      [
        ["| m l r", add(block), "too-long"],
        ["m l r |", add(block), "too-long"],
        ["2[ m | l ]", add(block), "too-long"],
        ["*m | l r", add(block), "too-long"],
      ],
      three,
    );
  }
});

test("editor: at the longest program, blocks are still moved, counted and removed", () => {
  const five = limits({ maxBlocks: 5 });
  check(
    [
      ["2[ l ] *m | r l", into, "2[ l *m | ] r l"],
      ["*m | 2[ l ] r l", into, "2[ *m | l ] r l"],
      ["2[ l *m | ] r l", out, "2[ l ] *m | r l"],
      ["2[ l ] *m | r l", later, "2[ l ] r *m | l"],
      ["2[ l ] *m | r l", earlier, "*m | 2[ l ] r l"],
      ["*2[ l ] | m r l", more, "*3[ l ] | m r l"],
      ["*3[ l ] | m r l", fewer, "*2[ l ] | m r l"],
      ["*2[ l ] | m r l", remove, "l | m r l"],
      ["2[ *l | ] m r l", remove, "2[ | ] m r l"],
      ["2[ l ] m r l |", back, "2[ l ] m r | l"],
      ["2[ l ] m r l |", select(1), "2[ l ] *m | r l"],
    ],
    five,
  );
});

test("editor: with eleven blocks of twelve a repeat is still added, and then nothing more", () => {
  const twelve = limits({ maxBlocks: 12 });
  const eleven = openEditor(program(...moves(11)));
  const added = edit(eleven, add("repeat"), twelve);
  assert.equal(added.kind, "changed");
  assert.equal(countBlocks(added.state.program), 12);
  for (const block of blockTypes) {
    const further = edit(added.state, add(block), twelve);
    assert.equal(further.kind, "refused");
    assert.equal(further.reason, "too-long", block);
    assert.equal(further.state, added.state);
  }
});

test("editor: where nesting is off, a repeat is not added inside a repeat", () => {
  check(
    [
      ["2[ | ]", add("repeat"), "nested-repeat"],
      ["2[ m | ] l", add("repeat"), "nested-repeat"],
      ["m 2[ | m ]", add("repeat"), "nested-repeat"],
      ["2[ m ] |", add("repeat"), "2[ m ] 2[ | ]"],
      ["2[ m | ]", add("move"), "2[ m m | ]"],
    ],
    noNesting,
  );
});

test("editor: where nesting is off, no repeat is moved into a repeat, also one with content", () => {
  check(
    [
      ["2[ l ] *3[ m ] |", into, "nested-repeat"],
      ["*3[ m ] | 2[ l ]", into, "nested-repeat"],
      ["2[ ] *3[ ] |", into, "nested-repeat"],
      ["*3[ m l r ] | 2[ ]", into, "nested-repeat"],
      ["2[ l ] *m |", into, "2[ l *m | ]"],
    ],
    noNesting,
  );
});

test("editor: where nesting is on, two levels are built by adding and by moving", () => {
  check([
    ["2[ | ]", add("repeat"), "2[ 2[ | ] ]"],
    ["2[ l ] *3[ m ] |", into, "2[ l *3[ m ] | ]"],
    ["*3[ m ] | 2[ l ]", into, "2[ *3[ m ] | l ]"],
  ]);
});

test("editor: where nesting is on, a third repeat inside two is not added", () => {
  check([
    ["2[ 3[ | ] ]", add("repeat"), "too-deep"],
    ["2[ 3[ m | ] l ]", add("repeat"), "too-deep"],
    ["l 2[ m 3[ | m ] ]", add("repeat"), "too-deep"],
    ["2[ 3[ m ] | ]", add("repeat"), "2[ 3[ m ] 2[ | ] ]"],
  ]);
});

test("editor: where nesting is on, no move makes a third level", () => {
  check([
    ["2[ l ] *3[ 4[ m ] ] |", into, "too-deep"],
    ["*3[ 4[ ] ] | 2[ ]", into, "too-deep"],
    ["2[ 3[ l ] *4[ m ] | ]", into, "too-deep"],
    ["2[ *4[ m ] | 3[ l ] ]", into, "too-deep"],
  ]);
});

test("editor: an addition that breaks nesting and length is answered with the nesting", () => {
  check(
    [["2[ m | ]", add("repeat"), "nested-repeat"]],
    limits({ maxBlocks: 2, nestingAllowed: false }),
  );
  check([["2[ 3[ | ] ]", add("repeat"), "too-deep"]], limits({ maxBlocks: 2 }));
});

test("editor: a block that the level does not allow is refused with a reason of its own", () => {
  const small = limits({ allowedBlocks: ["move", "turn_left"], maxBlocks: 2 });
  check(
    [
      ["|", add("turn_right"), "block-not-allowed"],
      ["|", add("repeat"), "block-not-allowed"],
      ["m l |", add("turn_right"), "block-not-allowed"],
      ["m l |", add("move"), "too-long"],
      ["m |", add("turn_left"), "m l |"],
    ],
    small,
  );
});

test("editor: a control that a rule of the level stands against does not rest", () => {
  const refused: readonly [string, EditorAction, LevelLimits, Refusal][] = [
    ["2[ l ] *3[ m ] |", into, noNesting, "nested-repeat"],
    ["2[ l ] *3[ 4[ m ] ] |", into, everything, "too-deep"],
    ["m |", add("move"), limits({ maxBlocks: 1 }), "too-long"],
    ["|", add("repeat"), limits({ allowedBlocks: ["move"] }), "block-not-allowed"],
  ];
  for (const [before, action, level, reason] of refused) {
    const state = frozen(stateOf(before));
    const answer: EditorAnswer = edit(state, action, level);
    assert.equal(answer.kind, "refused", before);
    assert.equal(answer.reason, reason, before);
    assert.equal(rests(state, action, level), false, before);
  }
});

test("editor: a refused tap changes nothing: the very state that came in is given back", () => {
  const refused: readonly [string, EditorAction, LevelLimits][] = [
    ["m 2[ l | r ] m", add("move"), limits({ maxBlocks: 5 })],
    ["2[ m | ] m", add("repeat"), noNesting],
    ["2[ 3[ m | ] ] m", add("repeat"), everything],
    ["2[ l ] *3[ m ] | r", into, noNesting],
    ["m | l", add("turn_right"), limits({ allowedBlocks: ["move", "turn_left"] })],
  ];
  for (const [before, action, level] of refused) {
    const state = frozen(stateOf(before));
    const { program: written, place, selected } = state;
    const answer = edit(state, action, level);
    assert.equal(answer.kind, "refused", before);
    assert.equal(answer.state, state, before);
    assert.equal(answer.state.program, written, before);
    assert.equal(answer.state.place, place, before);
    assert.equal(answer.state.selected, selected, before);
    assert.equal(textOf(answer.state), before);
  }
});

test("editor: each control rests exactly when there is nothing to do, in many states", () => {
  // Each program with every place, and each of its blocks chosen with the place behind it.
  const states = programsUpTo(3, [move, left], [2, 5, 9], true).flatMap((written) => [
    ...placesOf(written).map((place) => ({ program: written, place, selected: undefined })),
    ...blockPathsOf(written).map((path) => ({
      program: written,
      place: [...path.slice(0, -1), (path.at(-1) ?? 0) + 1],
      selected: path,
    })),
  ]);
  // Whether there is nothing to do with a control, as the rules say it.
  const isNothing = (state: EditorState, { kind }: EditorAction): boolean => {
    if (kind === "add") {
      return false;
    }
    if (kind === "place-back") {
      return same(state.place, [0]);
    }
    if (kind === "place-on") {
      return same(state.place, [state.program.blocks.length]);
    }
    const path = state.selected;
    if (path === undefined) {
      return true;
    }
    const list = path.slice(0, -1);
    const index = path.at(-1) ?? 0;
    const block = blockAt(state.program, path);
    const around = [index - 1, index + 1].map((at) => blockAt(state.program, [...list, at]));
    switch (kind) {
      case "earlier":
        return around[0] === undefined;
      case "later":
        return around[1] === undefined;
      case "into":
        return around.every((one) => one?.type !== "repeat");
      case "out":
        return path.length === 1;
      case "fewer":
        return block?.type !== "repeat" || block.count === 2;
      case "more":
        return block?.type !== "repeat" || block.count === 9;
      default:
        return false;
    }
  };
  const all = [...controls, ...blockTypes.map(add)];
  const seen = new Set<string>();
  for (const level of [everything, noNesting, limits({ maxBlocks: 3 })]) {
    for (const state of states) {
      if (misfitOf(state.program, level) !== undefined) {
        continue;
      }
      frozen(state);
      for (const action of all) {
        const resting = rests(state, action, level);
        const words = `${action.kind} on "${textOf(state)}"`;
        assert.equal(resting, isNothing(state, action), words);
        assert.equal(resting, edit(state, action, level).kind === "nothing", words);
        seen.add(`${action.kind} ${resting}`);
      }
    }
  }
  // Each control was seen resting and not resting; adding never rests.
  for (const { kind } of controls) {
    assert.ok(seen.has(`${kind} true`) && seen.has(`${kind} false`), kind);
  }
  assert.ok(seen.has("add false") && !seen.has("add true"));
});

// Each tap that a screen can offer in a state: one block of the palette, one placed block,
// or one control. No tap names a place to move to.
function tapsOf(state: EditorState): EditorAction[] {
  return [
    ...blockTypes.map(add),
    ...blockPathsOf(state.program).map((path) => select(...path)),
    ...controls,
  ];
}

// Every state that taps lead to from the empty program, as long as the program keeps to the
// level and to these counts.
function statesReached(level: LevelLimits, counts: readonly number[]): EditorState[] {
  const start = openEditor(program());
  const reached = new Map([[textOf(start), start]]);
  const allowed = (blocks: readonly Block[]): boolean =>
    blocks.every(
      (block) => block.type !== "repeat" || (counts.includes(block.count) && allowed(block.body)),
    );
  // A map is walked in the order of adding, also over what is added on the way.
  for (const state of reached.values()) {
    for (const action of tapsOf(state)) {
      const answer = edit(state, action, level);
      if (answer.kind !== "changed") {
        continue;
      }
      const text = textOf(answer.state);
      // Checked here: a program past the rules of the level could be taken on without end.
      assert.equal(misfitOf(answer.state.program, level), undefined, text);
      if (allowed(answer.state.program.blocks) && !reached.has(text)) {
        reached.set(text, answer.state);
      }
    }
  }
  return [...reached.values()];
}

for (const [words, level, plainBlocks, size, programCount] of [
  ["nesting on", everything, [move, left, right], 4, 2829],
  ["nesting off", noNesting, [move, left, right], 4, 1585],
] as const) {
  test(`editor: with ${words}, taps build every small program and empty each again`, (t) => {
    const counts = [2, 3];
    const bounded = { ...level, maxBlocks: size };
    const states = statesReached(bounded, counts);

    // From the empty program every program up to this size is built, and no other one.
    const written = (one: Program) => JSON.stringify(one);
    const reached = new Set(states.map((state) => written(state.program)));
    const expected = programsUpTo(size, plainBlocks, counts, level.nestingAllowed).map(written);
    assert.equal(expected.length, programCount);
    assert.deepEqual(expected.filter((one) => !reached.has(one)).slice(0, 5), []);
    assert.equal(reached.size, expected.length);

    // From each state that was reached, two taps for each block empty the program. So from
    // every program every other one is reached.
    for (const state of states) {
      assert.ok(
        placesOf(state.program).some((place) => same(state.place, place)),
        textOf(state),
      );
      let now = state;
      for (let remaining = countBlocks(now.program); remaining > 0; remaining -= 1) {
        if (!same(now.selected, [0])) {
          const chosen = edit(now, select(0), bounded);
          assert.equal(chosen.kind, "changed", textOf(now));
          now = chosen.state;
        }
        const removed = edit(now, remove, bounded);
        assert.equal(removed.kind, "changed", textOf(now));
        now = removed.state;
        assert.equal(countBlocks(now.program), remaining - 1, textOf(now));
      }
      assert.ok(samePrograms(now.program, program()), textOf(state));
    }
    t.diagnostic(`programs: ${reached.size}, states: ${states.length}, counts: ${counts}`);
  });
}

// A small generator with a seed, so that a failure can be played again (mulberry32).
function randomFrom(seed: number): () => number {
  let next = seed;
  return () => {
    next = (next + 0x6d2b79f5) | 0;
    let mixed = Math.imul(next ^ (next >>> 15), 1 | next);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

test("editor: after each of many random taps from a fixed seed, the program and place hold", (t) => {
  const seed = 20260;
  const levels: readonly [string, LevelLimits, number][] = [
    ["nesting on", everything, 4000],
    ["nesting off", limits({ nestingAllowed: false, maxBlocks: 12 }), 4000],
    ["a small palette", limits({ allowedBlocks: ["move", "repeat"], maxBlocks: 12 }), 2000],
    ["a short program", limits({ maxBlocks: 4 }), 2000],
  ];
  const outcomes = new Set<string>();
  const changed = new Set<string>();
  const depths = new Set<number>();
  let taps = 0;
  for (const [name, level, steps] of levels) {
    const random = randomFrom(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const done: EditorAction[] = [];
    let state = frozen(openEditor(program()));
    try {
      for (let step = 0; step < steps; step += 1) {
        const paths = blockPathsOf(state.program);
        const chosen = (): EditorAction =>
          paths.length > 0 && random() < 0.95 ? select(...pick(paths)) : select(pick([0, 40]), 0);
        const action: EditorAction = pick<() => EditorAction>([
          // Adding and choosing more often, so that the programs grow and blocks move.
          ...blockTypes.map((block) => () => add(block)),
          () => add("repeat"),
          chosen,
          chosen,
          chosen,
          chosen,
          ...controls.map((control) => () => control),
          () => into,
          () => remove,
        ])();
        done.push(action);
        taps += 1;

        const before = state;
        const answer: EditorAnswer = edit(before, action, level);
        state = frozen(answer.state);

        assert.equal(misfitOf(state.program, level), undefined, "the program fits the level");
        assert.ok(
          placesOf(state.program).some((place) => same(state.place, place)),
          "the place exists",
        );
        if (state.selected !== undefined) {
          assert.ok(blockAt(state.program, state.selected) !== undefined, "the chosen block is");
          assert.deepEqual(state.place, [
            ...state.selected.slice(0, -1),
            (state.selected.at(-1) ?? 0) + 1,
          ]);
        }
        if (answer.kind === "changed") {
          assert.notEqual(textOf(state), textOf(before), "a change changes something");
          changed.add(action.kind);
          const grown = countBlocks(state.program) - countBlocks(before.program);
          assert.equal(grown, action.kind === "add" ? 1 : action.kind === "remove" ? -1 : 0);
        } else {
          assert.equal(state, before, "a refused tap or one with nothing to do changes nothing");
        }
        outcomes.add(answer.kind === "refused" ? answer.reason : answer.kind);
        depths.add(Math.max(...placesOf(state.program).map((place) => place.length)) - 1);
      }
    } catch (error) {
      const words = `seed ${seed}, level "${name}", taps ${JSON.stringify(done)}`;
      throw new Error(words, { cause: error });
    }
  }
  assert.deepEqual([...outcomes].sort(), [
    "block-not-allowed",
    "changed",
    "nested-repeat",
    "nothing",
    "too-deep",
    "too-long",
  ]);
  assert.equal(changed.size, 11, "each of the 11 taps changed something");
  assert.deepEqual([...depths].sort(), [0, 1, 2]);
  t.diagnostic(`seed ${seed}, random taps: ${taps}`);
});
