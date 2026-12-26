// What the app knows about the stored profiles (WR-P): reading their cards, opening one,
// and the mark of a profile that the server does not know. All of it is in memory only,
// and nothing here changes the stored list. So no state of a card can lose an ID.

import type { ApiClient } from "../api/client.ts";
import type { Profile } from "../api/outcome.ts";
import type { Language } from "../keys.ts";
import type { ProfileHandle, ProfileList } from "../storage/profiles.ts";
import type { LanguageSaving } from "./language-saving.ts";
import { listenerSet, type ScreenNavigation } from "./navigation.ts";
import { type Asker, ownership } from "./ownership.ts";

// The keys of the word and the picture. The server never changes them.
export type Looks = Pick<Profile, "nickname" | "avatar">;

export type CardState =
  // Also before the first reading has begun. With the looks when they are known from an
  // earlier reading.
  | { readonly kind: "reading"; readonly looks?: Looks }
  | { readonly kind: "known"; readonly looks: Looks }
  // The card has a neutral picture and offers another try (WR-P4).
  | { readonly kind: "not-readable" }
  // The last two are marks. A marked card does not open, and no reading takes the mark
  // away. "unknown": the server does not know this profile (WR-P5).
  | { readonly kind: "unknown" }
  // Deleted, but this browser could not remove the ID (WR-T6).
  | { readonly kind: "not-removed" };

