import assert from "node:assert/strict";
import { test } from "node:test";
import type { Direction, Level } from "../api/play-answers.ts";
import {
  blockSigns,
  editorRefusalSigns,
  editorSigns,
  hintSigns,
  levelRefusalSigns,
  playbackSigns,
  resultSigns,
  signs,
} from "../art/index.ts";
import { languages } from "../keys.ts";
import { type EditorState, openEditor, type Refusal } from "../play/editor.ts";
import type { PlayControls, PlayedLevel, RunNotice } from "../play/play-session.ts";
import { type Block, type BlockType, blockTypes } from "../play/program.ts";
import { translations } from "../translations.ts";
import {
  asOnePicture,
  type BoardView,
  type EditorView,
  hasResult,
  noticeMessage,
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

type Ran = Pick<PlayedLevel, "board" | "result" | "controls">;
type PlayedMark = NonNullable<PlayedLevel["result"]>["mark"];

const free: PlayControls = {
  ...{ editor: true, run: "ready", pauseOrGoOn: undefined },
  ...{ backToStart: false, skip: false },
};

// What a session holds of a run before any one: the character on the start, the editor free and
// Run ready.
const unrun = ({ start: { x, y, direction } }: Level): Ran => ({
  board: { step: 0, position: { x, y }, direction, event: undefined, block: undefined },
  result: undefined,
  controls: free,
});

const read = (data: Level, ran: Partial<Ran> = {}): ViewedState => ({
  ...{ kind: "level", level: data, dropped: false },
  ...{ editor: openEditor({ blocks: [] }), refused: undefined, notice: undefined },
  ...unrun(data),
  ...ran,
});

function boardOf(data: Level): BoardView {
  const { board } = playView(read(data), 1);
  assert.ok(board !== undefined);
  return board;
}

const grounds = { cell: ".", wall: "W", start: "S", goal: "G" } as const;
const looks: Record<Direction, string> = { north: "^", east: ">", south: "v", west: "<" };

// The board as a small drawing, a line for each row from the top.
const drawn = ({ rows, character }: BoardView) =>
  rows.map((row) =>
    row
      .map(({ x, y, ground }) => {
        const isHere = character.x === x && character.y === y;
        return grounds[ground] + (isHere ? looks[character.direction] : " ");
      })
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
    {
      ...view,
      board: typeof view.board,
      editor: typeof view.editor,
      controls: typeof view.controls,
    },
    { ...resting, number: 3, board: "object", editor: "object", controls: "object" },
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
    assert.deepEqual(board.character, {
      ...{ x: 2, y: 4, direction },
      ...{ isSliding: false, isBumping: false },
    });
    // No cell has a character of its own, so there is one only.
    for (const cell of board.rows.flat()) {
      assert.deepEqual(Object.keys(cell), ["x", "y", "ground"]);
    }
    assert.equal(board.rows[4]?.[2]?.ground, "start");
    assert.equal(drawn(board)[4], `W . S${sign}. . `);
  }
});

// The board of a session at one step of a playback.
const onStep = (step: number, more: Partial<PlayedLevel["board"]> = {}): PlayedLevel["board"] => ({
  ...{ step, position: { x: 3, y: 2 }, direction: "west" },
  ...{ event: "moved", block: [0], ...more },
});
const success = { outcome: "reached_goal", star: "none", mark: undefined } as const;

test("play view: the character is where the board of the state says and not on the start, slides only from a first step until the result, and shows an attempt only on a step that hit a wall or left the grid", () => {
  const at = (board: PlayedLevel["board"], result?: PlayedLevel["result"]) => {
    const view = playView(read(level(), { board, result }), 1).board;
    assert.ok(view !== undefined);
    return view;
  };
  const moved = at(onStep(2));
  assert.deepEqual(moved.character, {
    ...{ x: 3, y: 2, direction: "west" },
    ...{ isSliding: true, isBumping: false },
  });
  // The start of the level keeps its ground, and the character has left it.
  assert.equal(drawn(moved)[1], "S . . . . ");
  assert.equal(drawn(moved)[2], ". W . .<. ");
  // Back at the start there is nothing to slide from, and after the result nothing slides: a skip
  // jumps there.
  const atStart = onStep(0, { event: undefined, block: undefined });
  assert.equal(at(atStart).character.isSliding, false);
  assert.equal(at(onStep(1)).character.isSliding, true);
  assert.equal(at(onStep(9), success).character.isSliding, false);
  for (const [event, isBumping] of [
    ["moved", false],
    ["turned_left", false],
    ["turned_right", false],
    ["reached_goal", false],
    ["hit_wall", true],
    ["left_grid", true],
  ] as const) {
    assert.equal(at(onStep(3, { event })).character.isBumping, isBumping, event);
  }
  // The attempt stays to be seen while the result of that step is shown.
  const failed = { outcome: "hit_wall", star: "none", mark: undefined } as const;
  assert.equal(at(onStep(3, { event: "hit_wall" }), failed).character.isBumping, true);
});

