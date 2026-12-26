// The two actions that can add a profile: a creation and a recovery (WR-S, WR-R).
//
// Two rules stand above all others here (INV-3). Whatever can refuse the action does so
// before the call, because a recovery uses the code up. And an ID that the server
// returned is stored before anything else happens, whoever is on the screen by then.

import type { ApiClient } from "../api/client.ts";
import type { Lost, Outcome, Profile, Refused } from "../api/outcome.ts";
import type { Language } from "../keys.ts";
import { checkAvailability, type GuardedList, type StorageAccess } from "../storage/guards.ts";
import { underAddLock } from "../storage/locks.ts";
import type { ProfileHandle, ProfileList, WriteResult } from "../storage/profiles.ts";
import type { ScreenNavigation, Visit } from "./navigation.ts";
import { type Asker, ownership, type RunningActions } from "./ownership.ts";
import { type RetryWait, retryWait } from "./retry-wait.ts";

// With this many profiles the browser is full (FR-02, D-24).
const mostProfiles = 4;

// The name of both actions among the running ones, for "new-profile". It is one name,
// because without Web Locks nothing else keeps a creation and a recovery of the same
// page from taking the last place together.
export type AddingAction = "adding";

// Why no call was made. The code of a recovery is still valid after each of them.
export type NotSentReason =
  // A creation or a recovery runs already.
  | "running"
  // The waiting time after a limit has not passed.
  | "waiting"
  // The child left before the call.
  | "left"
  // Another tab is adding a profile and did not end in time.
  | "no-lock"
  | "full"
  // This browser cannot remember a player now (WR-K3).
  | "no-storage"
  // The child is asked for a reload, or goes on by goOnWithNewerData() of the list and
  // then taps again.
  | "newer-data";

export type AddingResult =
  | { readonly kind: "not-sent"; readonly reason: NotSentReason }
  // The server did not do it. After a limit the wait has begun already.
  | Refused
  // A creation did not work (WR-S6). After a recovery it is not known whether the code
  // was used up (WR-R9).
  | Lost
  | { readonly kind: "stored" | "already-there"; readonly profile: ProfileHandle }
  // The ID is in memory only and part of every reading of the list (WR-K4). Another try
  // is add() of the guarded list, which sends nothing to the server.
  | {
      readonly kind: "not-saved";
      readonly reason: Exclude<WriteResult, "written">;
      readonly profile: ProfileHandle;
    };

export interface AddingEnd {
  readonly result: AddingResult;
  // Whether the screen of the tap is still shown, so that it may show the result. False
  // when the child has left it, and when the action has opened another screen itself.
  readonly here: boolean;
}

export interface ProfileAdding {
  // To be called by a tap only, and never by rendering, a reload or a timer (WR-S3).
  // Both read the screen at the moment of the call. Neither rejects.
  // A creation sends the language that is shown at the tap. If the child has chosen the
  // other one by the time the new profile opens, it opens in that one, which is then saved.
  create(): Promise<AddingEnd>;
  // The code is in no result and is not kept.
  recover(code: string): Promise<AddingEnd>;
  // The end of a wait allows another tap and sends nothing.
  readonly waits: Readonly<Record<"creation" | "recovery", ShownWait>>;
}

export type ShownWait = Pick<RetryWait, "isWaiting" | "onChange">;

export interface AddingParts {
  readonly client: Pick<ApiClient, "createProfile" | "recoverProfile" | "readProfile">;
  readonly list: Pick<ProfileList, "read">;
  // Around the same list.
  readonly guarded: Pick<GuardedList, "add">;
  readonly access: StorageAccess;
  readonly screens: Pick<ScreenNavigation, "shown" | "open">;
  readonly actions: Pick<RunningActions<AddingAction>, "run">;
  readonly shownLanguage: () => Language;
  // Opens a profile with the data that the server has just given, and changes the
  // screen at once. Only called while the child is still on the screen of the tap.
  readonly openProfile: (profile: ProfileHandle, data: Profile) => void;
  // Saves a language with a profile that is about to open, which then opens in it.
  readonly saveLanguage: (profile: ProfileHandle, language: Language) => void;
  // Marks the card of a profile that the server does not know (WR-P5), and leaves the
  // screen as it is.
  readonly markUnknown: (profile: ProfileHandle) => void;
}

const notSent = (reason: NotSentReason): AddingResult => ({ kind: "not-sent", reason });

