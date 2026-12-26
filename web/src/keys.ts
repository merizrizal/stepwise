// The fixed keys that the app and the server share. The server stores nickname
// and avatar keys and never renames or removes one, so none is renamed here
// either. A test compares both lists with internal/store/keys.go.

export const nicknameKeys = [
  "sunny",
  "brave",
  "clever",
  "swift",
  "happy",
  "bright",
  "jolly",
  "curious",
  "gentle",
  "lucky",
  "speedy",
  "sparkly",
  "calm",
  "bold",
  "merry",
  "cheerful",
  "daring",
  "friendly",
  "playful",
  "quick",
  "snappy",
  "witty",
  "zippy",
  "kind",
  "mellow",
  "noble",
  "peppy",
  "plucky",
  "radiant",
  "sturdy",
  "cosmic",
  "mighty",
] as const;

export const avatarKeys = [
  "fox",
  "owl",
  "otter",
  "panda",
  "rabbit",
  "turtle",
  "dolphin",
  "penguin",
  "tiger",
  "elephant",
  "giraffe",
  "monkey",
  "hedgehog",
  "frog",
  "whale",
  "parrot",
] as const;

export const languages = ["id", "en"] as const;

export const pathways = ["explorer", "builder"] as const;

export type NicknameKey = (typeof nicknameKeys)[number];
export type AvatarKey = (typeof avatarKeys)[number];
export type Language = (typeof languages)[number];
export type Pathway = (typeof pathways)[number];
