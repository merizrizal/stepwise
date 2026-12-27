// The reading of the level for a visit of the play screen (GR-O1, GR-O2, GR-O4, GR-K5, ADR 0005
// §3.6). Each visit reads its level once and begins without one, so it is never given the level
// of a visit before. The child can ask for another reading: after one that failed, and after a
// run that the server refused because the level has a new version.
//
// Only the answer for the visit that is still shown counts. Only that one reaches the kept
// programs, whose question can drop a program. A player whom the server does not know gets a
// marked card also from a late answer (WR-P5, WR-C8). The level is the one of the answer, with
// its version, and not the one of the map.

import type { ApiClient } from "../api/client.ts";
import type { Outcome } from "../api/outcome.ts";
import type { Level } from "../api/play-answers.ts";
import { listenerSet, type ScreenNavigation, type Visit } from "../app/navigation.ts";
import type { OpenPlace } from "../app/state.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import type { KeptPrograms, Opening } from "./kept-programs.ts";

export type LevelReadingState =
  // No play screen of a level is shown.
  | { readonly kind: "nothing" }
  // Also on a visit that has not asked yet. No level is given meanwhile.
  | { readonly kind: "reading" }
  // The level as it was read, with the program to begin with and whether a kept one was dropped
  // because the level has changed (GR-K5). Each reading gives a new object.
  | ({ readonly kind: "level"; readonly level: Level } & Opening)
  // Refused or lost. The child can ask again.
  | { readonly kind: "not-readable" }
  // The server says that it has no such level. Another reading would not help.
  | { readonly kind: "gone" };

export interface LevelReading {
  // For the visit that is shown. The same object until it changes.
  state(): LevelReadingState;
  // To be called when a screen is shown. Reads once for each visit of the play screen, however
  // often it is called.
  readLevel(): void;
  // For a tap of the child only. Reads again after a reading that failed, and after a level that
  // was read, for which a run was refused as outdated. Does nothing while a reading waits, after
  // "gone" and before the first reading of a visit.
  readAgain(): void;
  // Tells that a reading changed the state. A change of the screen is told by the screens. The
  // result takes the listener away.
  onChange(listener: () => void): () => void;
}

export interface LevelReadingParts {
  readonly client: Pick<ApiClient, "readLevel">;
  readonly screens: Pick<ScreenNavigation, "shown">;
  // The level that was tapped. Only its ID is taken, not its version (GR-O2).
  readonly place: Pick<OpenPlace, "level">;
  readonly kept: Pick<KeptPrograms, "opening">;
  // Marks the card of a profile that the server does not know, and moves only a child who has
  // that profile open (WR-P5).
  readonly markUnknown: (profile: ProfileHandle) => void;
}

// A visit of the play screen, its player and the ID of its level.
interface LevelVisit {
  readonly visit: Visit;
  readonly player: ProfileHandle;
  readonly id: string;
}

const nothing: LevelReadingState = { kind: "nothing" };
const reading: LevelReadingState = { kind: "reading" };
const notReadable: LevelReadingState = { kind: "not-readable" };
const gone: LevelReadingState = { kind: "gone" };

// One for each page.
export function levelReading(parts: LevelReadingParts): LevelReading {
  const { client, screens, place, kept, markUnknown } = parts;
  // The last visit that has asked, and what it has. At most one reading of a visit waits at a
  // time, so the only old answers are those of visits before.
  let last: { readonly visit: Visit; readonly state: LevelReadingState } | undefined;
  const listeners = listenerSet();

  function change(visit: Visit, state: LevelReadingState): void {
    last = { visit, state };
    listeners.tell();
  }

  // undefined: no play screen of a level is shown.
  function shownLevel(): LevelVisit | undefined {
    const visit = screens.shown();
    const level = place.level();
    return visit.screen === "level" && level !== undefined
      ? { visit, player: visit.profile, id: level.id }
      : undefined;
  }

  // What an answer for the visit that is shown gives.
  function answered(
    player: ProfileHandle,
    outcome: Exclude<Outcome<Level>, { readonly kind: "not-known" }>,
  ): LevelReadingState {
    if (outcome.kind === "success") {
      // Asked with this answer only, because the question can drop a program.
      return { kind: "level", level: outcome.data, ...kept.opening(player, outcome.data) };
    }
    return outcome.kind === "refused" && outcome.code === "unknown_level" ? gone : notReadable;
  }

  async function read({ visit, player, id }: LevelVisit): Promise<void> {
    change(visit, reading);
    // The call takes no signal, because its late answer can still mark the card (WR-C8).
    const outcome = await client.readLevel(player, id);
    if (outcome.kind === "not-known") {
      markUnknown(player);
    } else if (screens.shown() === visit) {
      change(visit, answered(player, outcome));
    }
  }

  return {
    state() {
      const shown = shownLevel();
      if (shown === undefined) {
        return nothing;
      }
      return last?.visit === shown.visit ? last.state : reading;
    },

    readLevel() {
      const shown = shownLevel();
      if (shown !== undefined && last?.visit !== shown.visit) {
        void read(shown);
      }
    },

    readAgain() {
      const shown = shownLevel();
      if (shown === undefined || last?.visit !== shown.visit) {
        return;
      }
      if (last.state.kind === "level" || last.state.kind === "not-readable") {
        void read(shown);
      }
    },

    onChange: listeners.add,
  };
}
