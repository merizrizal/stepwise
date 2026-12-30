// The pictures of the app: for each key the address of its bundled file (ADR 0004 §3.3).
//
// Each address is written out in full, because only then does the build find the file and
// give it a hashed name. A misspelt address is no error for the type check or the build,
// so a test opens every file. An import of the files would work in the build only, and
// Node could not run a module that uses this one.
//
// The names of the pictures, in both languages, are in translations.ts.

import type { Direction } from "../api/play-answers.ts";
import type { AvatarKey, Pathway } from "../keys.ts";
import {
  type LevelRefusalPictureName,
  type LevelRefusalText,
  type PictureName,
  type Text,
  translations,
} from "../translations.ts";

// A key without a picture is a type error, here and in the next two lists.
export const avatarPictures: Readonly<Record<AvatarKey, string>> = {
  fox: new URL("./avatars/fox.svg", import.meta.url).href,
  owl: new URL("./avatars/owl.svg", import.meta.url).href,
  otter: new URL("./avatars/otter.svg", import.meta.url).href,
  panda: new URL("./avatars/panda.svg", import.meta.url).href,
  rabbit: new URL("./avatars/rabbit.svg", import.meta.url).href,
  turtle: new URL("./avatars/turtle.svg", import.meta.url).href,
  dolphin: new URL("./avatars/dolphin.svg", import.meta.url).href,
  penguin: new URL("./avatars/penguin.svg", import.meta.url).href,
  tiger: new URL("./avatars/tiger.svg", import.meta.url).href,
  elephant: new URL("./avatars/elephant.svg", import.meta.url).href,
  giraffe: new URL("./avatars/giraffe.svg", import.meta.url).href,
  monkey: new URL("./avatars/monkey.svg", import.meta.url).href,
  hedgehog: new URL("./avatars/hedgehog.svg", import.meta.url).href,
  frog: new URL("./avatars/frog.svg", import.meta.url).href,
  whale: new URL("./avatars/whale.svg", import.meta.url).href,
  parrot: new URL("./avatars/parrot.svg", import.meta.url).href,
};

export const pathwayPictures: Readonly<Record<Pathway, string>> = {
  explorer: new URL("./pathways/explorer.svg", import.meta.url).href,
  builder: new URL("./pathways/builder.svg", import.meta.url).href,
};

export const pictures: Readonly<Record<PictureName, string>> = {
  play: new URL("./pictures/play.svg", import.meta.url).href,
  newPlayer: new URL("./pictures/new-player.svg", import.meta.url).href,
  home: new URL("./pictures/home.svg", import.meta.url).href,
  back: new URL("./pictures/back.svg", import.meta.url).href,
  settings: new URL("./pictures/settings.svg", import.meta.url).href,
  languages: new URL("./pictures/languages.svg", import.meta.url).href,
  showCode: new URL("./pictures/show-code.svg", import.meta.url).href,
  enterCode: new URL("./pictures/enter-code.svg", import.meta.url).href,
  send: new URL("./pictures/send.svg", import.meta.url).href,
  erase: new URL("./pictures/erase.svg", import.meta.url).href,
  deletePlayer: new URL("./pictures/delete-player.svg", import.meta.url).href,
  removeCard: new URL("./pictures/remove-card.svg", import.meta.url).href,
  confirm: new URL("./pictures/confirm.svg", import.meta.url).href,
  tryAgain: new URL("./pictures/try-again.svg", import.meta.url).href,
  reload: new URL("./pictures/reload.svg", import.meta.url).href,
  goOn: new URL("./pictures/go-on.svg", import.meta.url).href,
  waiting: new URL("./pictures/waiting.svg", import.meta.url).href,
  later: new URL("./pictures/later.svg", import.meta.url).href,
  full: new URL("./pictures/full.svg", import.meta.url).href,
  noStorage: new URL("./pictures/no-storage.svg", import.meta.url).href,
  notSaved: new URL("./pictures/not-saved.svg", import.meta.url).href,
  damagedData: new URL("./pictures/damaged-data.svg", import.meta.url).href,
  notFound: new URL("./pictures/not-found.svg", import.meta.url).href,
  notRemoved: new URL("./pictures/not-removed.svg", import.meta.url).href,
  notDeleted: new URL("./pictures/not-deleted.svg", import.meta.url).href,
  progressLost: new URL("./pictures/progress-lost.svg", import.meta.url).href,
  codeNotWorking: new URL("./pictures/code-not-working.svg", import.meta.url).href,
  notKnown: new URL("./pictures/not-known.svg", import.meta.url).href,
  oldCodeEnds: new URL("./pictures/old-code-ends.svg", import.meta.url).href,
  noCode: new URL("./pictures/no-code.svg", import.meta.url).href,
  writeDown: new URL("./pictures/write-down.svg", import.meta.url).href,
  worksOnce: new URL("./pictures/works-once.svg", import.meta.url).href,
  noLevels: new URL("./pictures/no-levels.svg", import.meta.url).href,
  generalError: new URL("./pictures/general-error.svg", import.meta.url).href,
  levelSolved: new URL("./pictures/level-solved.svg", import.meta.url).href,
  levelCurrent: new URL("./pictures/level-current.svg", import.meta.url).href,
  levelLocked: new URL("./pictures/level-locked.svg", import.meta.url).href,
  star: new URL("./pictures/star.svg", import.meta.url).href,
  cue: new URL("./pictures/cue.svg", import.meta.url).href,
};

