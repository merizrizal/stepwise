// What a tap on "send" does on code entry, and what the child sees when it opened no player
// (WR-R3 to WR-R9). This tap is the one thing on that screen that sends anything.

import type { AddingResult, NotSentReason } from "../app/adding.ts";
import { codeLength } from "../app/code-input.ts";
import type { OtherScreen, Visit } from "../app/navigation.ts";
import type { AppState, Message } from "../app/state.ts";
import { signs } from "../art/index.ts";
import { translations } from "../translations.ts";
import { openNotSaved } from "./explanations.ts";

const { errors, codes: words } = translations;

// Only a code that the server has checked is said not to work, and no reason is given (D-06).
const didNotCheckOut: Message = { sign: signs.codeNotWorking, text: errors.recoveryFailed };
const tryLater: Message = { sign: signs.later, text: errors.rateLimited };
const notCheckedNow: Message = { sign: signs.later, text: errors.recoveryBlocked };
const maybeUsed: Message = { sign: signs.notKnown, text: words.maybeUsed };
const didNotWork: Message = { sign: signs.generalError, text: errors.general };

// What follows when no call was made: a message, a screen that explains it, or nothing. The
// code is still good after each of them.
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

type SendingApp = Pick<AppState, "adding" | "cards" | "input" | "messages" | "screens">;

// Whether "send" has something to send. Nothing sends by itself when it becomes so.
export const isComplete = (characters: string): boolean => characters.length === codeLength;

// The tap on "send". Nothing else may call this (WR-R3, WR-R5). The characters stay on the
// screen, so that one of them can be corrected or the same code sent again.
export async function sendCode(app: SendingApp): Promise<void> {
  const visit = app.screens.shown();
  // None on every other screen.
  const code = app.input.characters();
  if (!isComplete(code)) {
    return;
  }
  app.messages.hide();
  const { result, here } = await app.adding.recover(code);
  if (here) {
    showEnd(app, visit, result);
  }
}

function showEnd(app: SendingApp, visit: Visit, result: AddingResult): void {
  const { messages, screens } = app;
  switch (result.kind) {
    // The player of the code is open already, or its card is on the start screen.
    case "stored":
    case "already-there":
      return;
    case "lost":
      messages.show(visit, maybeUsed);
      return;
    case "refused":
      if ("waitSeconds" in result) {
        const said = result.code === "recovery_blocked" ? notCheckedNow : tryLater;
        messages.show(visit, said);
        hideAfterWait(app, said);
      } else {
        messages.show(visit, result.code === "recovery_failed" ? didNotCheckOut : didNotWork);
      }
      return;
    case "not-saved":
      openNotSaved(app, result.profile);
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

// "Later" is over when "send" works again (WR-R8). This takes the message away and sends
// nothing: only another tap sends.
function hideAfterWait({ adding, messages }: SendingApp, said: Message): void {
  const { recovery } = adding.waits;
  const stop = recovery.onChange(() => {
    if (!recovery.isWaiting()) {
      stop();
      if (messages.shown() === said) {
        messages.hide();
      }
    }
  });
}
