import assert from "node:assert/strict";
import { test } from "node:test";
import type { Direction, Level } from "../api/play-answers.ts";
import {
  blockSigns,
  editorRefusalSigns,
  editorSigns,
  levelRefusalSigns,
  signs,
} from "../art/index.ts";
import { languages } from "../keys.ts";
import { type EditorState, openEditor, type Refusal } from "../play/editor.ts";
import { type Block, type BlockType, blockTypes } from "../play/program.ts";
import { translations } from "../translations.ts";
import {
  asOnePicture,
  type BoardView,
  type EditorView,
  type PlacedBlock,
  type ProgramEntry,
  playView,
  type ViewedState,
} from "./play-view.ts";

// A level that no rule of the game gave: walls, start and goal at places that tell x from y and the
// top from the bottom.
const level = (changes: Partial<Level> = {}): Level => ({
  ...{ id: "made-up", version: 4, pathway: "explorer" },
  ...{ grid: { width: 5, height: 5 }, start: { x: 0, y: 1, direction: "north" } },
  walls: [
    { x: 3, y: 0 },
    { x: 1, y: 2 },
    { x: 0, y: 4 },
  ],
  ...{ goal: { x: 4, y: 3 }, allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 },
  ...{ starTarget: null, ...changes },
});

const read = (data: Level): ViewedState => ({
  ...{ kind: "level", level: data, dropped: false },
  ...{ editor: openEditor({ blocks: [] }), refused: undefined },
});

function boardOf(data: Level): BoardView {
  const { board } = playView(read(data), 1);
  assert.ok(board !== undefined);
  return board;
}

const grounds = { cell: ".", wall: "W", start: "S", goal: "G" } as const;
const looks: Record<Direction, string> = { north: "^", east: ">", south: "v", west: "<" };

// The board as a small drawing, a line for each row from the top.
const drawn = ({ rows }: BoardView) =>
  rows.map((row) =>
    row
      .map(({ ground, character }) => grounds[ground] + (character ? looks[character] : " "))
      .join(""),
  );

const resting = { isWaiting: false, canReadAgain: false };

test("play view: each state of the reading shows that it waits, a picture with its words, or a picture alone, and only a level that was read shows a board", () => {
  assert.deepEqual(playView({ kind: "reading" }, 3), { ...resting, number: 3, isWaiting: true });
  assert.deepEqual(playView({ kind: "not-readable" }, 3), {
    ...resting,
    number: 3,
    note: { sign: signs.generalError, text: translations.errors.general },
    canReadAgain: true,
  });
  // Another reading would not help, so none is offered.
  assert.deepEqual(playView({ kind: "gone" }, 3), {
    ...resting,
    number: 3,
    note: { sign: levelRefusalSigns.levelGone, text: translations.levelRefusals.levelGone },
  });
  // Claims nothing: no number, no wait and no word.
  for (const number of [undefined, 3]) {
    assert.deepEqual(playView({ kind: "nothing" }, number), {
      ...resting,
      note: { sign: signs.neutral },
    });
  }
  const view = playView(read(level()), 3);
  assert.deepEqual(
    { ...view, board: typeof view.board, editor: typeof view.editor },
    { ...resting, number: 3, board: "object", editor: "object" },
  );
});

test("play view: the board is the level as it was read, row by row from the top and each row from the left, with x to the right and y downwards", () => {
  const board = boardOf(level());
  assert.deepEqual(drawn(board), [
    ". . . W . ",
    "S^. . . . ",
    ". W . . . ",
    ". . . . G ",
    "W . . . . ",
  ]);
  for (const [y, row] of board.rows.entries()) {
    assert.deepEqual(
      row.map((cell) => [cell.x, cell.y]),
      row.map((_, x) => [x, y]),
    );
  }
});

