// What the play screen shows for the level of its visit (GR-O1, GR-O3, GR-O4, GR-B1, GR-B4, GR-E1 to
// GR-E3, GR-E5 to GR-E13, GR-K5, GR-T3, GR-T5, GR-V1 to GR-V3, GR-R1, GR-R3, GR-A2, GR-A3, GR-A5,
// GR-F1, GR-F2, GR-S1 to GR-S7), and what the message area says after a run (GR-R4, GR-R5), with
// the control that reads a level again after a run of an older version of it.
//
// The board is the level as it was read, its cells row by row from the top, each with its ground.
// The character, the running block, what rests, the result, its star and the mark of a failure are
// those of the state of the session, and the next level is the one of the list that was read after
// the success (INV-1). The number is the place of the level in the list of the map. The editor
// holds the blocks of the level, the program from top to bottom with the one place where the next
// block goes, what a tap can do, and for Builder the program as code. Nothing here says where a
// program leads.

import type { Cell, Direction, Level } from "../api/play-answers.ts";
import type { OpenLevel } from "../app/state.ts";
import {
  blockSigns,
  editorRefusalSigns,
  editorSigns,
  hintSigns,
  levelRefusalSigns,
  playbackSigns,
  resultSigns,
  type Sign,
  signs,
} from "../art/index.ts";
import type { Pathway } from "../keys.ts";
import {
  type EditorAction,
  type EditorState,
  type Path,
  type Refusal,
  rests,
} from "../play/editor.ts";
import type { NextLevelState } from "../play/next-level.ts";
import type {
  PlayControls,
  PlayedLevel,
  PlayState,
  RunNotice,
  ShownResult,
} from "../play/play-session.ts";
import { previewText } from "../play/preview.ts";
import { type Block, type BlockType, blockAt, countBlocks, type Program } from "../play/program.ts";
import { type EditorRefusalText, type Text, translations } from "../translations.ts";

// What the view takes of the state of the session.
export type ViewedState =
  | Exclude<PlayState, { readonly kind: "level" }>
  | Pick<
      PlayedLevel,
      | "kind"
      | "level"
      | "dropped"
      | "editor"
      | "refused"
      | "notice"
      | "board"
      | "result"
      | "controls"
    >;

interface BoardCell {
  // The place from the left and from the top, from 0.
  readonly x: number;
  readonly y: number;
  readonly ground: "cell" | "wall" | "start" | "goal";
}

// The character, at the place and looking the way that the state says.
export interface CharacterView {
  readonly x: number;
  readonly y: number;
  readonly direction: Direction;
  // Whether it moves to this place instead of being there at once: from the first step of a
  // playback until its result. So it does not slide back to the start, or over the board when
  // the child skips.
  readonly isSliding: boolean;
  // Whether the step on the board tried to go where it cannot: the character stays in its cell and
  // shows the attempt (GR-A2).
  readonly isBumping: boolean;
}

export interface BoardView {
  // The one thing that a screen reader says of the whole board (GR-B4).
  readonly name: Text;
  // The rows from the top, each from the left.
  readonly rows: readonly (readonly BoardCell[])[];
  readonly character: CharacterView;
}

// A picture that says something. Without a text the picture has its name.
export interface Note {
  readonly sign: Sign;
  readonly text?: Text;
}

// The success or the hint, with the star of a success if the answer gives one, earned or empty
// (GR-S2). Its picture has its name also beside a sentence.
export interface ResultNote extends Note {
  readonly star?: Sign;
}

// The two ways on that stand beside a success (GR-S4 to GR-S7). The way to the map is the control
// of the frame.
export interface WaysOn {
  readonly playAgain: Sign;
  // Whether the list is still read: a waiting sign then stands in the place of the next level.
  readonly isReadingNext: boolean;
  // The control in that place. Without it, and after the reading, the place stays empty.
  readonly next?: { readonly sign: Sign; readonly level: OpenLevel };
}

// A block as it is drawn, in the palette and in the program.
interface BlockFace {
  readonly picture: string;
  // What a screen reader says for it. A repeat in the program has its count in the name.
  readonly name: Text;
  // The short word with the picture, for Builder only (GR-E1).
  readonly word?: Text;
}

export interface PaletteBlock extends BlockFace {
  readonly key: BlockType;
  readonly action: EditorAction;
  // While the editor rests (GR-E13).
  readonly isOff: boolean;
}

