// What the picker shows for each stored profile, what a tap on it does (WR-P), and the
// question before a card is taken away.
//
// The two ways out of the list that begin here are confirmRemoval() and removeAgain().
// Each is the tap on a control of its own. Nothing else may call them, above all no
// answer of the server (WR-P5, WR-K6).

import type { CardState, Looks } from "../app/cards.ts";
import type { Visit } from "../app/navigation.ts";
import type { RemovingEnd } from "../app/removing.ts";
import { type AppState, type Message, noLooks } from "../app/state.ts";
import { avatarPicture, cueSign, type Sign, signs } from "../art/index.ts";
import type { Language } from "../keys.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { avatarName, nicknameWord } from "../text.ts";
import { type Text, translations } from "../translations.ts";

const { cards: words } = translations;

type TapApp = Pick<AppState, "cards" | "screens">;

// What a card says when there is more to say than whose it is.
interface CardNote {
  readonly text: Text;
  // For what the text says. Left out where the neutral picture says it.
  readonly sign?: Sign;
  // What a tap on the card does.
  readonly action: Sign;
}

interface CardRules {
  readonly note?: CardNote;
  // Whether the card goes on to show the last known looks. A card that cannot be read
  // now shows the neutral ones (WR-P4).
  readonly keepsLooks?: true;
  // Whether another try to take the card away stands beside it (WR-T6).
  readonly canRemoveAgain?: true;
  readonly tap: (app: TapApp, profile: ProfileHandle) => void;
}

const open: CardRules["tap"] = ({ cards }, profile) => void cards.open(profile);
const askForRemoval: CardRules["tap"] = ({ screens }, profile) =>
  screens.open("card-removal", profile);

const rules: Readonly<Record<CardState["kind"], CardRules>> = {
  // Opens as soon as the profile has been read.
  reading: { tap: open },
  known: { tap: open },
  "not-readable": {
    note: { text: words.notReadable, action: signs.tryAgain },
    tap: ({ cards }, profile) => cards.readAgain(profile),
  },
  unknown: {
    note: { text: signs.notFound.name, sign: signs.notFound, action: signs.removeCard },
    keepsLooks: true,
    tap: askForRemoval,
  },
  "not-removed": {
    note: { text: words.notRemoved, sign: signs.notRemoved, action: signs.removeCard },
    keepsLooks: true,
    canRemoveAgain: true,
    tap: askForRemoval,
  },
};

export interface CardFace {
  // The avatar, the neutral picture, or the hourglass as long as nothing is known.
  readonly picture: string;
  readonly looks: Looks;
  // Whether a small hourglass says that a card with an avatar is being read again.
  readonly isReadAgain: boolean;
  readonly note?: CardNote | undefined;
  readonly canRemoveAgain: boolean;
}

export function cardFace(state: CardState, lastLooks: Looks | undefined): CardFace {
  const { note, keepsLooks, canRemoveAgain = false } = rules[state.kind];
  const looks = "looks" in state ? state.looks : keepsLooks && lastLooks;
  const isReading = state.kind === "reading";
  return {
    picture: isReading && !looks ? signs.waiting.picture : avatarPicture((looks ?? noLooks).avatar),
    looks: looks ?? noLooks,
    isReadAgain: isReading && looks !== undefined,
    note,
    canRemoveAgain,
  };
}

// The whole name of the control: whose card it is, and what a tap does if it does not
// open the profile.
export function cardName({ looks, note }: CardFace, mark: number, language: Language): string {
  return [
    avatarName(looks.avatar, language),
    nicknameWord(looks.nickname, language),
    cueSign(mark).name[language],
    ...(note === undefined ? [] : [note.text[language], note.action.name[language]]),
  ].join(", ");
}

// The name of the other try beside the card.
export function removeAgainName(face: CardFace, mark: number, language: Language): string {
  const whose = cardName({ ...face, note: undefined }, mark, language);
  return `${signs.tryAgain.name[language]}, ${whose}`;
}

export function tapCard(app: TapApp, profile: ProfileHandle): void {
  rules[app.cards.stateOf(profile).kind].tap(app, profile);
}

// What the question says. Undefined for a card without a mark: that profile exists, so
// there is nothing to ask and nothing to confirm (D-24).
export function removalQuestion({ kind }: CardState): Message | undefined {
  switch (kind) {
    case "unknown":
      return { sign: signs.notFound, text: words.removeUnknown };
    case "not-removed":
      return { sign: signs.notRemoved, text: words.removeDeleted };
    default:
      return undefined;
  }
}

type RemovingApp = Pick<AppState, "messages" | "removing" | "screens">;

export function isRemoving({ actions }: Pick<AppState, "actions">, profile: ProfileHandle) {
  return actions.isRunning("removing", profile);
}

// The confirming tap on the question.
export function confirmRemoval(app: RemovingApp): Promise<void> {
  return removeBy(app, () => app.removing.confirmCardRemoval());
}

// The tap on the other try beside a card whose removal was confirmed before.
export function removeAgain(app: RemovingApp, profile: ProfileHandle): Promise<void> {
  return removeBy(app, () => app.removing.removeAgain(profile));
}

async function removeBy(app: RemovingApp, begin: () => Promise<RemovingEnd>): Promise<void> {
  const visit = app.screens.shown();
  app.messages.hide();
  const { result, here } = await begin();
  if (here) {
    showEnd(app, visit, result);
  }
}

// After a removal the card is gone, and after one from the question that was not saved
// the start screen is there with the marked card. So little is left to say.
function showEnd({ messages, screens }: RemovingApp, visit: Visit, result: RemovingEnd["result"]) {
  if (!("reason" in result)) {
    return;
  }
  switch (result.reason) {
    case "newer-data":
      screens.open("newer-data");
      return;
    case "failed":
      messages.show(visit, { sign: signs.notRemoved, text: words.notRemoved });
      return;
    case "not-marked":
      // The question has no sense any more. The card says what is true now.
      if (visit.screen !== "start") {
        screens.open("start");
      }
  }
}