test("play view: the character stands on the start alone and looks where the level says", () => {
  for (const [direction, sign] of Object.entries(looks) as [Direction, string][]) {
    const board = boardOf(level({ start: { x: 2, y: 4, direction } }));
    const cells = board.rows.flat();
    assert.deepEqual(
      cells.filter(({ character }) => character !== undefined),
      [{ x: 2, y: 4, ground: "start", character: direction }],
    );
    assert.equal(drawn(board)[4], `W . S${sign}. . `);
  }
});

test("play view: a grid of 5 by 5 to 8 by 8 gives as many rows and cells, up to the far corner", () => {
  for (const size of [5, 6, 7, 8]) {
    const corner = { x: size - 1, y: size - 1 };
    const grid = { width: size, height: size };
    const board = boardOf(level({ grid, walls: [corner], goal: { x: size - 1, y: 0 } }));
    assert.equal(board.rows.length, size);
    assert.deepEqual(
      board.rows.map((row) => row.length),
      Array(size).fill(size),
    );
    assert.equal(board.rows.at(-1)?.at(-1)?.ground, "wall");
    assert.equal(board.rows[0]?.at(-1)?.ground, "goal");
  }
});

test("play view: the number is the one that was tapped on the map, not the version or any other part of the read level", () => {
  const view = playView(read(level({ version: 4 })), 12);
  assert.equal(view.number, 12);
  assert.equal(playView(read(level({ version: 4 })), undefined).number, undefined);
});

test("play view: the board has the one name of the translation file in both languages, as one picture", () => {
  const { name } = boardOf(level());
  assert.equal(name, translations.board.name);
  for (const language of languages) {
    assert.notEqual(name[language], "");
    assert.deepEqual(asOnePicture(name[language]), { role: "img", "aria-label": name[language] });
  }
  assert.notEqual(name.id, name.en);
});

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const right: Block = { type: "turn_right" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });

// A read level with a program in the editor, as a session holds it.
function editorOf(
  blocks: readonly Block[],
  changes: Partial<Level> & Partial<EditorState> & { readonly refused?: Refusal } = {},
): EditorView {
  const { place, selected, refused, ...ofLevel } = changes;
  const opened = openEditor({ blocks });
  const editor = { ...opened, place: place ?? opened.place, selected };
  const state: ViewedState = {
    ...{ kind: "level", level: level(ofLevel), dropped: false, editor, refused },
  };
  const view = playView(state, 1).editor;
  assert.ok(view !== undefined);
  return view;
}

// The program as a small text: a letter for each block, the place as "|", a chosen block with a
// star, and what is inside a repeat in brackets behind its count.
function written(entries: readonly ProgramEntry[]): string {
  const letters: readonly (readonly [BlockType, string])[] = [
    ["move", "m"],
    ["turn_left", "l"],
    ["turn_right", "r"],
    ["repeat", "R"],
  ];
  return entries
    .map((entry) => {
      if (entry.kind === "place") {
        return "|";
      }
      const [, letter] = letters.find(([type]) => blockSigns[type].picture === entry.picture) ?? [];
      const inside = entry.body === undefined ? "" : `${entry.count}(${written(entry.body)})`;
      return `${letter}${inside}${entry.isChosen ? "*" : ""}`;
    })
    .join("");
}

const blocksIn = (entries: readonly ProgramEntry[]): PlacedBlock[] =>
  entries.flatMap((entry) =>
    entry.kind === "place" ? [] : [entry, ...blocksIn(entry.body ?? [])],
  );

test("play view: the palette holds exactly the blocks of the level in its order, each with its name, and its word for Builder alone", () => {
  for (const allowedBlocks of [blockTypes, ["turn_right", "move"], ["repeat"]] as const) {
    for (const pathway of ["explorer", "builder"] as const) {
      const { palette } = editorOf([], { pathway, allowedBlocks });
      assert.deepEqual(
        palette,
        allowedBlocks.map((block) => {
          const { picture, name } = blockSigns[block];
          const face = { key: block, action: { kind: "add", block }, picture, name };
          return pathway === "builder" ? { ...face, word: name } : face;
        }),
      );
    }
  }
});