export interface PlacedBlock extends BlockFace {
  readonly kind: "block";
  // Which block of the list it is.
  readonly key: string;
  // The tap that chooses it.
  readonly action: EditorAction;
  readonly isChosen: boolean;
  // While the editor rests (GR-E13).
  readonly isOff: boolean;
  // Whether it is the block of the step on the board (GR-A3).
  readonly isRunning: boolean;
  // Whether the result marks it: the block at which the run failed (GR-F2).
  readonly isMarked: boolean;
  // Only of a repeat: its count, and what is inside it (GR-T3).
  readonly count?: number;
  readonly body?: readonly ProgramEntry[];
}

// Where the next block goes. It is no control.
interface PlaceEntry {
  readonly kind: "place";
  readonly key: string;
  readonly sign: Sign;
}

// One entry of a list of the program.
export type ProgramEntry = PlacedBlock | PlaceEntry;

// Asked here, because a component may hold no text of its own (WR-L2).
export const isPlace = (entry: ProgramEntry): entry is PlaceEntry => entry.kind === "place";

export interface EditorControl {
  readonly sign: Sign;
  readonly action: EditorAction;
  // There is nothing to do with it now (GR-E9), or the editor rests (GR-E13).
  readonly isOff: boolean;
  // Only where the tap takes the control away: the block that has the focus then, by its place
  // among the buttons of the program. Without a block the focus goes to the palette (GR-T5).
  readonly focusAfter?: { readonly block: number | undefined };
}

export interface EditorView {
  readonly palette: readonly PaletteBlock[];
  readonly program: readonly ProgramEntry[];
  // Whether the result marks the end of the program, also of an empty one: it ran short (GR-F2).
  readonly isEndMarked: boolean;
  // The controls in the rows in which they stand, from the top: back and on with the place, and
  // remove; what moves the chosen block; and for a repeat what changes its count.
  readonly controlRows: readonly (readonly EditorControl[])[];
  // The number of blocks and the longest program, as numerals (GR-E7).
  readonly counter: { readonly count: number; readonly most: number };
  // The answer to the last tap that the level refused (GR-E9).
  readonly refusal?: Note;
  // The program as code, to read, for Builder only (GR-V1, GR-V2).
  readonly preview?: Text;
}

// The tap of the session that a control of a run makes.
export type RunTap = "run" | "pause" | "goOn" | "backToStart" | "skip";

export interface RunControl {
  // Which of the four it is. It stays the same while its sign and its tap change, so that the
  // control keeps the focus.
  readonly key: "run" | "hold" | "back" | "skip";
  readonly tap: RunTap;
  readonly sign: Sign;
  // There is nothing to do with it now.
  readonly isOff: boolean;
  // Only of Run: whether it waits, with the hourglass (GR-R1, GR-R5, GR-R6).
  readonly isBusy?: boolean;
}

export interface PlayView {
  readonly isWaiting: boolean;
  // The number of the open level (GR-O3).
  readonly number?: number;
  // What stands in place of the board.
  readonly note?: Note;
  // That the program which was kept for this level no longer fits it (GR-K5).
  readonly dropped?: Note;
  // Only with a level that was read, and only the one of this visit.
  readonly board?: BoardView;
  readonly editor?: EditorView;
  // Run, pause or go on, back to start and skip, all four from the beginning (GR-A5, GR-A10).
  readonly controls?: readonly RunControl[];
  // The success or the hint, only while the state has a result (GR-R3).
  readonly result?: ResultNote;
  // Whether that result is a hint, which stays in view beside the marked place (GR-F6).
  readonly isHint?: boolean;
  // Only while a success is shown.
  readonly waysOn?: WaysOn;
  // Whether the way to the map is marked as the main one: after a success without a next level
  // (GR-S5).
  readonly isMapMain?: boolean;
  // Whether the message area says why the run that was tapped gave nothing to play (GR-R4,
  // GR-R5).
  readonly hasNotice?: boolean;
  // Whether another reading of the level is offered: after a reading that failed, in place of the
  // board, and after a run of an older version, beside the board.
  readonly canReadAgain: boolean;
}

// A component holds no text, so what it needs beside its words comes from here as well.

