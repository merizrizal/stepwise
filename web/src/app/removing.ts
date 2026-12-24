// The two actions that take a profile out of this browser (WR-K6): its deletion, and the
// removal of a card whose profile the server does not know. Nothing else in the app
// removes an ID.
//
// Each of them is one tap on a question of its own. Opening a question is only a change
// of the screen, so this module does nothing before that tap.

import type { ApiClient } from "../api/client.ts";
import type { Lost, Refused } from "../api/outcome.ts";
import type { ProfileHandle, ProfileList, WriteResult } from "../storage/profiles.ts";
import type { ProfileCards } from "./cards.ts";
import type { LanguageSaving } from "./language-saving.ts";
import type { ProfileScreen, ScreenNavigation } from "./navigation.ts";
import { type Asker, ownership, type RunningActions } from "./ownership.ts";
import type { RecoveryCodes } from "./recovery-code.ts";

// One name for all of them among the running actions, for the profile.
export type RemovingAction = "removing";

// Why nothing was sent and nothing was changed.
export type NotBegunReason =
  // One of these actions runs already for this profile.
  | "running"
  // The question is not on the screen.
  | "no-question"
  // The card has no mark, or no longer.
  | "not-marked"
  // The child is asked for a reload, or goes on by goOnWithNewerData() of the list and
  // then confirms again.
  | "newer-data";

export type RemovingResult =
  | { readonly kind: "not-begun"; readonly reason: NotBegunReason }
  // Only after a deletion. The ID stays: the profile is not deleted yet.
  | Refused
  // Only after a deletion. The ID stays: it is not known whether the profile is deleted.
  | Lost
  // The ID is in the list and in the copies no more.
  | { readonly kind: "removed" }
  // The profile is gone, but its ID could not be taken out here. The card says so and
  // offers removeAgain() (WR-T6).
  | { readonly kind: "not-removed"; readonly reason: Exclude<WriteResult, "written"> };

export interface RemovingEnd {
  readonly result: RemovingResult;
  // Whether the screen of the tap is still shown, so that it may show the result.
  readonly here: boolean;
}

// None of them rejects.
export interface ProfileRemoving {
  // The confirming tap on the screen "deletion", for the profile that is open.
  confirmDeletion(): Promise<RemovingEnd>;
  // The confirming tap on the screen "card-removal". Sends nothing.
  confirmCardRemoval(): Promise<RemovingEnd>;
  // Another try for a card with the state "not-removed". The removal was confirmed
  // before, so there is no second question. Sends nothing.
  removeAgain(profile: ProfileHandle): Promise<RemovingEnd>;
}

export interface RemovingParts {
  readonly client: Pick<ApiClient, "deleteProfile">;
  readonly list: Pick<ProfileList, "read" | "remove">;
  readonly screens: Pick<ScreenNavigation, "shown" | "open">;
  readonly actions: Pick<RunningActions<RemovingAction>, "run">;
  readonly cards: Pick<ProfileCards, "stateOf" | "markNotRemoved" | "forget">;
  readonly languages: Pick<LanguageSaving, "forget">;
  readonly codes: Pick<RecoveryCodes, "forget">;
}

const notBegun = (reason: NotBegunReason): RemovingResult => ({ kind: "not-begun", reason });

// One for each page.
export function profileRemoving(parts: RemovingParts): ProfileRemoving {
  const { client, list, screens, actions, cards, languages, codes } = parts;

  // The handle decides which entry goes, wherever it is in the list by now.
  async function takeOut(profile: ProfileHandle): Promise<RemovingResult> {
    const end = await list.remove(profile);
    if (end !== "written") {
      cards.markNotRemoved(profile);
    }
    // Whichever screen of this profile is open. Nobody else is moved (WR-C8).
    if (screens.shown().profile === profile) {
      screens.open("start");
    }
    if (end !== "written") {
      return { kind: "not-removed", reason: end };
    }
    // After the change of the screen, which may show the looks of the profile until then.
    languages.forget(profile);
    codes.forget(profile);
    cards.forget(profile);
    return { kind: "removed" };
  }

  async function begin(
    profile: ProfileHandle,
    work: () => Promise<RemovingResult>,
  ): Promise<RemovingEnd> {
    const asker: Asker = { visit: screens.shown().number, whom: profile };
    const run = await actions.run("removing", profile, async () =>
      // Before a call, because the ID could not be taken out after it (WR-K5).
      list.read().state === "newer" ? notBegun("newer-data") : work(),
    );
    return {
      result: run.ran ? run.value : notBegun("running"),
      here: ownership(asker, screens.shown()) === "same-screen",
    };
  }

  // The profile of the question, or undefined when another screen is shown.
  function asked(question: ProfileScreen): ProfileHandle | undefined {
    const { screen, profile } = screens.shown();
    return screen === question ? profile : undefined;
  }

  const noQuestion: RemovingEnd = { result: notBegun("no-question"), here: false };

  return {
    async confirmDeletion() {
      const profile = asked("deletion");
      if (profile === undefined) {
        return noQuestion;
      }
      return begin(profile, async () => {
        // Without the signal of the screen, because the late answer still counts.
        const outcome = await client.deleteProfile(profile);
        // The child has confirmed, so "not-known" is as good as "deleted" (WR-T6).
        return outcome.kind === "success" || outcome.kind === "not-known"
          ? takeOut(profile)
          : outcome;
      });
    },

    async confirmCardRemoval() {
      const profile = asked("card-removal");
      if (profile === undefined) {
        return noQuestion;
      }
      return begin(profile, async () => {
        // Asked now, because a recovery can have taken the mark away since the question.
        const { kind } = cards.stateOf(profile);
        return kind === "unknown" || kind === "not-removed"
          ? takeOut(profile)
          : notBegun("not-marked");
      });
    },

    async removeAgain(profile) {
      return begin(profile, async () =>
        cards.stateOf(profile).kind === "not-removed" ? takeOut(profile) : notBegun("not-marked"),
      );
    },
  };
}
