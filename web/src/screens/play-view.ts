// What the play screen shows for the level of its visit (GR-O1, GR-O3, GR-O4, GR-B1, GR-B4, GR-E1 to
// GR-E3, GR-E5 to GR-E10, GR-K5, GR-T3, GR-T5, GR-V1 to GR-V3).
//
// The board is the level as it was read, and nothing else: its cells row by row from the top, each
// with its ground, and the character on the start. The number is the place of the level in the list
// of the map. The editor holds the blocks of the level, the program from top to bottom with the one
// place where the next block goes, what a tap can do, and for Builder the program as code. Nothing
// here says where a program leads.

import type { Cell, Direction, Level } from "../api/play-answers.ts";
import {
  blockSigns,
  editorRefusalSigns,
  editorSigns,
  levelRefusalSigns,
  type Sign,
  signs,
} from "../art/index.ts";
import {
  type EditorAction,
  type EditorState,
  type Path,
  type Refusal,
  rests,
} from "../play/editor.ts";
import type { PlayedLevel, PlayState } from "../play/play-session.ts";
import { previewText } from "../play/preview.ts";
import { type Block, type BlockType, blockAt, countBlocks, type Program } from "../play/program.ts";
import { type EditorRefusalText, type Text, translations } from "../translations.ts";

// What the view takes of the state of the session.
export type ViewedState =
  | Exclude<PlayState, { readonly kind: "level" }>
  | Pick<PlayedLevel, "kind" | "level" | "dropped" | "editor" | "refused">;

interface BoardCell {
  // The place from the left and from the top, from 0.
  readonly x: number;
  readonly y: number;
  readonly ground: "cell" | "wall" | "start" | "goal";
  // Only on the start.
  readonly character?: Direction;
}

export interface BoardView {
  // The one thing that a screen reader says of the whole board (GR-B4).
  readonly name: Text;
  // The rows from the top, each from the left.
  readonly rows: readonly (readonly BoardCell[])[];
}

// A picture that says something. Without a text the picture has its name.
export interface Note {
  readonly sign: Sign;
  readonly text?: Text;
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
}

export interface PlacedBlock extends BlockFace {
  readonly kind: "block";
  // Which block of the list it is.
  readonly key: string;
  // The tap that chooses it.
  readonly action: EditorAction;
  readonly isChosen: boolean;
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
  // There is nothing to do with it now (GR-E9).
  readonly isOff: boolean;
  // Only where the tap takes the control away: the block that has the focus then, by its place
  // among the buttons of the program. Without a block the focus goes to the palette (GR-T5).
  readonly focusAfter?: { readonly block: number | undefined };
}

export interface EditorView {
  readonly palette: readonly PaletteBlock[];
  readonly program: readonly ProgramEntry[];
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

function cellOf(level: Level, x: number, y: number): BoardCell {
  const cell = { x, y, ground: groundOf(level, x, y) };
  return isAt(level.start, x, y) ? { ...cell, character: level.start.direction } : cell;
}

function boardOf(level: Level): BoardView {
  const { width, height } = level.grid;
  return {
    name: translations.board.name,
    rows: Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => cellOf(level, x, y)),
    ),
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

// The lists of the program as they are drawn. The place stands in one of them.
function programOf(
  { program, place, selected }: EditorState,
  isWorded: boolean,
): readonly ProgramEntry[] {
  const entryOf = (block: Block, path: Path): PlacedBlock => {
    const entry: PlacedBlock = {
      kind: "block",
      key: path.join("."),
      action: { kind: "select", path },
      isChosen: selected !== undefined && samePath(selected, path),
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
function controlRowsOf(editor: EditorState, level: Level): readonly (readonly EditorControl[])[] {
  const control = (sign: Sign, action: EditorAction): EditorControl => ({
    sign,
    action,
    isOff: rests(editor, action, level),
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

function editorOf({
  level,
  editor,
  refused,
}: Extract<ViewedState, { readonly kind: "level" }>): EditorView {
  const isWorded = level.pathway === "builder";
  const refusal = refusalOf(refused, isWorded);
  return {
    palette: level.allowedBlocks.map((block) => ({
      key: block,
      action: { kind: "add", block },
      ...faceOf(block, isWorded),
    })),
    program: programOf(editor, isWorded),
    controlRows: controlRowsOf(editor, level),
    counter: { count: countBlocks(editor.program), most: level.maxBlocks },
    ...(refusal === undefined ? {} : { refusal }),
    ...(isWorded ? { preview: previewOf(editor.program) } : {}),
  };
}

// For both pathways, as for a level that is gone.
const changedLevel: Note = {
  sign: levelRefusalSigns.levelChanged,
  text: translations.levelRefusals.levelChanged,
};

// The number is the one of the level that was tapped, and it is known before the level is read.
export function playView(state: ViewedState, number: number | undefined): PlayView {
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
        board: boardOf(state.level),
        editor: editorOf(state),
        ...(state.dropped ? { dropped: changedLevel } : {}),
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
