// The language that was last used on this device (ADR 0004 §3.7). The stored
// text is the language itself, "id" or "en".

import { type Language, languages } from "../keys.ts";

export const languageKey = "stepwise.language";

// Bahasa Indonesia is used when nothing usable is stored (WR-L3). The language
// of the browser or the system is not asked for.
export function readLanguage(text: string | null): Language {
  return languages.find((language) => language === text) ?? "id";
}