test("play view: the four controls of a run are all there from the beginning, and what rests, what waits and whether the second one pauses or goes on is what the state says and nothing else", () => {
  let cases = 0;
  for (const run of ["ready", "waiting", "resting"] as const) {
    for (const pauseOrGoOn of ["pause", "go-on", undefined] as const) {
      for (const backToStart of [false, true]) {
        for (const skip of [false, true]) {
          const controls = { editor: false, run, pauseOrGoOn, backToStart, skip };
          const goesOn = pauseOrGoOn === "go-on";
          assert.deepEqual(playView(read(level(), { controls }), 1).controls, [
            {
              ...{ key: "run", tap: "run", sign: playbackSigns.run },
              ...{ isOff: run === "resting", isBusy: run === "waiting" },
            },
            {
              ...{ key: "hold", tap: goesOn ? "goOn" : "pause" },
              sign: goesOn ? signs.goOn : playbackSigns.pause,
              isOff: pauseOrGoOn === undefined,
            },
            {
              ...{ key: "back", tap: "backToStart", sign: playbackSigns.backToStart },
              isOff: !backToStart,
            },
            { key: "skip", tap: "skip", sign: playbackSigns.skip, isOff: !skip },
          ]);
          cases += 1;
        }
      }
    }
  }
  assert.equal(cases, 36);
  // An empty program can be run: Run is ready (GR-E11).
  assert.equal(playView(read(level()), 1).controls?.[0]?.isOff, false);
  for (const kind of ["nothing", "reading", "not-readable", "gone"] as const) {
    assert.equal("controls" in playView({ kind }, 1), false, kind);
  }
});

test("play view: a result is shown only while the state has one: the success for a reached goal alone, else the hint of the pathway for that outcome, with a sentence for Builder", () => {
  const outcomes = ["reached_goal", "hit_wall", "left_grid", "ended_short", "step_limit"] as const;
  const shown = new Set<string>();
  for (const pathway of ["explorer", "builder"] as const) {
    // The last step is on the board, with what it did, and no result yet (GR-R3).
    for (const event of ["hit_wall", "left_grid", "reached_goal"] as const) {
      const last = read(level({ pathway }), { board: onStep(4, { event }) });
      assert.equal("result" in playView(last, 1), false, event);
    }
    for (const outcome of outcomes) {
      const star = outcome === "reached_goal" ? ("earned" as const) : ("none" as const);
      const result = { outcome, star, mark: undefined };
      const view = playView(read(level({ pathway, starTarget: 3 }), { result }), 1);
      const [sign, text] =
        outcome === "reached_goal"
          ? [resultSigns.success, translations.successTexts.reachedGoal]
          : [hintSigns[`${pathway}_${outcome}`], translations.hintTexts[outcome]];
      // Only the success has a star here, and a failure never has one.
      assert.deepEqual(
        view.result,
        {
          sign,
          ...(pathway === "builder" ? { text } : {}),
          ...(outcome === "reached_goal" ? { star: signs.star } : {}),
        },
        outcome,
      );
      shown.add(sign.picture);
    }
  }
  // One success and eight hints.
  assert.equal(shown.size, 9);
});

test("play view: the star of a success is the one of the answer, earned or empty or none at all, and neither the star target of the level nor anything else decides it", () => {
  const stars = [
    ["earned", { star: signs.star }],
    ["empty", { star: resultSigns.emptyStar }],
    // Nothing at all: no member, so no place is kept for a star.
    ["none", {}],
  ] as const;
  for (const pathway of ["explorer", "builder"] as const) {
    const success = {
      sign: resultSigns.success,
      ...(pathway === "builder" ? { text: translations.successTexts.reachedGoal } : {}),
    };
    for (const starTarget of [null, 1, 100]) {
      for (const [star, expected] of stars) {
        const result = { outcome: "reached_goal", star, mark: undefined } as const;
        const view = playView(read(level({ pathway, starTarget }), { result }), 1);
        assert.deepEqual(view.result, { ...success, ...expected }, `${star} ${starTarget}`);
      }
    }
  }
  assert.notEqual(signs.star.picture, resultSigns.emptyStar.picture);
});

