// Looks up the words for keys. A nickname or avatar key comes from the server
// and can be newer than this app; such a key gives a neutral word.

import type { Language, Pathway } from "./keys.ts";
import { type Text, translations } from "./translations.ts";

// Asks for an own member, because a plain look-up of a key such as
// "constructor" would find something that is not a text.
function ownText(texts: Record<string, Text>, key: string): Text | undefined {
  return Object.hasOwn(texts, key) ? texts[key] : undefined;
}

export function nicknameWord(key: string, language: Language): string {
  return (ownText(translations.nicknames, key) ?? translations.neutral.nickname)[language];
}

export function avatarName(key: string, language: Language): string {
  return (ownText(translations.avatars, key) ?? translations.neutral.avatar)[language];
}

export function pathwayName(pathway: Pathway, language: Language): string {
  return translations.pathways[pathway][language];
}
