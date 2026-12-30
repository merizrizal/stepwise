// Every picture and every group of texts of the app, and whether the owner has approved
// it. On 2026-12-26 the owner approved all 65 pictures and all texts, and checked the
// Indonesian words. A test finds a picture or a group of texts that is not named, and
// prints those that still wait. Nothing in src/ imports it.
//
// An approval is for the picture or the text as it was on that day. Whoever changes one or
// adds a text to a group gives it a "waitsFor" again: no test sees that.

export interface Subject {
  // A file below web/, or a group of translations.ts.
  subject: string;
  // Left out for an approved one.
  waitsFor?: string;
}

// Below src/art/, without the ending. Each file is named, so that a new one is seen.
const drawings = [
  "avatars/dolphin",
  "avatars/elephant",
  "avatars/fox",
  "avatars/frog",
  "avatars/giraffe",
  "avatars/hedgehog",
  "avatars/monkey",
  "avatars/otter",
  "avatars/owl",
  "avatars/panda",
  "avatars/parrot",
  "avatars/penguin",
  "avatars/rabbit",
  "avatars/tiger",
  "avatars/turtle",
  "avatars/whale",
  "cues/1",
  "cues/2",
  "cues/3",
  "cues/4",
  "cues/5",
  "cues/6",
  "icon",
  "neutral",
  "pathways/builder",
  "pathways/explorer",
  "pictures/back",
  "pictures/code-not-working",
  "pictures/confirm",
  "pictures/cue",
  "pictures/damaged-data",
  "pictures/delete-player",
  "pictures/enter-code",
  "pictures/erase",
  "pictures/full",
  "pictures/general-error",
  "pictures/go-on",
  "pictures/home",
  "pictures/languages",
  "pictures/later",
  "pictures/level-current",
  "pictures/level-locked",
  "pictures/level-solved",
  "pictures/new-player",
  "pictures/no-code",
  "pictures/no-levels",
  "pictures/no-storage",
  "pictures/not-deleted",
  "pictures/not-found",
  "pictures/not-known",
  "pictures/not-removed",
  "pictures/not-saved",
  "pictures/old-code-ends",
  "pictures/play",
  "pictures/progress-lost",
  "pictures/reload",
  "pictures/remove-card",
  "pictures/send",
  "pictures/settings",
  "pictures/show-code",
  "pictures/star",
  "pictures/try-again",
  "pictures/waiting",
  "pictures/works-once",
  "pictures/write-down",
];

export const listedPictures: readonly Subject[] = [
  ...drawings.map((name) => ({ subject: `src/art/${name}.svg` })),
  { subject: "src/art/pictures/level-changed.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/pictures/level-gone.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/cell.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/character-east.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/character-north.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/character-south.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/character-west.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/goal.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/start.svg", waitsFor: "the owner's approval" },
  { subject: "src/art/board/wall.svg", waitsFor: "the owner's approval" },
];

// A group stands for all of its texts.
export const listedWords: readonly Subject[] = [
  { subject: "nicknames" },
  { subject: "avatars" },
  { subject: "pathways" },
  { subject: "neutral" },
  { subject: "languages" },
  { subject: "errors" },
  { subject: "levelRefusals", waitsFor: "the owner's approval and check of the Indonesian words" },
  {
    subject: "levelRefusalPictures",
    waitsFor: "the owner's approval and check of the Indonesian words",
  },
  { subject: "previewWords", waitsFor: "the owner's approval" },
  { subject: "board", waitsFor: "the owner's approval and check of the Indonesian words" },
  { subject: "cards" },
  { subject: "deletion" },
  { subject: "explanations" },
  { subject: "map" },
  { subject: "settings" },
  { subject: "codes" },
  { subject: "pictures" },
];