export interface ProfileCards {
  // For a profile of the list, which alone says which cards there are and in which
  // order. The same object until the state changes.
  stateOf(profile: ProfileHandle): CardState;
  // The last known looks, for the other screens of an open profile. A reading that
  // failed meanwhile does not take them away.
  looksOf(profile: ProfileHandle): Looks | undefined;
  // To be called when the start screen is shown and when the list has changed. Reads
  // each card once for each stay on the start screen, however often it is called.
  readCards(): void;
  // The child asks for another try.
  readAgain(profile: ProfileHandle): void;
  // A tap on a card. Without data it reads first, and then opens the profile only if
  // the child is still there and has tapped no other card. Never rejects.
  open(profile: ProfileHandle): Promise<void>;
  // Opens a profile at once with data that the server has just given.
  openProfile(profile: ProfileHandle, data: Profile): void;
  // For "not-known" as the answer to any call for this profile, however late. Leads to
  // the start screen only when this profile is open (WR-P5, WR-C8).
  markUnknown(profile: ProfileHandle): void;
  // For a profile that is deleted while its ID is still in this browser.
  markNotRemoved(profile: ProfileHandle): void;
  // For a profile that has left the list. A reading that still runs changes nothing any
  // more. Whoever listens is told, also because there is a card less.
  forget(profile: ProfileHandle): void;
  // For the end of a language save: the server has answered with this data, or it is
  // not known which language it has now. Then the next opening reads first (WR-L6).
  languageSaved(profile: ProfileHandle, data: Profile): void;
  languageLost(profile: ProfileHandle): void;
  // Tells that a state changed. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

export interface CardParts {
  readonly client: Pick<ApiClient, "readProfile">;
  readonly list: Pick<ProfileList, "read">;
  readonly screens: Pick<ScreenNavigation, "shown" | "open">;
  readonly languages: Pick<LanguageSaving, "chosenFor" | "showFor">;
}

interface Entry {
  state: CardState;
  looks?: Looks;
  // The language that the server has, undefined when that is not known.
  language: Language | undefined;
  // Counts what the server told by other ways than a reading. A reading that began
  // before the last of them is older and overwrites nothing.
  facts: number;
  reading: Promise<void> | undefined;
  // The stay on the start screen for which the card was read last.
  readIn: number | undefined;
}

const notRead: CardState = { kind: "reading" };

const isMarked = ({ kind }: CardState) => kind === "unknown" || kind === "not-removed";

// One for each page.
export function profileCards({ client, list, screens, languages }: CardParts): ProfileCards {
  const entries = new Map<ProfileHandle, Entry>();
  const listeners = listenerSet();
  // The last tap on a card.
  let lastTap: Asker | undefined;

  function entryOf(profile: ProfileHandle): Entry {
    const known = entries.get(profile);
    if (known !== undefined) {
      return known;
    }
    const entry: Entry = {
      state: notRead,
      language: undefined,
      facts: 0,
      reading: undefined,
      readIn: undefined,
    };
    entries.set(profile, entry);
    return entry;
  }

  function change(entry: Entry, state: CardState): void {
    entry.state = state;
    listeners.tell();
  }

  function takeData(entry: Entry, { nickname, avatar, language }: Profile): Looks {
    entry.looks = { nickname, avatar };
    entry.language = language;
    return entry.looks;
  }

  // One at a time for each profile: whoever asks during a reading gets its end. It is
  // not ended when the child leaves, because its answer can still mark the card.
  function read(profile: ProfileHandle): Promise<void> {
    const entry = entryOf(profile);
    if (entry.reading === undefined) {
      entry.reading = ask(profile, entry);
      const { state } = entry;
      change(entry, state.kind === "known" ? { kind: "reading", looks: state.looks } : notRead);
    }
    return entry.reading;
  }

  async function ask(profile: ProfileHandle, entry: Entry): Promise<void> {
    const { facts } = entry;
    const outcome = await client.readProfile(profile);
    if (entries.get(profile) !== entry) {
      return;
    }
    entry.reading = undefined;
    if (outcome.kind === "not-known") {
      markUnknown(profile);
      return;
    }
    const isOlder = entry.facts !== facts;
    if (outcome.kind === "success" && !isOlder) {
      takeData(entry, outcome.data);
    }
    if (isMarked(entry.state)) {
      return;
    }
    // A failure takes the picture away, but not when the server has given the data after
    // the reading had begun.
    const isKnown = outcome.kind === "success" || (isOlder && entry.language !== undefined);
    change(
      entry,
      isKnown && entry.looks ? { kind: "known", looks: entry.looks } : { kind: "not-readable" },
    );
  }

  function markUnknown(profile: ProfileHandle): void {
    const entry = entryOf(profile);
    if (!isMarked(entry.state)) {
      change(entry, { kind: "unknown" });
    }
    const { screen, profile: open } = screens.shown();
    // The question about a marked card has nothing new to learn from it.
    if (open === profile && screen !== "card-removal") {
      screens.open("start");
    }
  }

  // The language first, so that the new screen begins in it.
  function show(profile: ProfileHandle, language: Language): void {
    languages.showFor(profile, language);
    screens.open("pathway", profile);
  }

  return {
    stateOf: (profile) => entries.get(profile)?.state ?? notRead,

    looksOf: (profile) => entries.get(profile)?.looks,

    readCards() {
      const { screen, number } = screens.shown();
      if (screen !== "start") {
        return;
      }
      for (const { handle } of list.read().profiles) {
        const entry = entryOf(handle);
        if (entry.readIn !== number && !isMarked(entry.state)) {
          entry.readIn = number;
          void read(handle);
        }
      }
    },

    readAgain(profile) {
      if (!isMarked(entryOf(profile).state)) {
        void read(profile);
      }
    },

    async open(profile) {
      const tap: Asker = { visit: screens.shown().number, whom: profile };
      lastTap = tap;
      const entry = entryOf(profile);
      const isWanted = () =>
        lastTap === tap &&
        ownership(tap, screens.shown()) === "same-screen" &&
        // It can have left the list during the reading.
        entries.get(profile) === entry &&
        !isMarked(entry.state);

      while (isWanted()) {
        // While a choice is being saved, that is the language of the profile.
        const language = languages.chosenFor(profile) ?? entry.language;
        if ("looks" in entry.state && language !== undefined) {
          show(profile, language);
          return;
        }
        // A reading that runs already can be older than the end of a language save.
        // Then the language is still not known, and another one follows.
        await read(profile);
        if (entry.state.kind === "not-readable") {
          return;
        }
      }
    },

    openProfile(profile, data) {
      const entry = entryOf(profile);
      entry.facts += 1;
      // This is newer than a mark as well.
      change(entry, { kind: "known", looks: takeData(entry, data) });
      show(profile, languages.chosenFor(profile) ?? data.language);
    },

    markUnknown,

    markNotRemoved(profile) {
      change(entryOf(profile), { kind: "not-removed" });
    },

    forget(profile) {
      entries.delete(profile);
      listeners.tell();
    },

    languageSaved(profile, data) {
      const entry = entryOf(profile);
      entry.facts += 1;
      const looks = takeData(entry, data);
      if (!isMarked(entry.state)) {
        change(entry, { kind: "known", looks });
      }
    },

    languageLost(profile) {
      const entry = entryOf(profile);
      entry.facts += 1;
      entry.language = undefined;
    },

    onChange: listeners.add,
  };
}
