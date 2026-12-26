// What the choice of a pathway shows for the open profile, and what a tap on it does
// (WR-W1, WR-W3).

import type { Visit } from "../app/navigation.ts";
import type { AppState } from "../app/state.ts";
import { pathwayPictures } from "../art/index.ts";
import { type Language, type Pathway, pathways } from "../keys.ts";
import type { ListReading, ProfileHandle } from "../storage/profiles.ts";
import { pathwayName } from "../text.ts";

// Numerals and no words, so they are the same in every language.
const ages: Readonly<Record<Pathway, string>> = { explorer: "6–9", builder: "9–12" };

export interface PathwayChoice {
  readonly pathway: Pathway;
  readonly picture: string;
  readonly word: string;
  readonly ages: string;
  // The whole name of the control.
  readonly name: string;
  // Whether this profile has opened it last. Neither of them on a first time.
  readonly isLast: boolean;
}

// Both of them, whatever is stored: a last pathway is marked and skips nothing.
export function pathwayChoices(
  profile: ProfileHandle,
  { profiles }: ListReading,
  language: Language,
): PathwayChoice[] {
  const last = profiles.find(({ handle }) => handle === profile)?.pathway;
  return pathways.map((pathway) => {
    const word = pathwayName(pathway, language);
    return {
      pathway,
      picture: pathwayPictures[pathway],
      word,
      ages: ages[pathway],
      name: `${word}, ${ages[pathway]}`,
      isLast: pathway === last,
    };
  });
}

// The tap on one of them. The map comes first and waits for nothing. The save is one that
// nobody asked for, so its end is not looked at: it says nothing when it fails, and over a
// newer list it does nothing (WR-K5).
export function choosePathway(
  { list, place, screens }: Pick<AppState, "list" | "place" | "screens">,
  visit: Visit & { readonly profile: ProfileHandle },
  pathway: Pathway,
): void {
  // A second tap in the same moment was meant for the choice that is gone.
  if (screens.shown() === visit) {
    place.openMap(pathway);
    void list.savePathway(visit.profile, pathway);
  }
}
