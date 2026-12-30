import assert from "node:assert/strict";
import { test } from "node:test";
import type { Direction, Level } from "../api/play-answers.ts";
import { levelRefusalSigns, signs } from "../art/index.ts";
import { languages } from "../keys.ts";
import type { LevelReadingState } from "../play/level-reading.ts";
import { blockTypes } from "../play/program.ts";
import { translations } from "../translations.ts";
import { asOnePicture, type BoardView, playView } from "./play-view.ts";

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

const read = (data: Level): LevelReadingState => ({
  ...{ kind: "level", level: data, program: { blocks: [] }, dropped: false },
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
  assert.deepEqual({ ...view, board: "there" }, { ...resting, number: 3, board: "there" });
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