// The board is one picture with one name, and its drawings have none of their own.
export const asOnePicture = (name: string) => ({ role: "img", "aria-label": name });
export const noName = "";
// The frame of a screen, which takes the focus.
export const screenFrame = "main";
// The controls inside a part of the screen.
export const buttonSelector = "button";
// Stands between the number of blocks and the longest program.
export const counterMark = "/";
// Marks the block of the step on the board for a screen reader and for the style. It is no live
// region, so no step is announced (GR-A8).
export const runningStep = "step";
// How a part comes into the window: at once, and only as far as it takes (GR-A9, GR-F6).
export const intoView = { block: "nearest", behavior: "instant" } as const;
// How the screen comes into the window when a run gave nothing to play: at once, from its top,
// where the words, the ways out and the next step stand (GR-R4).
export const fromTheTop = { block: "start", behavior: "instant" } as const;
// The marked place of a failure, as the editor draws it.
export const markedPlace = "[data-marked]";
// A control that has something to do.
export const awakeButton = 'button:not([aria-disabled="true"])';
// Says to a screen reader that this is where the run ended. No block runs while it is said.
export const markedStep = "location";

// Whether the visit shows a result now.
export const hasResult = (state: ViewedState): boolean =>
  state.kind === "level" && state.result !== undefined;

type ReadState = Extract<ViewedState, { readonly kind: "level" }>;

const isAt = (one: Cell, x: number, y: number) => one.x === x && one.y === y;

function groundOf({ walls, start, goal }: Level, x: number, y: number): BoardCell["ground"] {
  if (walls.some((wall) => isAt(wall, x, y))) {
    return "wall";
  }
  if (isAt(start, x, y)) {
    return "start";
  }
  return isAt(goal, x, y) ? "goal" : "cell";
}

function characterOf({ board, result }: ReadState): CharacterView {
  const { step, position, direction, event } = board;
  return {
    x: position.x,
    y: position.y,
    direction,
    isSliding: step > 0 && result === undefined,
    isBumping: event === "hit_wall" || event === "left_grid",
  };
}

function boardOf(state: ReadState): BoardView {
  const { level } = state;
  const { width, height } = level.grid;
  return {
    name: translations.board.name,
    rows: Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => ({ x, y, ground: groundOf(level, x, y) })),
    ),
    character: characterOf(state),
  };
}

const samePath = (one: Path, other: Path) =>
  one.length === other.length && one.every((step, depth) => step === other[depth]);

function faceOf(type: BlockType, isWorded: boolean): BlockFace {
  const { picture, name } = blockSigns[type];
  return isWorded ? { picture, name, word: name } : { picture, name };
}

// As in "Ulangi 3", so that the count is also said.
const numbered = ({ id, en }: Text, count: number): Text => ({
  id: `${id} ${count}`,
  en: `${en} ${count}`,
});

// The lists of the program as they are drawn. The place stands in one of them. running: the path
// of the block of the step on the board, if there is one. marked: that of the block at which the
// run failed, if the result marks one.
function programOf(
  { program, place, selected }: EditorState,
  isWorded: boolean,
  isOff: boolean,
  running: Path | undefined,
  marked: Path | undefined,
): readonly ProgramEntry[] {
  const entryOf = (block: Block, path: Path): PlacedBlock => {
    const entry: PlacedBlock = {
      kind: "block",
      key: path.join("."),
      action: { kind: "select", path },
      isChosen: selected !== undefined && samePath(selected, path),
      isOff,
      isRunning: running !== undefined && samePath(running, path),
      isMarked: marked !== undefined && samePath(marked, path),
      ...faceOf(block.type, isWorded),
    };
    return block.type === "repeat"
      ? {
          ...entry,
          name: numbered(entry.name, block.count),
          count: block.count,
          body: listOf(block.body, path),
        }
      : entry;
  };
  const listOf = (blocks: readonly Block[], list: Path): ProgramEntry[] => {
    const entries: ProgramEntry[] = blocks.map((block, index) => entryOf(block, [...list, index]));
    if (samePath(place.slice(0, -1), list)) {
      entries.splice(place.at(-1) ?? 0, 0, {
        kind: "place",
        key: "place",
        sign: editorSigns.place,
      });
    }
    return entries;
  };
  return listOf(program.blocks, []);
}

// The blocks in the order in which they are read, which is that of their buttons on the page.
function pathsIn(blocks: readonly Block[], list: Path): Path[] {
  return blocks.flatMap((block, index) => {
    const path = [...list, index];
    return block.type === "repeat" ? [path, ...pathsIn(block.body, path)] : [path];
  });
}

// Where the focus goes when the chosen block is removed: to the next one, else to the one before
// (GR-T5). A repeat leaves its content where it stood, so its first block is then the next one.
function focusAfterRemoving({ blocks }: EditorState["program"], chosen: Path) {
  const paths = pathsIn(blocks, []);
  const at = paths.findIndex((path) => samePath(path, chosen));
  const left = paths.length - 1;
  return { block: left === 0 ? undefined : Math.min(at, left - 1) };
}

