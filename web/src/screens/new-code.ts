// What is said around a new recovery code, and the one tap that makes it (WR-T2 to WR-T4).
//
// The server ends the code before it when it makes a new one. So makeCode() is the tap on
// the confirming control of the warning, and nothing else may call it: no other control, no
// effect, no timer and no return.

import type { CodeNotice } from "../app/recovery-code.ts";
import type { AppState, Message } from "../app/state.ts";
import { type Sign, signs } from "../art/index.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { type Text, translations } from "../translations.ts";
import type { SettingsVisit } from "./settings.ts";

const { codes: words } = translations;

// Before the call.
export const warning: Message = { sign: signs.oldCodeEnds, text: words.warning };

const noCode: Message = { sign: signs.noCode, text: words.lost };
const didNotWork: Message = { sign: signs.generalError, text: translations.errors.general };

// The second tap, on the warning. It sends one call at most and repeats nothing.
export async function makeCode(
  { codes, messages, screens }: Pick<AppState, "codes" | "messages" | "screens">,
  visit: SettingsVisit,
): Promise<void> {
  // A second tap in the same moment was meant for the warning that is gone.
  if (screens.shown() !== visit) {
    return;
  }
  messages.hide();
  const { result, here } = await codes.make();
  if (!here) {
    return;
  }
  // After every other end another screen is shown, or the call before is still at work.
  if (result.kind === "lost") {
    messages.show(visit, noCode);
  } else if (result.kind === "refused") {
    messages.show(visit, didNotWork);
  }
}

export function isMakingCode(
  { actions }: Pick<AppState, "actions">,
  profile: ProfileHandle,
): boolean {
  return actions.isRunning("new-code", profile);
}

export interface Notice {
  readonly signs: readonly Sign[];
  readonly text: Text;
}

// Both have the same pictures: no code is there, and the old one is to be taken for ended.
const noticeSigns = [signs.noCode, signs.oldCodeEnds];
const notices: Readonly<Record<CodeNotice, Notice>> = {
  "not-shown": { signs: noticeSigns, text: words.notShown },
  lost: { signs: noticeSigns, text: words.lost },
};

// For the settings of this player only (WR-C8).
export function codeNotice(
  { codes }: Pick<AppState, "codes">,
  profile: ProfileHandle,
): Notice | undefined {
  const notice = codes.noticeFor(profile);
  return notice === undefined ? undefined : notices[notice];
}

export interface CodePlace {
  readonly place: number;
  readonly character: string;
}

// One by one, so that a screen reader reads characters and no word.
export function placesOf(code: string): CodePlace[] {
  return [...code].map((character, at) => ({ place: at + 1, character }));
}
