// Every picture and word that is a placeholder or waits for approval. A test
// prints this list and finds a picture or a group of texts that is not named.
// Nothing in src/ imports it.

export interface Placeholder {
  // A file below web/, or a group of translations.ts.
  subject: string;
  waitsFor: string;
}

// Below src/art/, without the ending. Each file is named, so that a new one is seen.
const drafts = [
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

export const placeholderPictures: readonly Placeholder[] = drafts.map((name) => ({
  subject: `src/art/${name}.svg`,
  waitsFor: "the final drawing and the owner's approval",
}));

const draftWords = "the owner's approval and a check of the Indonesian words";

// A group stands for all of its texts, also for one that is added later.
export const placeholderWords: readonly Placeholder[] = [
  { subject: "nicknames", waitsFor: draftWords },
  { subject: "avatars", waitsFor: draftWords },
  { subject: "pathways", waitsFor: draftWords },
  { subject: "neutral", waitsFor: draftWords },
  { subject: "languages", waitsFor: draftWords },
  { subject: "errors", waitsFor: draftWords },
  { subject: "cards", waitsFor: draftWords },
  { subject: "explanations", waitsFor: draftWords },
  { subject: "map", waitsFor: draftWords },
  { subject: "settings", waitsFor: draftWords },
  { subject: "codes", waitsFor: draftWords },
  { subject: "pictures", waitsFor: draftWords },
];