// The controls of a chosen block are there only while one is chosen (DA-3), and those of a count
// only for a repeat. Whether a control rests is asked of the editor and of nothing else, so a
// control that a rule of the level stands against does not rest: its tap is answered (GR-E9).
function controlRowsOf(
  editor: EditorState,
  level: Level,
  isResting: boolean,
): readonly (readonly EditorControl[])[] {
  const control = (sign: Sign, action: EditorAction): EditorControl => ({
    sign,
    action,
    isOff: isResting || rests(editor, action, level),
  });
  const ofPlace = [
    control(editorSigns.placeBack, { kind: "place-back" }),
    control(editorSigns.placeOn, { kind: "place-on" }),
  ];
  const { program, selected } = editor;
  if (selected === undefined) {
    return [ofPlace];
  }
  const remove = control(editorSigns.remove, { kind: "remove" });
  const rows = [
    [...ofPlace, { ...remove, focusAfter: focusAfterRemoving(program, selected) }],
    [
      control(editorSigns.moveEarlier, { kind: "earlier" }),
      control(editorSigns.moveLater, { kind: "later" }),
      control(editorSigns.moveIn, { kind: "into" }),
      control(editorSigns.moveOut, { kind: "out" }),
    ],
  ];
  if (blockAt(program, selected)?.type !== "repeat") {
    return rows;
  }
  const count = [
    control(editorSigns.fewer, { kind: "fewer" }),
    control(editorSigns.more, { kind: "more" }),
  ];
  return [...rows, count];
}

// The answer to each refusal (GR-E9). "too-deep" is a third repeat inside two, and its answer
// is true there as well. A block that the level does not allow is not in the palette, so no tap
// gives that refusal and nothing answers it.
const refusalTexts: Readonly<Record<Refusal, EditorRefusalText | undefined>> = {
  "too-long": "programFull",
  "nested-repeat": "noRepeatHere",
  "too-deep": "noRepeatHere",
  "block-not-allowed": undefined,
};

function refusalOf(refused: Refusal | undefined, isWorded: boolean): Note | undefined {
  const text = refused === undefined ? undefined : refusalTexts[refused];
  if (text === undefined) {
    return undefined;
  }
  const sign = editorRefusalSigns[text];
  return isWorded ? { sign, text: translations.editorRefusals[text] } : { sign };
}

// The code in each language. Its words are the same in both, on purpose (GR-V3).
const previewOf = (program: Program): Text => ({
  id: previewText(program, "id"),
  en: previewText(program, "en"),
});

function editorOf({ level, editor, refused, board, result, controls }: ReadState): EditorView {
  const isWorded = level.pathway === "builder";
  // Which place is marked is what the result says, and nothing else (GR-F2).
  const mark = result?.mark;
  const refusal = refusalOf(refused, isWorded);
  const isOff = !controls.editor;
  return {
    palette: level.allowedBlocks.map((block) => ({
      key: block,
      action: { kind: "add", block },
      isOff,
      ...faceOf(block, isWorded),
    })),
    program: programOf(
      editor,
      isWorded,
      isOff,
      board.block,
      mark?.kind === "block" ? mark.path : undefined,
    ),
    isEndMarked: mark?.kind === "end",
    controlRows: controlRowsOf(editor, level, isOff),
    counter: { count: countBlocks(editor.program), most: level.maxBlocks },
    ...(refusal === undefined ? {} : { refusal }),
    ...(isWorded ? { preview: previewOf(editor.program) } : {}),
  };
}

// What rests comes from the state and is worked out nowhere else.
function runControlsOf({
  run,
  pauseOrGoOn,
  backToStart,
  skip,
}: PlayControls): readonly RunControl[] {
  return [
    {
      key: "run",
      tap: "run",
      sign: playbackSigns.run,
      isOff: run === "resting",
      isBusy: run === "waiting",
    },
    {
      key: "hold",
      ...(pauseOrGoOn === "go-on"
        ? { tap: "goOn", sign: signs.goOn }
        : { tap: "pause", sign: playbackSigns.pause }),
      isOff: pauseOrGoOn === undefined,
    },
    { key: "back", tap: "backToStart", sign: playbackSigns.backToStart, isOff: !backToStart },
    { key: "skip", tap: "skip", sign: playbackSigns.skip, isOff: !skip },
  ];
}

