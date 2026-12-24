// Every picture and word that is a placeholder or waits for approval. A test
// prints this list and finds a picture or a group of texts that is not named.
// Nothing in src/ imports it.

export interface Placeholder {
  // A file below web/, or a group of translations.ts.
  subject: string;
  waitsFor: string;
}

export const placeholderPictures: readonly Placeholder[] = [
  { subject: "src/art/icon.svg", waitsFor: "the final drawing and the owner's approval" },
];

const draftWords = "the owner's approval and a check of the Indonesian words";

// A group stands for all of its texts, also for one that is added later.
export const placeholderWords: readonly Placeholder[] = [
  { subject: "nicknames", waitsFor: draftWords },
  { subject: "avatars", waitsFor: draftWords },
  { subject: "pathways", waitsFor: draftWords },
  { subject: "neutral", waitsFor: draftWords },
  { subject: "errors", waitsFor: draftWords },
];
