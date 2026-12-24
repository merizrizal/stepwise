// Which screen is shown, for whom, and the ways back from it (WR-W5). The address of
// the page never changes, so the browser's Back button leaves the app (WR-W6).
//
// This is pure logic: it calls nobody, and a way back is only the name of a screen.

import type { ProfileHandle } from "../storage/profiles.ts";

// "start" is the first visit and the picker. "level" is the place of the play screen.
export const screenNames = [
  "start",
  "card-removal",
  "full-browser",
  "no-storage",
  "newer-data",
  "damaged-data",
  "not-saved",
  "pathway",
  "map",
  "level",
  "settings",
  "show-code",
  "code",
  "deletion",
  "code-entry",
  "general-error",
] as const;

export type ScreenName = (typeof screenNames)[number];

export interface ScreenRules {
  // "needed": the screen belongs to a profile and cannot be shown without one.
  // "kept": it can be shown without one, and a profile that is open stays open.
  // "none": showing it ends that a profile is open.
  readonly profile: "needed" | "kept" | "none";
  // The first one is the way that a back control takes. A screen of a profile is a
  // way back only while a profile is open.
  readonly back: readonly ScreenName[];
}

// A name without an entry is a type error.
export const screens = {
  start: { profile: "none", back: [] },
  // The question belongs to the profile of the card.
  "card-removal": { profile: "needed", back: ["start"] },
  "full-browser": { profile: "kept", back: ["start"] },
  "no-storage": { profile: "kept", back: ["start"] },
  "newer-data": { profile: "kept", back: ["start"] },
  "damaged-data": { profile: "kept", back: ["start"] },
  "not-saved": { profile: "needed", back: ["start"] },
  pathway: { profile: "needed", back: ["start"] },
  map: { profile: "needed", back: ["pathway", "start"] },
  level: { profile: "needed", back: ["map"] },
  settings: { profile: "needed", back: ["map", "start"] },
  "show-code": { profile: "needed", back: ["settings"] },
  code: { profile: "needed", back: ["settings"] },
  deletion: { profile: "needed", back: ["settings"] },
  // Opened from settings a profile is open, and from the start screen none is. So
  // the open profile tells where the child came from, also after an explanation.
  "code-entry": { profile: "kept", back: ["settings", "start"] },
  "general-error": { profile: "kept", back: ["start"] },
} as const satisfies Record<ScreenName, ScreenRules>;

type ScreenWith<P extends ScreenRules["profile"]> = {
  [Name in ScreenName]: (typeof screens)[Name]["profile"] extends P ? Name : never;
}[ScreenName];

export type ProfileScreen = ScreenWith<"needed">;
export type OtherScreen = Exclude<ScreenName, ProfileScreen>;

// One stay on one screen. Every change makes a new one, also a change to the same
// screen, so an answer can be told from one that was asked for before.
export type Visit = {
  // Never used twice while the page is open.
  readonly number: number;
  // Ends when the child leaves this visit. It is for what only this visit needs: a
  // wait for the add lock and a reading. It is not for a call that changes something:
  // the late answer of a new code, a deletion or a language save still counts, and an
  // ended call would lose it (WR-C8).
  readonly leaving: AbortSignal;
} & (
  | { readonly screen: ProfileScreen; readonly profile: ProfileHandle }
  | { readonly screen: ScreenWith<"kept">; readonly profile: ProfileHandle | undefined }
  | { readonly screen: ScreenWith<"none">; readonly profile: undefined }
);

export function waysBack({ screen, profile }: Pick<Visit, "screen" | "profile">): ScreenName[] {
  const back: readonly ScreenName[] = screens[screen].back;
  return back.filter((name) => profile !== undefined || screens[name].profile !== "needed");
}

export interface ScreenNavigation {
  // The same object until the next change.
  shown(): Visit;
  open(screen: ProfileScreen, profile: ProfileHandle): void;
  open(screen: OtherScreen): void;
  // Does nothing when the name is no way back from the screen that is shown, for
  // example at a second tap that was meant for the screen before.
  goBack(to: ScreenName): void;
  // The result takes the listener away.
  onChange(listener: () => void): () => void;
}

// One for each page. It begins with the start screen.
export function screenNavigation(): ScreenNavigation {
  let leaving = new AbortController();
  let visit: Visit = {
    number: 1,
    leaving: leaving.signal,
    screen: "start",
    profile: undefined,
  };
  const listeners = listenerSet();

  function change(screen: ScreenName, profile: ProfileHandle | undefined): void {
    const left = leaving;
    leaving = new AbortController();
    // The type cannot follow that the callers give a profile where one is needed.
    visit = {
      number: visit.number + 1,
      leaving: leaving.signal,
      screen,
      profile: screens[screen].profile === "none" ? undefined : profile,
    } as Visit;
    // After the change, so that whoever is told finds the new screen.
    left.abort();
    listeners.tell();
  }

  return {
    shown: () => visit,
    open: (screen: ScreenName, profile: ProfileHandle | undefined = visit.profile) =>
      change(screen, profile),
    goBack(to) {
      if (waysBack(visit).includes(to)) {
        change(to, visit.profile);
      }
    },
    onChange: listeners.add,
  };
}

export interface ListenerSet {
  add(listener: () => void): () => void;
  tell(): void;
}

// An error in one listener concerns neither the others nor the page.
export function listenerSet(): ListenerSet {
  const listeners = new Set<() => void>();
  return {
    add(listener) {
      // A function of its own, so that the same listener can be given twice.
      const own = () => listener();
      listeners.add(own);
      return () => void listeners.delete(own);
    },
    tell() {
      for (const listener of [...listeners]) {
        try {
          if (listeners.has(listener)) {
            listener();
          }
        } catch {}
      }
    },
  };
}
