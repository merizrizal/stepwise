// What the screens say that explain why nothing was sent or saved, and what their controls
// do (WR-F2, WR-K3 to WR-K5).
//
// Showing one of them changes nothing. Two rules stand above the others here (INV-3):
// - Going on with a newer list alone does not store a player that is in memory only. So
//   whoever goes on stores every such player as well.
// - A reload would lose such a player. So it is not offered as long as there is one, and
//   not while an answer with a new player can still come.

import type { CardState } from "../app/cards.ts";
import type { Visit } from "../app/navigation.ts";
import type { AppState, Message } from "../app/state.ts";
import { type Sign, signs } from "../art/index.ts";
import type { Language } from "../keys.ts";
import type { ListReading, ProfileHandle } from "../storage/profiles.ts";
import { type Text, translations } from "../translations.ts";
import { type CardFace, cardName } from "./picker.ts";

const { explanations: words } = translations;
const didNotWork: Message = { sign: signs.generalError, text: translations.errors.general };

export type SavingApp = Pick<
  AppState,
  "actions" | "cards" | "guarded" | "list" | "messages" | "screens"
>;

// The browser's window.location fits.
export interface ShownPage {
  reload(): void;
}

export interface ExplanationControl {
  readonly sign: Sign;
  // Beside each other, with a wide space between. "Go on" is always on the right and all
  // others are not, so that the second one of two quick taps never goes on.
  readonly place: "left" | "middle" | "right";
  readonly onTap: (app: SavingApp, visit: Visit, page: ShownPage) => void;
}

export interface Explanation {
  // What has happened, and after it what helps.
  readonly pictures: readonly Sign[];
  readonly text: Text;
  readonly controls: readonly ExplanationControl[];
}

const reload: ExplanationControl = {
  sign: signs.reload,
  place: "left",
  onTap: (app, _, page) => {
    // Asked again at the tap.
    if (!isAdding(app) && notSavedIn(app.list.read()).length === 0) {
      page.reload();
    }
  },
};

const goOn: ExplanationControl = {
  sign: signs.goOn,
  place: "right",
  onTap: (app, visit) => void savePlayers(app, visit, true),
};

const tryAgain: ExplanationControl = {
  sign: signs.tryAgain,
  place: "middle",
  onTap: (app, visit) => void savePlayers(app, visit, false),
};

// The rest of the way is the way back of the frame, which leads to the cards.
const explanations = {
  full: {
    pictures: [signs.full, signs.settings, signs.deletePlayer],
    text: words.full,
    controls: [],
  },
  noStorage: { pictures: [signs.noStorage], text: words.noStorage, controls: [] },
  damaged: { pictures: [signs.damagedData], text: words.damaged, controls: [] },
  newer: { pictures: [signs.reload], text: words.newer, controls: [reload, goOn] },
  newerAndNotSaved: {
    pictures: [signs.notSaved],
    text: words.newerAndNotSaved,
    controls: [goOn],
  },
  notSaved: { pictures: [signs.notSaved], text: words.notSaved, controls: [tryAgain] },
  notSavedForNewer: {
    pictures: [signs.notSaved],
    text: words.notSavedForNewer,
    controls: [goOn],
  },
} as const satisfies Readonly<Record<string, Explanation>>;

const notSavedIn = ({ profiles }: ListReading) => profiles.filter(({ saved }) => !saved);

const isAdding = ({ actions }: Pick<AppState, "actions">) =>
  actions.isRunning("adding", "new-profile");

// Undefined where there is nothing to explain, also for a player that is stored by now.
export function explanationOf(
  { screen, profile }: Pick<Visit, "screen" | "profile">,
  reading: ListReading,
  isBusy: boolean,
): Explanation | undefined {
  const notSaved = notSavedIn(reading);
  switch (screen) {
    case "full-browser":
      return explanations.full;
    case "no-storage":
      return explanations.noStorage;
    case "damaged-data":
      return explanations.damaged;
    case "newer-data":
      return notSaved.length === 0 ? explanations.newer : explanations.newerAndNotSaved;
    case "not-saved":
      // Once it is stored the player is read and opened, which can take a moment.
      if (!isBusy && !notSaved.some(({ handle }) => handle === profile)) {
        return undefined;
      }
      return reading.state === "newer" ? explanations.notSavedForNewer : explanations.notSaved;
    default:
      return undefined;
  }
}

// Shows that a player is in memory only (WR-K4). One that was added while another screen
// than the start screen was shown has not been read, and the frame shows whose screen it is.
export function openNotSaved(
  { cards, screens }: Pick<AppState, "cards" | "screens">,
  profile: ProfileHandle,
): void {
  screens.open("not-saved", profile);
  if (cards.looksOf(profile) === undefined) {
    cards.readAgain(profile);
  }
}

// The tap on "try again" or on "go on". It sends nothing that changes something. As an
// action it has the name of a creation, because both store a player.
async function savePlayers(app: SavingApp, visit: Visit, goesOn: boolean): Promise<void> {
  const { actions, guarded, list, messages } = app;
  messages.hide();
  await actions.run("adding", "new-profile", async () => {
    // A newer list is written only when the child has chosen that (WR-K5).
    if (goesOn && (await list.goOnWithNewerData()) === "failed") {
      messages.show(visit, didNotWork);
      return;
    }
    // Every one of them, whoever is asked about, and also when the child has left.
    await Promise.all(notSavedIn(list.read()).map(({ handle }) => guarded.add(handle)));
    if (app.screens.shown() === visit) {
      await showSaved(app, visit, goesOn);
    }
  });
}

async function showSaved(app: SavingApp, visit: Visit, goesOn: boolean): Promise<void> {
  const { cards, list, messages, screens } = app;
  const reading = list.read();
  if (visit.screen !== "not-saved") {
    const [first] = notSavedIn(reading);
    if (first === undefined) {
      // The child taps again what was refused.
      screens.open("start");
    } else {
      openNotSaved(app, first.handle);
    }
    return;
  }
  const { profile } = visit;
  if (notSavedIn(reading).some(({ handle }) => handle === profile)) {
    if (goesOn !== (reading.state === "newer")) {
      // Another explanation with another control, so it is another visit.
      openNotSaved(app, profile);
    }
    messages.show(screens.shown(), didNotWork);
    return;
  }
  await cards.open(profile);
  if (screens.shown() === visit) {
    // It could not be read. Its card offers another try.
    screens.open("start");
  }
}

// Whether the card of a player says that it is not saved. Not for a marked one: that
// player does not exist any more.
export function offersSaving(saved: boolean, { kind }: CardState): boolean {
  return !saved && kind !== "unknown" && kind !== "not-removed";
}

// The name of the control below the card.
export function notSavedName(face: CardFace, mark: number, language: Language): string {
  const whose = cardName({ ...face, note: undefined }, mark, language);
  return `${signs.notSaved.name[language]}, ${whose}`;
}

// Whether something of the stored list cannot be read. The start screen says so, so that
// it is not taken for a first visit (WR-K5).
export function hasUnreadableData({ state }: ListReading): boolean {
  return state === "damaged";
}

export function openUnreadableData({ screens }: Pick<AppState, "screens">): void {
  screens.open("damaged-data");
}
