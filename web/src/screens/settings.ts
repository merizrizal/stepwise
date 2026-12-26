// What the settings of a player show, and what the taps on them do (WR-T1, WR-L6).
//
// The only call that begins here is another try to save the language. The other three taps
// open a screen and send nothing.

import type { Visit } from "../app/navigation.ts";
import type { AppState } from "../app/state.ts";
import { type Sign, signs } from "../art/index.ts";
import type { Pathway } from "../keys.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { type Text, translations } from "../translations.ts";
import { openCodeEntry } from "./start.ts";

export type SettingsVisit = Visit & { readonly profile: ProfileHandle };

type TapApp = Pick<AppState, "screens">;

// Whether the words stand beside the pictures: for Builder. For Explorer, and as long as no
// pathway is known, the pictures have to do alone (WR-A1, WR-A2). A screen reader gets the
// names in both.
export function hasWords(pathway: Pathway | undefined): boolean {
  return pathway === "builder";
}

// It speaks of the language alone, so that nobody takes the player for lost.
export const languageNotSaved: { readonly signs: readonly Sign[]; readonly text: Text } = {
  signs: [signs.languages, signs.notSaved],
  text: translations.settings.languageNotSaved,
};

// A second tap in the same moment was meant for the settings that are gone.
const isShown = ({ screens }: TapApp, visit: SettingsVisit) => screens.shown() === visit;

export function openShowCode(app: TapApp, visit: SettingsVisit): void {
  if (isShown(app, visit)) {
    app.screens.open("show-code", visit.profile);
  }
}

// The profile stays open, so the way back leads here.
export function openCodeEntryFrom(
  app: TapApp & Pick<AppState, "list">,
  visit: SettingsVisit,
): void {
  if (isShown(app, visit)) {
    openCodeEntry(app);
  }
}

// Opens the question. Nothing is deleted by it.
export function openDeletion(app: TapApp, visit: SettingsVisit): void {
  if (isShown(app, visit)) {
    app.screens.open("deletion", visit.profile);
  }
}

export function saveLanguageAgain(
  app: Pick<AppState, "languages" | "screens">,
  visit: SettingsVisit,
): void {
  if (isShown(app, visit)) {
    app.languages.saveAgain();
  }
}