test("play view: play again and the place of the next level stand only beside a success, the place waits while the list is read, and a success without a next level marks the way to the map", () => {
  const found = { id: "after", version: 9, position: 4, pathway: "builder" } as const;
  const { playAgain, nextLevel } = resultSigns;
  const cases = [
    [undefined, { playAgain, isReadingNext: true }, undefined],
    [{ kind: "nothing" }, { playAgain, isReadingNext: true }, undefined],
    [{ kind: "reading" }, { playAgain, isReadingNext: true }, undefined],
    [
      { kind: "found", level: found },
      { playAgain, isReadingNext: false, next: { sign: nextLevel, level: found } },
      undefined,
    ],
    [{ kind: "none" }, { playAgain, isReadingNext: false }, true],
  ] as const;
  const success = { outcome: "reached_goal", star: "none", mark: undefined } as const;
  const failure = { outcome: "hit_wall", star: "none", mark: undefined } as const;
  for (const [next, waysOn, isMapMain] of cases) {
    const won = playView(read(level(), { result: success }), 1, next);
    assert.deepEqual([won.waysOn, won.isMapMain, won.isHint], [waysOn, isMapMain, undefined]);
    // Without a success there is nothing of it, whatever was read.
    for (const result of [undefined, failure]) {
      const view = playView(read(level(), { result }), 1, next);
      assert.equal("waysOn" in view || "isMapMain" in view, false);
    }
  }
});

// The editor and the view of a program of which the result marks this place, or none.
function markedOf(
  blocks: readonly Block[],
  result: PlayedLevel["result"],
  { selected }: { readonly selected?: readonly number[] } = {},
) {
  const editor = { ...openEditor({ blocks }), selected };
  const state = read(level({ pathway: "builder" }), { result });
  assert.ok(state.kind === "level");
  const view = playView({ ...state, editor }, 1);
  assert.ok(view.editor !== undefined);
  const marked = blocksIn(view.editor.program)
    .filter(({ isMarked }) => isMarked)
    .map(({ key }) => key);
  return { view, marked, isEndMarked: view.editor.isEndMarked };
}

test("play view: the program is marked where the mark of the result says, at a block also inside two repeats or at the end also of an empty program, and nowhere without one, whatever the outcome", () => {
  const [move, left]: [Block, Block] = [{ type: "move" }, { type: "turn_left" }];
  const repeat = (...body: Block[]): Block => ({ type: "repeat", count: 2, body });
  const blocks = [move, repeat(left, repeat(move)), left];
  const failed = (outcome: "hit_wall" | "ended_short" | "step_limit", mark: PlayedMark) =>
    ({ outcome, star: "none", mark }) as const;
  for (const path of [[0], [1, 0], [1, 1, 0], [2]]) {
    const at = markedOf(blocks, failed("hit_wall", { kind: "block", path }));
    assert.deepEqual([at.marked, at.isEndMarked], [[path.join(".")], false]);
  }
  for (const program of [blocks, []]) {
    const end = markedOf(program, failed("ended_short", { kind: "end" }));
    assert.deepEqual([end.marked, end.isEndMarked], [[], true]);
    // The place of the next block stands where it stood, also at the end.
    assert.equal(written(end.view.editor?.program ?? []).at(-1), "|");
  }
  // Only the mark says it: not the outcome, and not the trace.
  for (const outcome of ["hit_wall", "ended_short", "step_limit"] as const) {
    const none = markedOf(blocks, failed(outcome, undefined));
    assert.deepEqual([none.marked, none.isEndMarked], [[], false], outcome);
  }
  const unrunView = markedOf(blocks, undefined);
  assert.deepEqual([unrunView.marked, unrunView.isEndMarked], [[], false]);
  // The chosen block is another matter.
  const both = markedOf(blocks, failed("hit_wall", { kind: "block", path: [2] }), {
    selected: [0],
  });
  assert.deepEqual(both.marked, ["2"]);
  assert.deepEqual(
    blocksIn(both.view.editor?.program ?? [])
      .filter(({ isChosen }) => isChosen)
      .map(({ key }) => key),
    ["0"],
  );
});

test("play view: a result of a failure is a hint, which stays in view, and a success and a level without a result are none", () => {
  for (const pathway of ["explorer", "builder"] as const) {
    for (const outcome of ["hit_wall", "left_grid", "ended_short", "step_limit"] as const) {
      const result = { outcome, star: "none", mark: undefined } as const;
      assert.equal(playView(read(level({ pathway }), { result }), 1).isHint, true, outcome);
    }
    const state = read(level({ pathway }), { result: success });
    assert.equal("isHint" in playView(state, 1), false);
    assert.equal("isHint" in playView(read(level({ pathway })), 1), false);
    assert.equal(hasResult(state), true);
    assert.equal(hasResult(read(level({ pathway }))), false);
  }
  assert.equal(hasResult({ kind: "reading" }), false);
});