// The drawings made for a refused level. Their names have a group of their own in
// translations.ts.
export const levelRefusalPictures: Readonly<Record<LevelRefusalPictureName, string>> = {
  levelGone: new URL("./pictures/level-gone.svg", import.meta.url).href,
  levelChanged: new URL("./pictures/level-changed.svg", import.meta.url).href,
};

// The drawings of the board. One of these fills each cell, and the character is drawn above
// it, also above the start and the goal. None has a name of its own, because the board has
// one name for all of it (GR-B4).
export const groundPictures: Readonly<Record<"cell" | "wall" | "start" | "goal", string>> = {
  cell: new URL("./board/cell.svg", import.meta.url).href,
  wall: new URL("./board/wall.svg", import.meta.url).href,
  start: new URL("./board/start.svg", import.meta.url).href,
  goal: new URL("./board/goal.svg", import.meta.url).href,
};

// Where the character looks is told by its shape, so that it is also seen in grey (GR-B2).
export const characterPictures: Readonly<Record<Direction, string>> = {
  north: new URL("./board/character-north.svg", import.meta.url).href,
  east: new URL("./board/character-east.svg", import.meta.url).href,
  south: new URL("./board/character-south.svg", import.meta.url).href,
  west: new URL("./board/character-west.svg", import.meta.url).href,
};

// For a profile that cannot be read now, and for an avatar key that this version does not
// know (WR-P4, WR-P6).
export const neutralPicture = new URL("./neutral.svg", import.meta.url).href;

// The key comes from the server. Asks for an own member, because a plain look-up of a key
// such as "constructor" would find something that is not an address.
export function avatarPicture(key: string): string {
  const known: Readonly<Record<string, string>> = avatarPictures;
  return (Object.hasOwn(known, key) ? known[key] : undefined) ?? neutralPicture;
}

// The tiles with one dot and more, in this order.
const dottedTiles: readonly string[] = [
  new URL("./cues/1.svg", import.meta.url).href,
  new URL("./cues/2.svg", import.meta.url).href,
  new URL("./cues/3.svg", import.meta.url).href,
  new URL("./cues/4.svg", import.meta.url).href,
  new URL("./cues/5.svg", import.meta.url).href,
  new URL("./cues/6.svg", import.meta.url).href,
];

export interface Cue {
  readonly picture: string;
  // To be written on the picture, which is an empty tile then.
  readonly numeral?: string;
}

// The second sign of a profile (WR-P2): as many dots as its mark says. A mark has no upper
// bound, so a higher one is written as a number. Two marks never give the same cue.
export function cueOf(mark: number): Cue {
  const picture = dottedTiles[mark - 1];
  return picture === undefined ? { picture: pictures.cue, numeral: String(mark) } : { picture };
}

// A picture together with its name.
export interface Sign {
  readonly picture: string;
  readonly name: Text;
}

const signOf = (name: PictureName): Sign => ({
  picture: pictures[name],
  name: translations.pictures[name],
});

// For the components, which can name a member of this list but may hold no text, not even
// the name of a picture.
export const signs = {
  ...(Object.fromEntries(
    Object.keys(pictures).map((name) => [name, signOf(name as PictureName)]),
  ) as Record<PictureName, Sign>),
  neutral: { picture: neutralPicture, name: translations.neutral.avatar },
} as const satisfies Readonly<Record<string, Sign>>;

const refusalSignOf = (name: LevelRefusalPictureName): Sign => ({
  picture: levelRefusalPictures[name],
  name: translations.levelRefusalPictures[name],
});

// The sign beside each text of a refused level, by the name of the text (GR-C4).
export const levelRefusalSigns: Readonly<Record<LevelRefusalText, Sign>> = {
  levelGone: refusalSignOf("levelGone"),
  levelLocked: signs.levelLocked,
  levelChanged: refusalSignOf("levelChanged"),
};

// The cue with its name, for example "Tanda 3".
export function cueSign(mark: number): Sign & Cue {
  const { id, en } = translations.pictures.cue;
  return { ...cueOf(mark), name: { id: `${id} ${mark}`, en: `${en} ${mark}` } };
}
