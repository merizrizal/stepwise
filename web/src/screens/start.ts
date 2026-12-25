// What the start screen decides: which control creates a player, when it rests, and what
// the child sees when a creation did not end with a new player (WR-S).

import type { AddingResult, NotSentReason } from "../app/adding.ts";
import type { OtherScreen, Visit } from "../app/navigation.ts";
import type { AppState, Message } from "../app/state.ts";
import { type Sign, signs } from "../art/index.ts";
import type { ListReading } from "../storage/profiles.ts";
import { translations } from "../translations.ts";

const didNotWork: Message = { sign: signs.generalError, text: translations.errors.general };
const tryLater: Message = { sign: signs.later, text: translations.errors.rateLimited };

// What follows when no call was made: a message, a screen that explains it, or nothing.
const notSent: Readonly<Record<NotSentReason, Message | OtherScreen | undefined>> = {
  // The tap before is still at work, or the child has gone.
  running: undefined,
  waiting: undefined,
  left: undefined,
  "no-lock": tryLater,
  full: "full-browser",
  "no-storage": "no-storage",
  "newer-data": "newer-data",
};

type CreatingApp = Pick<AppState, "adding" | "messages" | "screens">;

// The tap on Play or on "new player". Nothing else may call this (WR-S3).
export async function createPlayer(app: CreatingApp): Promise<void> {
  const visit = app.screens.shown();
  app.messages.hide();
  const { result, here } = await app.adding.create();
  if (here) {
    showEnd(app, visit, result);
  }
}

function showEnd(app: CreatingApp, visit: Visit, result: AddingResult): void {
  const { messages, screens } = app;
  switch (result.kind) {
    // The new player is open already.
    case "stored":
    case "already-there":
      return;
    case "lost":
      messages.show(visit, didNotWork);
      return;
    case "refused":
      if ("waitSeconds" in result) {
        messages.show(visit, tryLater);
        hideAfterWait(app);
      } else {
        messages.show(visit, didNotWork);
      }
      return;
    case "not-saved":
      screens.open("not-saved", result.profile);
      return;
    case "not-sent": {
      const next = notSent[result.reason];
      if (typeof next === "string") {
        screens.open(next);
      } else if (next !== undefined) {
        messages.show(visit, next);
      }
    }
  }
}

// "Later" is over when the control works again (WR-S7). This takes the message away and
// does nothing more: only another tap creates.
function hideAfterWait({ adding, messages }: CreatingApp): void {
  const { creation } = adding.waits;
  const stop = creation.onChange(() => {
    if (!creation.isWaiting()) {
      stop();
      if (messages.shown() === tryLater) {
        messages.hide();
      }
    }
  });
}

export function isCreating({ actions }: Pick<AppState, "actions">): boolean {
  return actions.isRunning("adding", "new-profile");
}

// The number of players that a browser holds (FR-02, D-24). The adding of a player refuses
// by the same number before it calls, and the test of code entry compares the two.
const mostProfiles = 4;

// The tap on "enter code", here and in the settings. With a full browser it explains that
// instead, so that nobody enters a code for nothing (WR-F1). The list is read at the tap,
// and again at "send", which is the check that counts (WR-R4).
export function openCodeEntry({
  list,
  screens,
}: Pick<AppState, "screens"> & { readonly list: Pick<AppState["list"], "read"> }): void {
  screens.open(list.read().profiles.length < mostProfiles ? "code-entry" : "full-browser");
}

// The control that creates a player, for a browser with and without players.
export function creationSign({ profiles }: ListReading): Sign {
  return profiles.length === 0 ? signs.play : signs.newPlayer;
}
