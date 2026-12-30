// What the play screen shows for the reading of its level (GR-O1, GR-O3, GR-O4, GR-B1, GR-B4).
//
// The board is the level as it was read, and nothing else: its cells row by row from the top, each
// with its ground, and the character on the start. The number is the place of the level in the list
// of the map. Nothing here says where a program leads.

import type { Cell, Direction, Level } from "../api/play-answers.ts";
import { levelRefusalSigns, type Sign, signs } from "../art/index.ts";
import type { LevelReadingState } from "../play/level-reading.ts";
import { type Text, translations } from "../translations.ts";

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

export interface PlayView {
  readonly isWaiting: boolean;
  // The number of the open level (GR-O3).
  readonly number?: number;
  // What stands in place of the board. Without a text the picture has its name.
  readonly note?: { readonly sign: Sign; readonly text?: Text };
  // Only with a level that was read, and only the one of this visit.
  readonly board?: BoardView;
  readonly canReadAgain: boolean;
}

// A component holds no text, so what it needs beside its words comes from here as well.

// The board is one picture with one name, and its drawings have none of their own.
export const asOnePicture = (name: string) => ({ role: "img", "aria-label": name });
export const noName = "";
// The frame of a screen, which takes the focus.
export const screenFrame = "main";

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

// The number is the one of the level that was tapped, and it is known before the level is read.
export function playView(state: LevelReadingState, number: number | undefined): PlayView {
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
      return { ...view, board: boardOf(state.level) };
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
