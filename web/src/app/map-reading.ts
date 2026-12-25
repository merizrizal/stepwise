// The reading of the level map (WR-M5). Every stay on the map reads the list of the server
// once, begins without one, and gets no other list than its own. So an old list is never
// shown, and neither is one of another pathway or another child.
//
// Nothing here looks into the list: what it says is shown as it came (INV-1).

import type { ApiClient } from "../api/client.ts";
import type { LevelList } from "../api/outcome.ts";
import type { ProfileCards } from "./cards.ts";
import { listenerSet, type ScreenNavigation, type Visit } from "./navigation.ts";
import type { OpenPlace } from "./state.ts";

export type MapState =
  // No map is shown, or one without a pathway, for which there is nothing to read.
  | { readonly kind: "nothing" }
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly list: LevelList }
  // Refused or lost. Only the child begins another try, by opening the map again.
  | { readonly kind: "failed" };

export interface MapReading {
  // For the visit that is shown. The same object until it changes.
  state(): MapState;
  // To be called when a screen is shown. Reads once for each visit of the map, however
  // often it is called.
  readMap(): void;
  // Tells that the state of a visit changed. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

export interface MapParts {
  readonly client: Pick<ApiClient, "readLevels">;
  readonly screens: Pick<ScreenNavigation, "shown">;
  // The pathway that the child has chosen now. The stored one can be older.
  readonly place: Pick<OpenPlace, "pathway">;
  readonly cards: Pick<ProfileCards, "markUnknown">;
}

const nothing: MapState = { kind: "nothing" };
const reading: MapState = { kind: "reading" };
const failed: MapState = { kind: "failed" };

// One for each page.
export function mapReading({ client, screens, place, cards }: MapParts): MapReading {
  let last: { readonly visit: Visit; readonly state: MapState } | undefined;
  const listeners = listenerSet();

  function change(visit: Visit, state: MapState): void {
    last = { visit, state };
    listeners.tell();
  }

  return {
    state: () => (last?.visit === screens.shown() ? last.state : nothing),

    async readMap() {
      const visit = screens.shown();
      const pathway = place.pathway();
      if (visit.screen !== "map" || pathway === undefined || last?.visit === visit) {
        return;
      }
      change(visit, reading);
      // It is not ended when the child leaves, because its answer can still mark the card
      // (WR-C8).
      const outcome = await client.readLevels(visit.profile, pathway);
      if (outcome.kind === "not-known") {
        cards.markUnknown(visit.profile);
      } else if (last?.visit === visit) {
        change(visit, outcome.kind === "success" ? { kind: "read", list: outcome.data } : failed);
      }
    },

    onChange: listeners.add,
  };
}
