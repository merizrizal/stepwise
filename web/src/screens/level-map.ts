// What the level map shows for the list of the server, and what the taps on it do (WR-M).
//
// Everything about a level comes from its own entry in that list. Nothing here looks at
// another level, at how many there are or at the place in the list (INV-1).

import type { LevelState, ListedLevel } from "../api/outcome.ts";
import type { MapState } from "../app/map-reading.ts";
import type { Visit } from "../app/navigation.ts";
import type { AppState, Message } from "../app/state.ts";
import { type Sign, signs } from "../art/index.ts";
import type { Language, Pathway } from "../keys.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { type Text, translations } from "../translations.ts";

type MapVisit = Visit & { readonly profile: ProfileHandle };

export interface MapView {
  readonly isWaiting: boolean;
  // What stands in place of the levels. Without a text the picture has its name.
  readonly note?: { readonly sign: Sign; readonly text?: Text };
  // In the order of the server.
  readonly levels: readonly ListedLevel[];
  readonly canReadAgain: boolean;
}

const noLevels: readonly ListedLevel[] = [];

export function mapView(state: MapState): MapView {
  switch (state.kind) {
    // It claims nothing. The app opens no map without a pathway.
    case "nothing":
      return {
        isWaiting: false,
        note: { sign: signs.neutral },
        levels: noLevels,
        canReadAgain: false,
      };
    case "reading":
      return { isWaiting: true, levels: noLevels, canReadAgain: false };
    case "failed":
      return {
        isWaiting: false,
        note: { sign: signs.generalError, text: translations.errors.general },
        levels: noLevels,
        canReadAgain: true,
      };
    case "read": {
      const { levels } = state.list;
      const view = { isWaiting: false, levels, canReadAgain: false };
      return levels.length > 0
        ? view
        : { ...view, note: { sign: signs.noLevels, text: signs.noLevels.name } };
    }
  }
}

// Told apart by their shapes (WR-M2).
const stateSigns: Readonly<Record<LevelState, Sign>> = {
  solved: signs.levelSolved,
  current: signs.levelCurrent,
  locked: signs.levelLocked,
};

export interface LevelFace {
  readonly picture: string;
  // Undefined without a star. Then nothing is in its place, because the list does not say
  // whether the level has one to earn (WR-M3).
  readonly star: string | undefined;
  // The whole name of the control, for example "Level selesai, 3, Bintang".
  readonly name: string;
}

export function levelFace({ state, position, star }: ListedLevel, language: Language): LevelFace {
  const { picture, name } = stateSigns[state];
  return {
    picture,
    star: star ? signs.star.picture : undefined,
    name: [name[language], position, ...(star ? [signs.star.name[language]] : [])].join(", "),
  };
}

const isLocked: Message = { sign: signs.levelLocked, text: translations.map.locked };

type TapApp = Pick<AppState, "messages" | "place" | "screens">;

// The tap on a level. A locked one opens nothing and says so (WR-M6). Every other one goes
// to the play screen by this one call, with the pathway that the map was read for.
export function tapLevel(
  { messages, place, screens }: TapApp,
  visit: MapVisit,
  { id, version, position, state }: ListedLevel,
): void {
  const pathway = place.pathway();
  // A second tap in the same moment was meant for the map that is gone.
  if (screens.shown() !== visit || pathway === undefined) {
    return;
  }
  if (state === "locked") {
    messages.show(visit, isLocked);
  } else {
    place.openLevel({ id, version, position, pathway });
  }
}

// Another try after a reading that failed. It is a new visit of the same map, which reads
// as every visit does.
export function readMapAgain({ place, screens }: TapApp, visit: MapVisit): void {
  const pathway: Pathway | undefined = place.pathway();
  if (screens.shown() === visit && pathway !== undefined) {
    place.openMap(pathway);
  }
}

export function openSettings({ screens }: Pick<AppState, "screens">, visit: MapVisit): void {
  if (screens.shown() === visit) {
    screens.open("settings", visit.profile);
  }
}
