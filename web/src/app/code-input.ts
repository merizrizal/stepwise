// The keys of code entry, and what a child has entered with them (WR-R2, WR-R3). The
// characters are in memory only, and only for the visit of code entry in which they were
// entered: every way out of it drops them. This is pure logic: it calls nobody.

import { listenerSet, type ScreenNavigation, type Visit } from "./navigation.ts";

// The 32 characters of a recovery code: Crockford's Base32, without I, L, O and U. A test
// compares them with the list from which the server makes its codes.
export const codeCharacters = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const codeLength = 6;

// So that a child who reads a handwritten 0 as O, or a 1 as I or L, finds the key (D-06).
// These keys enter 0 and 1, and how the server reads a code is another matter.
const lookAlikes: Readonly<Record<string, string>> = { "0": "O", "1": "IL" };

export interface CodeKey {
  // What the key enters.
  readonly character: string;
  // The letters that look like it, small on the key.
  readonly lookAlikes: string;
  // The whole name of the key: characters, so it is the same in every language.
  readonly name: string;
}

export const codeKeys: readonly CodeKey[] = [...codeCharacters].map((character) => {
  const others = lookAlikes[character] ?? "";
  return { character, lookAlikes: others, name: [character, ...others].join(", ") };
});

// For the attribute "translate" on the characters of a code, and on nothing else. It asks a
// translation service of the browser to leave them as they are. It is a request and no more.
export const notTranslated = "no";

export interface CodePlace {
  // From 0, on the left.
  readonly place: number;
  // Empty as long as nothing is entered there.
  readonly character: string;
}

export function codePlaces(entered: string): CodePlace[] {
  return Array.from({ length: codeLength }, (_, place) => ({
    place,
    character: entered.charAt(place),
  }));
}

export interface CodeInput {
  // Of the visit that is shown now: none to six characters.
  characters(): string;
  // A tap on a key. Does nothing on another screen, after six characters and with anything
  // that no key enters.
  press(character: string): void;
  // Takes the last character away.
  erase(): void;
  // For "pagehide". Drops the characters, so that a page that the browser keeps as it looks
  // holds none (WR-W6).
  leavePage(): void;
  // Tells that characters() may answer differently. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

// One for each page.
export function codeInput(screens: Pick<ScreenNavigation, "shown">): CodeInput {
  const listeners = listenerSet();
  let held: { readonly visit: Visit; readonly characters: string } | undefined;

  function hold(next: typeof held): void {
    held = next;
    listeners.tell();
  }

  // Nothing of another visit.
  const current = () => (held?.visit === screens.shown() ? held : undefined);
  const characters = () => current()?.characters ?? "";

  return {
    characters,

    press(character) {
      const visit = screens.shown();
      const entered = characters();
      const isKey = codeKeys.some((key) => key.character === character);
      if (visit.screen !== "code-entry" || !isKey || entered.length === codeLength) {
        return;
      }
      if (held?.visit !== visit) {
        // The signal ends before anybody is told of the next screen, so no screen finds them.
        visit.leaving.addEventListener("abort", () => {
          if (held?.visit === visit) {
            hold(undefined);
          }
        });
      }
      hold({ visit, characters: entered + character });
    },

    erase() {
      const own = current();
      if (own !== undefined) {
        hold({ visit: own.visit, characters: own.characters.slice(0, -1) });
      }
    },

    leavePage: () => hold(undefined),

    onChange: listeners.add,
  };
}