test("play view: the program is read from top to bottom with exactly one place, also in an empty program and in a repeat that is empty or two deep", () => {
  const nested = [move, repeat(3, repeat(2), left), right];
  for (const [place, text] of [
    [[0], "|mR3(R2()l)r"],
    [[1], "m|R3(R2()l)r"],
    [[1, 0], "mR3(|R2()l)r"],
    [[1, 0, 0], "mR3(R2(|)l)r"],
    [[1, 1], "mR3(R2()|l)r"],
    [[1, 2], "mR3(R2()l|)r"],
    [[2], "mR3(R2()l)|r"],
    [[3], "mR3(R2()l)r|"],
  ] as const) {
    assert.equal(written(editorOf(nested, { place }).program), text);
  }
  assert.equal(written(editorOf([]).program), "|");
  assert.deepEqual(editorOf([]).program, [
    { kind: "place", key: "place", sign: editorSigns.place },
  ]);
});

test("play view: each block is chosen by its own tap, the chosen one alone is marked, and a repeat shows and says its count", () => {
  const blocks = [move, repeat(3, repeat(9), move), move];
  const { program } = editorOf(blocks, { selected: [1, 0], place: [1, 1] });
  assert.equal(written(program), "mR3(R9()*|m)m");
  assert.deepEqual(
    blocksIn(program).map(({ key, action }) => [key, action]),
    [[0], [1], [1, 0], [1, 1], [2]].map((path) => [path.join("."), { kind: "select", path }]),
  );
  for (const pathway of ["explorer", "builder"] as const) {
    const [first, outer] = blocksIn(editorOf(blocks, { pathway }).program);
    const { name, picture } = blockSigns.repeat;
    assert.ok(first !== undefined && outer !== undefined);
    assert.equal(first.count, undefined);
    assert.equal(first.body, undefined);
    assert.deepEqual(first.name, blockSigns.move.name);
    assert.equal(outer.count, 3);
    assert.equal(outer.picture, picture);
    assert.deepEqual(outer.name, { id: `${name.id} 3`, en: `${name.en} 3` });
    // The word beside the picture has no number: the count stands there as a numeral.
    assert.deepEqual(outer.word, pathway === "builder" ? name : undefined);
    assert.equal("word" in first, pathway === "builder");
  }
});

test("play view: the counter counts every block once, also those in a repeat and not as often as it runs them, beside the longest program of the level", () => {
  for (const [blocks, count] of [
    [[], 0],
    [[move], 1],
    [[repeat(9)], 1],
    [[repeat(9, move, left), right], 4],
    [[repeat(2, repeat(3, move))], 3],
  ] as const) {
    assert.deepEqual(editorOf(blocks, { maxBlocks: 12 }).counter, { count, most: 12 });
  }
});

test("play view: two controls move the place and rest where there is no other one, and remove is there only while a block is chosen", () => {
  const signsOf = ({ controlRows }: EditorView) =>
    controlRows.map((row) => row.map(({ sign, action, isOff }) => [sign, action.kind, isOff]));
  const back = editorSigns.placeBack;
  const on = editorSigns.placeOn;
  for (const [blocks, place, isFirst, isLast] of [
    [[], [0], true, true],
    [[move], [0], true, false],
    [[move], [1], false, true],
    [[repeat(2)], [0, 0], false, false],
  ] as const) {
    assert.deepEqual(signsOf(editorOf(blocks, { place })), [
      [
        [back, "place-back", isFirst],
        [on, "place-on", isLast],
      ],
    ]);
  }
  assert.deepEqual(signsOf(editorOf([move], { selected: [0], place: [1] })), [
    [
      [back, "place-back", false],
      [on, "place-on", true],
      [editorSigns.remove, "remove", false],
    ],
    [
      [editorSigns.moveEarlier, "earlier", true],
      [editorSigns.moveLater, "later", true],
      [editorSigns.moveIn, "into", true],
      [editorSigns.moveOut, "out", true],
    ],
  ]);
});

