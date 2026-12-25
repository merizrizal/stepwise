// Every picture and every group of texts of the app. Each one waits for the owner's
// approval, and none of them is approved. A test prints this list and finds a picture
// or a group of texts that is not named. Nothing in src/ imports it.

export interface Waiting {
  // A file below web/, or a group of translations.ts.
  subject: string;
  waitsFor: string;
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

export const waitingPictures: readonly Waiting[] = drawings.map((name) => ({
  subject: `src/art/${name}.svg`,
  waitsFor: "the owner's approval",
}));

const wordsWaitFor = "the owner's approval and a check of the Indonesian words";

// A group stands for all of its texts, also for one that is added later.
export const waitingWords: readonly Waiting[] = [
  { subject: "nicknames", waitsFor: wordsWaitFor },
  { subject: "avatars", waitsFor: wordsWaitFor },
  { subject: "pathways", waitsFor: wordsWaitFor },
  { subject: "neutral", waitsFor: wordsWaitFor },
  { subject: "languages", waitsFor: wordsWaitFor },
  { subject: "errors", waitsFor: wordsWaitFor },
  { subject: "cards", waitsFor: wordsWaitFor },
  { subject: "deletion", waitsFor: wordsWaitFor },
  { subject: "explanations", waitsFor: wordsWaitFor },
  { subject: "map", waitsFor: wordsWaitFor },
  { subject: "settings", waitsFor: wordsWaitFor },
  { subject: "codes", waitsFor: wordsWaitFor },
  { subject: "pictures", waitsFor: wordsWaitFor },
];
