// The reading of the level that follows a solved one (GR-S4, GR-S5, GR-C3, ADR 0005 §3.9). Each
// success reads the list of its pathway once. The next level is the entry behind the solved one
// in that list, found by the ID of the solved level, and only if the server does not say that it
// is locked. Nothing here works out an order or an unlock (INV-1): no position is counted with,
// and the list of the map is not used.
//
// The caller says when the result of a success is shown and when that success is taken away.
// Only the answer for a success that is still there counts, on the visit that is still shown. A
// player whom the server does not know gets a marked card also from a late answer (WR-P5,
// WR-C8).

import type { ApiClient } from "../api/client.ts";
import type { LevelList, Outcome } from "../api/outcome.ts";
import type { Level } from "../api/play-answers.ts";
import { listenerSet, type ScreenNavigation, type Visit } from "../app/navigation.ts";
import type { OpenLevel } from "../app/state.ts";
import type { ProfileHandle } from "../storage/profiles.ts";

export type NextLevelState =
  // There is no success on the shown visit: none was told, or it was taken away.
  | { readonly kind: "nothing" }
  | { readonly kind: "reading" }
  // The next entry of the list with the pathway, as a level is opened.
  | { readonly kind: "found"; readonly level: OpenLevel }
  // After the last level, before a locked one, for a solved level that the list does not hold
  // and for a list that could not be read. That is no error: the level is solved (GR-S5).
  | { readonly kind: "none" };

export interface NextLevel {
  // For the visit that is shown. The same object until it changes.
  state(): NextLevelState;
  // To be called when the result of a success is shown, and harmless to call again. success
  // stands for that one success: a caller gives the same object when the same answer is played
  // again, and another one for each run. solved is the level that was run.
  readNext(success: object, solved: Pick<Level, "id" | "pathway">): void;
  // To be called when the success is taken away: at the first change of the program, at a new
  // run and at "play again". A repeated playback only hides the result and takes nothing away.
  takeAway(): void;
  // Tells that a reading or takeAway() changed the state. A change of the screen is told by the
  // screens. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

export interface NextLevelParts {
  readonly client: Pick<ApiClient, "readLevels">;
  readonly screens: Pick<ScreenNavigation, "shown">;
  // Marks the card of a profile that the server does not know, and moves only a child who has
  // that profile open (WR-P5).
  readonly markUnknown: (profile: ProfileHandle) => void;
}

const nothing: NextLevelState = { kind: "nothing" };
const reading: NextLevelState = { kind: "reading" };
const none: NextLevelState = { kind: "none" };

// What the answer gives for the level with this ID.
function answered(
  solved: string,
  outcome: Exclude<Outcome<LevelList>, { readonly kind: "not-known" }>,
): NextLevelState {
  if (outcome.kind !== "success") {
    return none;
  }
  const { pathway, levels } = outcome.data;
  const at = levels.findIndex((one) => one.id === solved);
  const next = at < 0 ? undefined : levels[at + 1];
  if (next === undefined || next.state === "locked") {
    return none;
  }
  const { id, version, position } = next;
  return { kind: "found", level: { id, version, position, pathway } };
}

// One for each page.
export function nextLevel({ client, screens, markUnknown }: NextLevelParts): NextLevel {
  // Every success that has been read for, also one that was taken away.
  const readFor = new WeakSet<object>();
  // The reading for the success that is there, and the visit that showed it.
  let last: { readonly visit: Visit; readonly state: NextLevelState } | undefined;
  const listeners = listenerSet();

  function change(next: typeof last): void {
    last = next;
    listeners.tell();
  }

  async function read(
    visit: Visit,
    player: ProfileHandle,
    { id, pathway }: Pick<Level, "id" | "pathway">,
  ): Promise<void> {
    const asked = { visit, state: reading };
    change(asked);
    // The call takes no signal, because its late answer can still mark the card (WR-C8).
    const outcome = await client.readLevels(player, pathway);
    if (outcome.kind === "not-known") {
      markUnknown(player);
    } else if (last === asked && screens.shown() === visit) {
      // Another object in last means: this success was taken away, or a later one was told.
      change({ visit, state: answered(id, outcome) });
    }
  }

  return {
    state: () => (last?.visit === screens.shown() ? last.state : nothing),

    readNext(success, solved) {
      const visit = screens.shown();
      if (visit.screen === "level" && !readFor.has(success)) {
        readFor.add(success);
        void read(visit, visit.profile, solved);
      }
    },

    takeAway() {
      // What is left of an earlier visit is never shown again.
      if (last?.visit === screens.shown()) {
        change(undefined);
      }
    },

    onChange: listeners.add,
  };
}