// What a tap begins: the screen on which it was made, and whether it is still shown.
interface Tap {
  readonly visit: Visit;
  readonly isHere: () => boolean;
}

// One for each page.
export function profileAdding(parts: AddingParts): ProfileAdding {
  const { client, list, guarded, access, screens, actions, openProfile, markUnknown } = parts;
  const { clock } = access.locking;
  const waits = { creation: retryWait(clock), recovery: retryWait(clock) };

  // The part under the add lock: from the check for space to the write.
  async function sendAndStore<T extends { readonly profile: ProfileHandle }>(
    { isHere }: Tap,
    wait: RetryWait,
    send: () => Promise<Outcome<T>>,
  ): Promise<{ readonly result: AddingResult; readonly added?: T }> {
    // Entries that are not saved and marked ones are cards too, so they count (WR-F5).
    if (list.read().profiles.length >= mostProfiles) {
      return { result: notSent("full") };
    }
    const availability = await checkAvailability(access);
    if (availability !== "available") {
      return { result: notSent(availability === "newer-data" ? "newer-data" : "no-storage") };
    }
    // Asked again. A tab that has waited for the add lock does not always read at once what the
    // one before it has stored, and the work under the write lock gave that time to arrive. This
    // makes it rare and does not exclude it (WR-K2). An ID that the server then returns for a
    // list that is full is kept all the same (WR-F4).
    if (list.read().profiles.length >= mostProfiles) {
      return { result: notSent("full") };
    }
    if (!isHere()) {
      return { result: notSent("left") };
    }
    const outcome = await send();
    if (outcome.kind === "success") {
      const { profile } = outcome.data;
      // Whatever has happened meanwhile, also when the list is full by now (WR-F4).
      const end = await guarded.add(profile);
      if (end === "newer-data" || end === "failed") {
        return { result: { kind: "not-saved", reason: end, profile } };
      }
      const kind = end === "written" ? "stored" : end;
      return { result: { kind, profile }, added: outcome.data };
    }
    if (outcome.kind === "refused" && "waitSeconds" in outcome) {
      wait.begin(outcome.waitSeconds);
    }
    // Neither call carries an ID, so none of them can end with "not-known".
    return { result: outcome.kind === "not-known" ? { kind: "lost" } : outcome };
  }

  // The lock is given back before the profile is shown, so that a slow reading does not
  // make another tab wait.
  async function add<T extends { readonly profile: ProfileHandle }>(
    wait: RetryWait,
    send: () => Promise<Outcome<T>>,
    show: (added: T, tap: Tap) => void | Promise<void>,
  ): Promise<AddingEnd> {
    const visit = screens.shown();
    const asker: Asker = { visit: visit.number, whom: "new-profile" };
    const tap = { visit, isHere: () => ownership(asker, screens.shown()) === "same-screen" };

    const run = await actions.run("adding", asker.whom, async () => {
      if (wait.isWaiting()) {
        return notSent("waiting");
      }
      const locked = await underAddLock(access.locking, visit.leaving, () =>
        sendAndStore(tap, wait, send),
      );
      if (!locked.ran) {
        return notSent(locked.reason === "left" ? "left" : "no-lock");
      }
      const { result, added } = locked.value;
      if (added !== undefined && tap.isHere()) {
        await show(added, tap);
      }
      return result;
    });
    return { result: run.ran ? run.value : notSent("running"), here: tap.isHere() };
  }

  return {
    create() {
      const language = parts.shownLanguage();
      return add(
        waits.creation,
        () => client.createProfile(language),
        ({ profile, nickname, avatar }) => {
          // Before the opening, so that the screen never goes back to the language of the tap.
          const chosen = parts.shownLanguage();
          if (chosen !== language) {
            parts.saveLanguage(profile, chosen);
          }
          openProfile(profile, { nickname, avatar, language });
        },
      );
    },

    recover(code) {
      return add(
        waits.recovery,
        () => client.recoverProfile(code),
        async ({ profile }, { visit, isHere }) => {
          const reading = await client.readProfile(profile, visit.leaving);
          if (reading.kind === "not-known") {
            markUnknown(profile);
          }
          // Asked again, because the child can have left during the reading.
          if (!isHere()) {
            return;
          }
          if (reading.kind === "success") {
            openProfile(profile, reading.data);
          } else {
            // The card stands there and offers another try (WR-R6).
            screens.open("start");
          }
        },
      );
    },

    waits,
  };
}