const controlsOf = ({ controlRows }: EditorView) => controlRows.flat();
const kindsIn = ({ controlRows }: EditorView) =>
  controlRows.map((row) => row.map(({ action }) => action.kind));
const restingIn = (view: EditorView) =>
  controlsOf(view)
    .filter(({ isOff }) => isOff)
    .map(({ action }) => action.kind);

test("play view: what moves a chosen block is there only while one is chosen, and its count only for a repeat, each with its own sign and tap", () => {
  const ofPlace = ["place-back", "place-on"];
  const ofBlock = [
    [...ofPlace, "remove"],
    ["earlier", "later", "into", "out"],
  ];
  const blocks = [move, left, right, repeat(3)];
  assert.deepEqual(kindsIn(editorOf(blocks)), [ofPlace]);
  for (const at of [0, 1, 2]) {
    assert.deepEqual(kindsIn(editorOf(blocks, { selected: [at] })), ofBlock);
  }
  const ofRepeat = editorOf(blocks, { selected: [3] });
  assert.deepEqual(kindsIn(ofRepeat), [...ofBlock, ["fewer", "more"]]);
  const { placeBack, placeOn, moveEarlier, moveLater, moveIn, moveOut, fewer, more } = editorSigns;
  assert.deepEqual(
    controlsOf(ofRepeat).map(({ sign, action }) => [sign, action]),
    [
      [placeBack, { kind: "place-back" }],
      [placeOn, { kind: "place-on" }],
      [editorSigns.remove, { kind: "remove" }],
      [moveEarlier, { kind: "earlier" }],
      [moveLater, { kind: "later" }],
      [moveIn, { kind: "into" }],
      [moveOut, { kind: "out" }],
      [fewer, { kind: "fewer" }],
      [more, { kind: "more" }],
    ],
  );
});

test("play view: a control of a chosen block rests at the first and the last of its list, at the top, without a repeat beside it and at a count of 2 and 9", () => {
  const plain = [move, left, right];
  for (const [blocks, selected, resting] of [
    [plain, [0], ["earlier", "into", "out"]],
    [plain, [1], ["into", "out"]],
    [plain, [2], ["place-on", "later", "into", "out"]],
    [[repeat(2), move], [1], ["place-on", "later", "out"]],
    [[repeat(2, move)], [0, 0], ["earlier", "later", "into"]],
    [[repeat(2)], [0], ["place-on", "earlier", "later", "into", "out", "fewer"]],
    [[repeat(5)], [0], ["place-on", "earlier", "later", "into", "out"]],
    [[repeat(9)], [0], ["place-on", "earlier", "later", "into", "out", "more"]],
  ] as const) {
    const place = [...selected.slice(0, -1), (selected.at(-1) ?? 0) + 1];
    const view = editorOf(blocks, { selected, place });
    assert.deepEqual(restingIn(view), resting, `${written(view.program)}`);
  }
});

test("play view: a control that a rule of the level stands against does not rest, so that its tap is answered", () => {
  const into = (view: EditorView) =>
    controlsOf(view).find(({ action }) => action.kind === "into")?.isOff;
  // A filled repeat beside another one, on a level without nesting.
  const beside = [repeat(2), repeat(3, move)];
  assert.equal(into(editorOf(beside, { selected: [1], nestingAllowed: false })), false);
  // Two repeats in one: the second one would be a third level.
  const inside = [repeat(2, repeat(2), repeat(2))];
  assert.equal(into(editorOf(inside, { selected: [0, 1] })), false);
  // At the longest program a move adds nothing.
  const full = editorOf([repeat(2), move], { selected: [1], maxBlocks: 2 });
  assert.equal(into(full), false);
  assert.deepEqual(restingIn(full), ["place-on", "later", "out"]);
});