test("play view: each reason why a run gave nothing to play has its picture and words, those about the level their own, and a limit the sign of a wait", () => {
  const { errors, levelRefusals } = translations;
  const wanted: Record<RunNotice, unknown> = {
    wait: { sign: signs.later, text: errors.rateLimited },
    outdated: { sign: levelRefusalSigns.levelChanged, text: levelRefusals.levelChanged },
    gone: { sign: levelRefusalSigns.levelGone, text: levelRefusals.levelGone },
    locked: { sign: levelRefusalSigns.levelLocked, text: levelRefusals.levelLocked },
    refused: { sign: signs.generalError, text: errors.general },
    lost: { sign: signs.generalError, text: errors.general },
  };
  for (const [notice, message] of Object.entries(wanted) as [RunNotice, unknown][]) {
    assert.deepEqual(noticeMessage(notice), message, notice);
    // The same object each time, so that the app can tell its own message.
    assert.equal(noticeMessage(notice), noticeMessage(notice), notice);
  }
});

test("play view: the control that reads the level again stands beside the board only after a run of an older version, and each reason why a run gave nothing is marked as said", () => {
  const notices: Record<RunNotice, boolean> = {
    ...{ wait: false, outdated: true, gone: false },
    ...{ locked: false, refused: false, lost: false },
  };
  for (const [notice, isOffered] of Object.entries(notices) as [RunNotice, boolean][]) {
    const state = read(level());
    assert.ok(state.kind === "level");
    const view = playView({ ...state, notice }, 2);
    assert.deepEqual([view.canReadAgain, view.hasNotice], [isOffered, true], notice);
    // The level stays with it, and the program.
    assert.ok(view.board !== undefined && view.editor !== undefined, notice);
  }
  const quiet = playView(read(level()), 2);
  assert.deepEqual([quiet.canReadAgain, "hasNotice" in quiet], [false, false]);
  for (const kind of ["nothing", "reading", "not-readable", "gone"] as const) {
    assert.equal("hasNotice" in playView({ kind }, 2), false, kind);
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
    notice: undefined,
    ...unrun(level(ofLevel)),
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
          const face = { key: block, action: { kind: "add", block }, isOff: false, picture, name };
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

// The editor of a program while the state holds these controls and this step.
function ranEditorOf(
  blocks: readonly Block[],
  {
    selected,
    controls = free,
    block,
    pathway = "explorer",
  }: {
    readonly selected?: readonly number[];
    readonly controls?: PlayControls;
    readonly block?: readonly number[];
    readonly pathway?: Level["pathway"];
  },
): EditorView {
  const data = level({ pathway });
  const editor = { ...openEditor({ blocks }), selected };
  const state = read(data, { controls, board: onStep(1, { block }) });
  assert.ok(state.kind === "level");
  const view = playView({ ...state, editor }, 1).editor;
  assert.ok(view !== undefined);
  return view;
}

test("play view: while the editor rests every block of the palette and of the program and every control of the editor rests, and the program is read as it was", () => {
  const blocks = [move, repeat(3, left, repeat(2, right)), move];
  const resting = { ...free, editor: false, run: "resting" } as const;
  for (const selected of [undefined, [1], [1, 1, 0]]) {
    const [open, held] = [free, resting].map((controls) =>
      ranEditorOf(blocks, { ...(selected ? { selected } : {}), controls }),
    ) as [EditorView, EditorView];
    const offs = (view: EditorView) => [
      ...view.palette.map(({ isOff }) => isOff),
      ...blocksIn(view.program).map(({ isOff }) => isOff),
      ...controlsOf(view).map(({ isOff }) => isOff),
    ];
    assert.deepEqual(new Set(offs(held)), new Set([true]));
    assert.ok(offs(held).length > 10);
    assert.equal(offs(held).length, offs(open).length);
    assert.equal(written(held.program), written(open.program));
    assert.deepEqual(held.counter, open.counter);
    assert.deepEqual(
      [...open.palette, ...blocksIn(open.program)].filter(({ isOff }) => isOff),
      [],
    );
  }
});

test("play view: the block of the step on the board alone is marked as running, also inside two repeats, in both pathways, and whether it is chosen is another matter", () => {
  const blocks = [move, repeat(3, left, repeat(2, right)), move];
  const running = (view: EditorView) =>
    blocksIn(view.program)
      .filter(({ isRunning }) => isRunning)
      .map(({ key }) => key);
  for (const pathway of ["explorer", "builder"] as const) {
    for (const block of [[0], [1, 0], [1, 1, 0], [2]]) {
      assert.deepEqual(running(ranEditorOf(blocks, { block, pathway })), [block.join(".")]);
    }
    // At the start and after the result no block runs.
    assert.deepEqual(running(ranEditorOf(blocks, { pathway })), []);
    const both = ranEditorOf(blocks, { block: [1, 0], selected: [2], pathway });
    assert.deepEqual(running(both), ["1.0"]);
    assert.deepEqual(
      blocksIn(both.program)
        .filter(({ isChosen }) => isChosen)
        .map(({ key }) => key),
      ["2"],
    );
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
