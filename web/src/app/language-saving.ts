// The language on the screen, the one that this device starts with, and the one that is
// saved with a profile (WR-L3 to WR-L6).
//
// Only a tap on the switch and the opening of a profile change the language on the
// screen. An answer of the server never does, so a late one cannot change it for
// another child.

import type { ApiClient } from "../api/client.ts";
import type { Language } from "../keys.ts";
import { languageKey, readLanguage } from "../storage/language.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import type { ProfileCards } from "./cards.ts";
import { listenerSet, type ScreenNavigation } from "./navigation.ts";
import type { RunningActions } from "./ownership.ts";

export interface PageLanguage {
  shown(): Language;
  // Also makes it the language with which this device starts. If the storage does not
  // take it, only the next start is concerned, so that is silent.
  show(language: Language): void;
  // The result takes the listener away.
  onChange(listener: () => void): () => void;
}

// One for each page. The storage is for example () => window.localStorage. Reaching for
// it may already throw.
export function pageLanguage(storage: () => Pick<Storage, "getItem" | "setItem">): PageLanguage {
  let shown = readLanguage(null);
  try {
    shown = readLanguage(storage().getItem(languageKey));
  } catch {}
  const listeners = listenerSet();
  return {
    shown: () => shown,
    show(language) {
      const isNew = language !== shown;
      shown = language;
      // Also when it is not new, because another tab can have stored the other one.
      try {
        storage().setItem(languageKey, language);
      } catch {}
      if (isNew) {
        listeners.tell();
      }
    },
    onChange: listeners.add,
  };
}

// The name of a language save among the running actions, for its profile.
export type LanguageAction = "language";

export interface LanguageSaving {
  // A tap on the switch. Without an open profile it sends nothing (WR-L5). During a
  // running save the choice is kept, and only the last one is sent afterwards (WR-L6).
  choose(language: Language): void;
  // For a choice that the child made before this profile was there. The screen shows it
  // already, so this only saves it, as choose() does for the open profile.
  chooseFor(profile: ProfileHandle, language: Language): void;
  // Whether the open profile has another language on the server than the one that was
  // chosen, or perhaps has. To be asked for the profile that the screen belongs to.
  isNotSaved(profile: ProfileHandle): boolean;
  // Another try for the open profile, with the language on the screen.
  saveAgain(): void;
  // The last choice for this profile as long as it is being saved or waits for that.
  chosenFor(profile: ProfileHandle): Language | undefined;
  // For the opening of a profile. A choice that could not be saved is over with it.
  showFor(profile: ProfileHandle, language: Language): void;
  // For a profile that has left the list. A choice that waits is not sent, and the end
  // of a save that runs changes nothing any more.
  forget(profile: ProfileHandle): void;
  // Tells that isNotSaved() may answer differently. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

export interface LanguageSavingParts {
  readonly client: Pick<ApiClient, "saveLanguage">;
  readonly screens: Pick<ScreenNavigation, "shown">;
  readonly actions: Pick<RunningActions<LanguageAction>, "run">;
  readonly page: Pick<PageLanguage, "shown" | "show">;
  readonly cards: Pick<ProfileCards, "languageSaved" | "languageLost" | "markUnknown">;
}

interface Choices {
  // Sent and not answered.
  sent?: Language | undefined;
  // One place, so that there is never more than one waiting choice.
  waiting?: Language | undefined;
  notSaved: boolean;
}

// One for each page.
export function languageSaving(parts: LanguageSavingParts): LanguageSaving {
  const { client, screens, actions, page, cards } = parts;
  const choices = new Map<ProfileHandle, Choices>();
  const listeners = listenerSet();

  function choicesOf(profile: ProfileHandle): Choices {
    const own = choices.get(profile) ?? { notSaved: false };
    choices.set(profile, own);
    return own;
  }

  function setNotSaved(own: Choices, notSaved: boolean): void {
    if (own.notSaved !== notSaved) {
      own.notSaved = notSaved;
      listeners.tell();
    }
  }

  function save(profile: ProfileHandle, language: Language): void {
    choicesOf(profile).waiting = language;
    void sendWaiting(profile);
  }

  // While a save runs this does nothing, and the end of that save comes here again. That
  // does not ask who is on the screen, because the choice belongs to its profile.
  async function sendWaiting(profile: ProfileHandle): Promise<void> {
    const own = choicesOf(profile);
    if (own.waiting === undefined) {
      return;
    }
    const run = await actions.run("language", profile, () => sendOne(profile, own));
    if (run.ran) {
      await sendWaiting(profile);
    }
  }

  async function sendOne(profile: ProfileHandle, own: Choices): Promise<void> {
    const language = own.waiting;
    if (language === undefined) {
      return;
    }
    own.waiting = undefined;
    own.sent = language;
    setNotSaved(own, false);
    const outcome = await client.saveLanguage(profile, language);
    own.sent = undefined;
    if (choices.get(profile) !== own) {
      return;
    }
    if (outcome.kind === "not-known") {
      // There is nothing left to save it in.
      own.waiting = undefined;
      cards.markUnknown(profile);
      return;
    }
    if (outcome.kind === "success") {
      cards.languageSaved(profile, outcome.data);
      return;
    }
    // After a refusal the server still has the language that it had.
    if (outcome.kind === "lost") {
      cards.languageLost(profile);
    }
    // A choice that waits decides by its own end.
    setNotSaved(own, own.waiting === undefined);
  }

  return {
    choose(language) {
      const { profile } = screens.shown();
      const isNew = language !== page.shown();
      page.show(language);
      // A second tap on the same language is no other choice.
      if (profile !== undefined && isNew) {
        save(profile, language);
      }
    },

    chooseFor: save,

    isNotSaved: (profile) => choices.get(profile)?.notSaved ?? false,

    saveAgain() {
      const { profile } = screens.shown();
      if (profile !== undefined && choicesOf(profile).notSaved) {
        save(profile, page.shown());
      }
    },

    chosenFor(profile) {
      const own = choices.get(profile);
      return own?.waiting ?? own?.sent;
    },

    showFor(profile, language) {
      setNotSaved(choicesOf(profile), false);
      page.show(language);
    },

    forget(profile) {
      const own = choicesOf(profile);
      choices.delete(profile);
      setNotSaved(own, false);
    },

    onChange: listeners.add,
  };
}