test("play view: after removing, the focus goes to the block that is then next, else to the one before, else to the palette", () => {
  const remove = (blocks: readonly Block[], selected: readonly number[]) =>
    controlsOf(editorOf(blocks, { selected })).find(({ action }) => action.kind === "remove")
      ?.focusAfter;
  assert.deepEqual(remove([move, left, right], [0]), { block: 0 });
  assert.deepEqual(remove([move, left, right], [1]), { block: 1 });
  assert.deepEqual(remove([move, left, right], [2]), { block: 1 });
  assert.deepEqual(remove([move], [0]), { block: undefined });
  // A repeat leaves what it held, so the first block of that is then the next one.
  assert.deepEqual(remove([move, repeat(2, left, right), move], [1]), { block: 1 });
  assert.deepEqual(remove([move, repeat(2)], [1]), { block: 0 });
  assert.deepEqual(remove([repeat(2)], [0]), { block: undefined });
  assert.deepEqual(remove([move, repeat(2, left)], [1, 0]), { block: 1 });
  assert.deepEqual(remove([repeat(2, left), right], [0, 0]), { block: 1 });
  // Only remove takes its own control away.
  for (const blocks of [[move], [repeat(2)]]) {
    const moving = controlsOf(editorOf(blocks, { selected: [0] })).filter(
      ({ focusAfter }) => focusAfter !== undefined,
    );
    assert.deepEqual(
      moving.map(({ action }) => action.kind),
      ["remove"],
    );
  }
});

test("play view: a refused tap is answered with a picture, and for Builder with its sentence too", () => {
  for (const [refused, text] of [
    ["too-long", "programFull"],
    ["nested-repeat", "noRepeatHere"],
    ["too-deep", "noRepeatHere"],
  ] as const) {
    const sign = editorRefusalSigns[text];
    assert.deepEqual(editorOf([], { refused }).refusal, { sign });
    assert.deepEqual(editorOf([], { refused, pathway: "builder" }).refusal, {
      sign,
      text: translations.editorRefusals[text],
    });
  }
  // The palette holds no block that the level does not allow, so nothing answers that.
  assert.equal("refusal" in editorOf([], { pathway: "builder" }), false);
  const state = { refused: "block-not-allowed", pathway: "builder" } as const;
  assert.equal("refusal" in editorOf([], state), false);
});

test("play view: a program that was dropped because the level changed is told to both pathways with a picture and words, and nothing is said else", () => {
  for (const pathway of ["explorer", "builder"] as const) {
    const state = read(level({ pathway }));
    assert.ok(state.kind === "level");
    assert.equal("dropped" in playView(state, 2), false);
    assert.deepEqual(playView({ ...state, dropped: true }, 2).dropped, {
      sign: levelRefusalSigns.levelChanged,
      text: translations.levelRefusals.levelChanged,
    });
  }
  for (const kind of ["nothing", "reading", "not-readable", "gone"] as const) {
    const view = playView({ kind }, 2);
    assert.equal("dropped" in view, false);
    assert.equal("editor" in view, false);
  }
});

test("play view: Builder gets the program as code, the same in both languages and anew with each program, and Explorer gets none", () => {
  const nested = [move, repeat(3, left, repeat(9, right)), repeat(2), move];
  const code = [
    "move()",
    "repeat 3 {",
    "  turn_left()",
    "  repeat 9 {",
    "    turn_right()",
    "  }",
    "}",
    "repeat 2 { }",
    "move()",
  ].join("\n");
  for (const [blocks, text] of [
    [[], ""],
    [[move], "move()"],
    [[repeat(2)], "repeat 2 { }"],
    [nested, code],
  ] as const) {
    assert.deepEqual(editorOf(blocks, { pathway: "builder" }).preview, { id: text, en: text });
    assert.equal("preview" in editorOf(blocks, { pathway: "explorer" }), false);
  }
  // Neither the place nor the chosen block is part of the code.
  const chosen = { pathway: "builder", selected: [1, 0], place: [1, 1] } as const;
  assert.deepEqual(editorOf(nested, chosen).preview, { id: code, en: code });
});