// What stands for the star of the answer. "none" has nothing, also no room (GR-S2). No count is
// looked at, and nothing is said of a star of another run (GR-S3).
const starSigns: Readonly<Record<ShownResult["star"], Sign | undefined>> = {
  earned: signs.star,
  empty: resultSigns.emptyStar,
  none: undefined,
};

// A success, or the hint of the pathway for this failure (GR-S1, GR-F1). Builder has a sentence
// with it, and then the picture has no name of its own, so that it is not said twice (GR-A8).
function resultOf(pathway: Pathway, { outcome, star }: ShownResult): ResultNote {
  const [sign, text] =
    outcome === "reached_goal"
      ? [resultSigns.success, translations.successTexts.reachedGoal]
      : [hintSigns[`${pathway}_${outcome}`], translations.hintTexts[outcome]];
  const starSign = starSigns[star];
  return {
    sign,
    ...(pathway === "builder" ? { text } : {}),
    ...(starSign === undefined ? {} : { star: starSign }),
  };
}

// "nothing" is the moment before the list is asked for, so it counts as reading.
function waysOnOf(next: NextLevelState): WaysOn {
  return {
    playAgain: resultSigns.playAgain,
    isReadingNext: next.kind === "nothing" || next.kind === "reading",
    ...(next.kind === "found" ? { next: { sign: resultSigns.nextLevel, level: next.level } } : {}),
  };
}

// What stands with the result: a hint stays in view, and a success has its ways on. Where the list
// gives no next level, or cannot be read, that is no error, and the map is the main way (GR-S5).
function endingOf(
  pathway: Pathway,
  result: ShownResult,
  next: NextLevelState,
): Pick<PlayView, "result" | "isHint" | "waysOn" | "isMapMain"> {
  const shown = resultOf(pathway, result);
  if (result.outcome !== "reached_goal") {
    return { result: shown, isHint: true };
  }
  return {
    result: shown,
    waysOn: waysOnOf(next),
    ...(next.kind === "none" ? { isMapMain: true } : {}),
  };
}

const generalFailure: Required<Note> = {
  sign: signs.generalError,
  text: translations.errors.general,
};

// Why the run that was tapped gave nothing to play, for the message area (GR-R4, GR-R5).
const noticeMessages: Readonly<Record<RunNotice, Required<Note>>> = {
  wait: { sign: signs.later, text: translations.errors.rateLimited },
  outdated: {
    sign: levelRefusalSigns.levelChanged,
    text: translations.levelRefusals.levelChanged,
  },
  gone: { sign: levelRefusalSigns.levelGone, text: translations.levelRefusals.levelGone },
  locked: { sign: levelRefusalSigns.levelLocked, text: translations.levelRefusals.levelLocked },
  refused: generalFailure,
  lost: generalFailure,
};

// The same object for the same reason.
export const noticeMessage = (notice: RunNotice): Required<Note> => noticeMessages[notice];

// For both pathways, as for a level that is gone.
const changedLevel: Note = {
  sign: levelRefusalSigns.levelChanged,
  text: translations.levelRefusals.levelChanged,
};

// The number is the one of the level that was tapped, and it is known before the level is read.
// next: what was read of the level that follows, which counts only beside a success.
export function playView(
  state: ViewedState,
  number: number | undefined,
  next: NextLevelState = { kind: "nothing" },
): PlayView {
  const view = {
    isWaiting: false,
    canReadAgain: false,
    ...(number === undefined ? {} : { number }),
  };
  switch (state.kind) {
    // It claims nothing, as the map does. The app opens no level without a tap on the map.
    case "nothing":
      return { isWaiting: false, canReadAgain: false, note: { sign: signs.neutral } };
    case "reading":
      return { ...view, isWaiting: true };
    case "level":
      return {
        ...view,
        board: boardOf(state),
        editor: editorOf(state),
        controls: runControlsOf(state.controls),
        ...(state.result === undefined ? {} : endingOf(state.level.pathway, state.result, next)),
        ...(state.dropped ? { dropped: changedLevel } : {}),
        ...(state.notice === undefined ? {} : { hasNotice: true }),
        // Only a reading can bring a run of this level back (GR-R4).
        canReadAgain: state.notice === "outdated",
      };
    case "not-readable":
      return {
        ...view,
        note: { sign: signs.generalError, text: translations.errors.general },
        canReadAgain: true,
      };
    case "gone":
      return {
        ...view,
        note: {
          sign: levelRefusalSigns.levelGone,
          text: translations.levelRefusals.levelGone,
        },
      };
  }
}
