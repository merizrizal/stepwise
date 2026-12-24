// Making and showing a new recovery code (WR-T4, WR-C8).
//
// The server ends the code before it when it makes a new one, so this is called once for
// each confirmed tap and never again by itself. The new code is in memory only, and only
// as long as the screen that shows it. It is in no result and in no notice.

import type { ApiClient } from "../api/client.ts";
import type { Lost, Refused } from "../api/outcome.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import type { ProfileCards } from "./cards.ts";
import { listenerSet, type ScreenNavigation, type Visit } from "./navigation.ts";
import { type Asker, ownership, type RunningActions } from "./ownership.ts";

// The name of the action among the running ones, for its profile.
export type CodeAction = "new-code";

// What the settings of a profile say after the child had left before the answer came.
// "not-shown": a code was made, and an earlier one no longer works.
// "lost": no code can be shown, and an earlier one may no longer work.
export type CodeNotice = "not-shown" | "lost";

export type NewCodeResult =
  // No call was made: one runs already, or the warning is not on the screen.
  | { readonly kind: "not-sent" }
  // The screen "code" is open and shownCode() has it.
  | { readonly kind: "shown" }
  // The child had left. The code is dropped and the notice is there.
  | { readonly kind: "not-shown" }
  // The card is marked, and the start screen is open if the profile was.
  | { readonly kind: "not-known" }
  // No code was made.
  | Refused
  // An earlier code may no longer work (WR-T4).
  | Lost;

export interface NewCodeEnd {
  readonly result: NewCodeResult;
  // Whether the warning of the tap is still shown, so that it may show the result.
  readonly here: boolean;
}

export interface RecoveryCodes {
  // The second tap, on the warning of the screen "show-code". On every other screen it
  // does nothing. Never rejects.
  make(): Promise<NewCodeEnd>;
  // The code of the screen that is shown now.
  shownCode(): string | undefined;
  // For the settings of this profile. It ends with the next make() for the profile.
  noticeFor(profile: ProfileHandle): CodeNotice | undefined;
  // For "pagehide". Drops a shown code, and an answer that still comes counts as one
  // after leaving, so that a page that comes back by the Back button shows no code
  // (WR-W6). It ends no call and concerns no other action.
  leavePage(): void;
  // For a profile that has left the list. An answer that still comes changes nothing.
  forget(profile: ProfileHandle): void;
  // Tells that shownCode() or noticeFor() may answer differently. The result takes the
  // listener away.
  onChange(listener: () => void): () => void;
}

export interface RecoveryCodeParts {
  readonly client: Pick<ApiClient, "makeNewCode">;
  readonly screens: Pick<ScreenNavigation, "shown" | "open">;
  readonly actions: Pick<RunningActions<CodeAction>, "run">;
  readonly cards: Pick<ProfileCards, "markUnknown">;
}

// The last attempt for a profile.
interface Attempt {
  notice?: CodeNotice;
}

// One for each page.
export function recoveryCodes({
  client,
  screens,
  actions,
  cards,
}: RecoveryCodeParts): RecoveryCodes {
  const attempts = new Map<ProfileHandle, Attempt>();
  const listeners = listenerSet();
  let code: string | undefined;
  // How often the page was left.
  let leavings = 0;

  function setCode(next: string | undefined): void {
    code = next;
    listeners.tell();
  }

  // The code belongs to the visit that follows the warning. The signal of the warning
  // ends after the change of the screen and before anybody is told about it, so whoever
  // is told finds the code. It is dropped in the same way.
  function showCode(warning: Visit, profile: ProfileHandle, made: string): void {
    warning.leaving.addEventListener("abort", () => {
      screens.shown().leaving.addEventListener("abort", () => setCode(undefined));
      setCode(made);
    });
    screens.open("code", profile);
  }

  async function send(
    warning: Visit,
    profile: ProfileHandle,
    isHere: () => boolean,
  ): Promise<NewCodeResult> {
    const own: Attempt = {};
    // This ends the notice of the attempt before.
    attempts.set(profile, own);
    listeners.tell();
    // Without the signal of the screen, because the late answer still counts.
    const outcome = await client.makeNewCode(profile);
    const isForgotten = attempts.get(profile) !== own;
    if (outcome.kind === "refused") {
      return outcome;
    }
    if (outcome.kind === "not-known") {
      if (!isForgotten) {
        cards.markUnknown(profile);
      }
      return outcome;
    }
    if (isHere()) {
      if (outcome.kind === "lost") {
        return outcome;
      }
      showCode(warning, profile, outcome.data.recoveryCode);
      return { kind: "shown" };
    }
    const notice = outcome.kind === "lost" ? "lost" : "not-shown";
    if (!isForgotten) {
      own.notice = notice;
      listeners.tell();
    }
    return { kind: notice };
  }

  return {
    async make() {
      const warning = screens.shown();
      if (warning.screen !== "show-code") {
        return { result: { kind: "not-sent" }, here: false };
      }
      const { number, profile } = warning;
      const asker: Asker = { visit: number, whom: profile };
      const leavingsAtTheTap = leavings;
      const isHere = () =>
        leavings === leavingsAtTheTap && ownership(asker, screens.shown()) === "same-screen";
      const run = await actions.run("new-code", profile, () => send(warning, profile, isHere));
      return { result: run.ran ? run.value : { kind: "not-sent" }, here: isHere() };
    },

    shownCode: () => code,

    noticeFor: (profile) => attempts.get(profile)?.notice,

    leavePage() {
      leavings += 1;
      const { screen, profile } = screens.shown();
      // Without its code this screen has nothing to show.
      if (screen === "code") {
        screens.open("settings", profile);
      }
    },

    forget(profile) {
      attempts.delete(profile);
      listeners.tell();
    },

    onChange: listeners.add,
  };
}
