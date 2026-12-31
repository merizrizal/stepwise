// The one place that puts the modules of the app together (ADR 0004 §3.3). It is made
// once for each page and outside React. The components only show what is here and call
// its actions.
//
// Making it, listening and showing a screen send nothing but readings (WR-C4).

import type { ApiClient } from "../api/client.ts";
import type { ListedLevel } from "../api/outcome.ts";
import { type Sign, signs } from "../art/index.ts";
import type { Pathway } from "../keys.ts";
import { keptPrograms } from "../play/kept-programs.ts";
import { type LevelReading, levelReading } from "../play/level-reading.ts";
import { type NextLevel, nextLevel } from "../play/next-level.ts";
import { type PlaySession, playSession, type RunNotice } from "../play/play-session.ts";
import { programRuns, type RunAction } from "../play/running.ts";
import { noticeMessage } from "../screens/play-view.ts";
import {
  type GuardedList,
  type GuardedStorage,
  guardedList,
  type Persistence,
  type StorageEvents,
} from "../storage/guards.ts";
import type { Clock, LockManager } from "../storage/locks.ts";
import {
  type ListReading,
  type ProfileHandle,
  type ProfileList,
  profileList,
} from "../storage/profiles.ts";
import type { Text } from "../translations.ts";
import { type AddingAction, type ProfileAdding, profileAdding } from "./adding.ts";
import { type Looks, type ProfileCards, profileCards } from "./cards.ts";
import { type CodeInput, codeInput } from "./code-input.ts";
import {
  type LanguageAction,
  type LanguageSaving,
  languageSaving,
  type PageLanguage,
  pageLanguage,
} from "./language-saving.ts";
import { type MapReading, mapReading } from "./map-reading.ts";
import {
  listenerSet,
  type OtherScreen,
  type ProfileScreen,
  type ScreenName,
  type ScreenNavigation,
  screenNavigation,
  type Visit,
  waysBack,
} from "./navigation.ts";
import { type RunningActions, runningActions } from "./ownership.ts";
import { type CodeAction, type RecoveryCodes, recoveryCodes } from "./recovery-code.ts";
import { type ProfileRemoving, profileRemoving, type RemovingAction } from "./removing.ts";

export type AppAction = AddingAction | LanguageAction | CodeAction | RemovingAction | RunAction;

// What a component can follow: it asks again whenever the listener is told.
export interface Changing {
  onChange(listener: () => void): () => void;
}

// The browser's window fits. Without a secure context the two members of the navigator
// are undefined, although their types do not say so. Reaching for the storage may throw.
export type PageWindow = Clock &
  StorageEvents & {
    addEventListener(type: "pagehide", listener: () => void): void;
    addEventListener(type: "pageshow", listener: (event: PageReturn) => void): void;
    removeEventListener(type: "pagehide", listener: () => void): void;
    removeEventListener(type: "pageshow", listener: (event: PageReturn) => void): void;
    readonly localStorage: GuardedStorage;
    readonly navigator: {
      readonly locks: LockManager | undefined;
      readonly storage: Persistence | undefined;
    };
    readonly document: { readonly documentElement: { lang: string } };
  };

export interface PageReturn {
  // Whether the page comes out of the browser's page cache, with everything it held.
  readonly persisted: boolean;
}

// The stored list as the components follow it. Every reading comes from the storage, and
// it is the same object as long as nothing in it differs.
export interface ShownList extends Changing {
  read(): ListReading;
}

export interface Message {
  readonly sign: Sign;
  readonly text: Text;
}

// The message area of the frame. A message belongs to one visit and goes with it.
export interface Messages extends Changing {
  // Does nothing when the child has left this visit, so that a late result shows nothing
  // on another screen (WR-C8).
  show(visit: Visit, message: Message): void;
  // To be called when another try begins, so that the same message is announced again.
  hide(): void;
  shown(): Message | undefined;
}

// What the play screen gets (WR-M6).
export type OpenLevel = Pick<ListedLevel, "id" | "version" | "position"> & {
  readonly pathway: Pathway;
};

// Which map and which level are open, for the profile that is open. Each change comes
// with a change of the screen.
export interface OpenPlace {
  // Undefined until the child has chosen one, and again on the choice.
  pathway(): Pathway | undefined;
  // Only on the screen "level".
  level(): OpenLevel | undefined;
  openMap(pathway: Pathway): void;
  openLevel(level: OpenLevel): void;
}

export interface AppState {
  readonly screens: ScreenNavigation;
  readonly actions: RunningActions<AppAction>;
  readonly language: PageLanguage;
  // For its writes. The components read the shown list.
  readonly list: ProfileList;
  readonly guarded: GuardedList;
  readonly shownList: ShownList;
  readonly cards: ProfileCards;
  readonly languages: LanguageSaving;
  readonly codes: RecoveryCodes;
  // The characters that are entered on code entry.
  readonly input: CodeInput;
  readonly adding: ProfileAdding;
  readonly removing: ProfileRemoving;
  readonly messages: Messages;
  readonly place: OpenPlace;
  // The levels of the map that is shown.
  readonly map: MapReading;
  // The level of the play screen that is shown.
  readonly level: LevelReading;
  // What the child does with that level. The play screen shows this.
  readonly play: PlaySession;
  // The level that follows the solved one, for the ways on beside a success.
  readonly next: NextLevel;
  // Whether an action runs that concerns the screen that is shown, a wait for a lock
  // included (WR-C6, WR-C8).
  readonly waiting: Changing & { isShown(): boolean };
  // After a fault while a screen was drawn.
  showFault(): void;
  // Begins to follow the browser: the language of the page, the readings of the cards, of the
  // map and of the level, leaving the page and coming back. The given function must have drawn
  // the change when it ends, because a page that is left may be kept as it looks (WR-W6). The
  // result ends it. Listening twice changes nothing.
  listen(drawNow: (change: () => void) => void): () => void;
}

// The screens that show that an action runs: those on which it is begun. The other
// screens of a profile, and those of another child, show nothing of it. Another try for
// a card is shown on that card.
const waitingScreens: Readonly<Record<AppAction, readonly ScreenName[]>> = {
  // On the last two a player that is in memory only is stored.
  adding: ["start", "code-entry", "newer-data", "not-saved"],
  language: ["settings"],
  "new-code": ["show-code"],
  removing: ["deletion", "card-removal"],
  // Also on a later visit, while the run of an earlier one has not ended (GR-R6). The wait after a
  // limit is no action, and Run alone shows that (GR-R5).
  run: ["level"],
};

export function appState(browser: PageWindow, client: ApiClient): AppState {
  const storage = () => browser.localStorage;
  const access = { storage, locking: { locks: browser.navigator.locks, clock: browser } };
  const list = profileList(access);
  const guarded = guardedList({
    list,
    events: browser,
    clock: browser,
    persistence: browser.navigator.storage,
  });
  const screens = screenNavigation();
  const actions = runningActions<AppAction>();
  const language = pageLanguage(storage);
  // These two need each other.
  const cards: ProfileCards = profileCards({
    client,
    list,
    screens,
    languages: {
      chosenFor: (profile) => languages.chosenFor(profile),
      showFor: (profile, one) => languages.showFor(profile, one),
    },
  });
  const languages: LanguageSaving = languageSaving({
    client,
    screens,
    actions,
    page: language,
    cards,
  });
  const codes = recoveryCodes({ client, screens, actions, cards });
  const input = codeInput(screens);
  const adding = profileAdding({
    client,
    list,
    guarded,
    access,
    screens,
    actions,
    shownLanguage: language.shown,
    openProfile: cards.openProfile,
    saveLanguage: languages.chooseFor,
    markUnknown: cards.markUnknown,
  });
  const removing = profileRemoving({ client, list, screens, actions, cards, languages, codes });

  const place = openPlace(screens);
  const map = mapReading({ client, screens, place, cards });
  // The unfinished programs of the open player, which a reading of their level compares with it.
  const kept = keptPrograms(screens);
  const level = levelReading({ client, screens, place, kept, markUnknown: cards.markUnknown });
  // One run at a time for each player, and one wait of the page after a limit (GR-R1, GR-R5).
  const runs = programRuns({
    ...{ client, screens, actions, kept },
    ...{ markUnknown: cards.markUnknown, clock: browser },
  });
  // It keeps what a child builds where the reading of the level finds it again.
  const play = playSession({ screens, reading: level, runs, kept, clock: browser });
  const next = nextLevel({ client, screens, markUnknown: cards.markUnknown });
  followSuccess(play, next);
  const messageArea = messages(screens);
  sayNotices(play, screens, messageArea);

  // Each reads once for each visit of its screen, however often it is asked.
  function readShown(): void {
    cards.readCards();
    map.readMap();
    level.readLevel();
  }

  function followLanguage(): void {
    browser.document.documentElement.lang = language.shown();
  }

  // A page that comes back begins a new visit of the same screen. So the screen reads its
  // data again, and a call that ran when the page was left counts as left: its answer is
  // stored and moves nobody (WR-W6).
  function comeBack({ persisted }: PageReturn): void {
    if (persisted) {
      const { screen, profile } = screens.shown();
      if (profile === undefined) {
        screens.open(screen as OtherScreen);
      } else {
        screens.open(screen as ProfileScreen, profile);
      }
    }
  }

  return {
    ...{ screens, actions, language, list, guarded, cards, languages },
    ...{ codes, input, adding, removing },
    shownList: shownList(list, [guarded, cards, actions, screens]),
    messages: messageArea,
    ...{ place, map, level, play, next },
    waiting: {
      isShown() {
        const { screen, profile } = screens.shown();
        return (Object.keys(waitingScreens) as AppAction[]).some((action) => {
          const whom = action === "adding" ? "new-profile" : profile;
          return (
            waitingScreens[action].includes(screen) &&
            whom !== undefined &&
            actions.isRunning(action, whom)
          );
        });
      },
      onChange: anyOf([actions, screens]),
    },

    showFault() {
      if (screens.shown().screen !== "general-error") {
        screens.open("general-error");
      }
    },

    listen(drawNow) {
      // No code stays on a page that is left, neither a shown one nor an entered one.
      const leavePage = () =>
        drawNow(() => {
          codes.leavePage();
          input.leavePage();
        });
      followLanguage();
      readShown();
      // The end of an action is there because this tab can have added a profile after the
      // child had left.
      const stops = [
        language.onChange(followLanguage),
        anyOf([guarded, screens, actions])(readShown),
      ];
      browser.addEventListener("pagehide", leavePage);
      browser.addEventListener("pageshow", comeBack);
      return () => {
        browser.removeEventListener("pagehide", leavePage);
        browser.removeEventListener("pageshow", comeBack);
        for (const stop of stops) {
          stop();
        }
      };
    },
  };
}

// Tells when one of them tells.
function anyOf(sources: readonly Changing[]): Changing["onChange"] {
  return (listener) => {
    const stops = sources.map((source) => source.onChange(listener));
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  };
}

function shownList(list: ProfileList, sources: readonly Changing[]): ShownList {
  let last: ListReading = { state: "nothing", profiles: [] };
  return {
    read() {
      const next = list.read();
      if (!isSame(last, next)) {
        last = next;
      }
      return last;
    },
    onChange: anyOf(sources),
  };
}

function isSame(one: ListReading, other: ListReading): boolean {
  return (
    one.state === other.state &&
    one.profiles.length === other.profiles.length &&
    one.profiles.every((entry, at) => {
      const next = other.profiles[at];
      return (
        entry.handle === next?.handle &&
        entry.mark === next.mark &&
        entry.pathway === next.pathway &&
        entry.saved === next.saved
      );
    })
  );
}

function messages(screens: ScreenNavigation): Messages {
  let last: { readonly visit: Visit; readonly message: Message } | undefined;
  const own = listenerSet();
  return {
    show(visit, message) {
      if (visit === screens.shown()) {
        last = { visit, message };
        own.tell();
      }
    },
    hide() {
      last = undefined;
      own.tell();
    },
    shown: () => (last?.visit === screens.shown() ? last.message : undefined),
    onChange: anyOf([{ onChange: own.add }, screens]),
  };
}

function openPlace(screens: ScreenNavigation): OpenPlace {
  let place:
    | { readonly profile: ProfileHandle; readonly pathway: Pathway; readonly level?: OpenLevel }
    | undefined;
  // As long as the page: the first of all listeners, so whoever is told finds the place
  // of the new screen.
  screens.onChange(() => {
    const { screen, profile } = screens.shown();
    if (place?.profile !== profile || screen === "pathway") {
      place = undefined;
    } else if (place !== undefined && screen !== "level") {
      place = { profile: place.profile, pathway: place.pathway };
    }
  });
  return {
    pathway: () => place?.pathway,
    level: () => place?.level,
    openMap(pathway) {
      const { profile } = screens.shown();
      if (profile !== undefined) {
        place = { profile, pathway };
        screens.open("map", profile);
      }
    },
    openLevel(level) {
      const { profile } = screens.shown();
      if (profile !== undefined) {
        place = { profile, pathway: level.pathway, level };
        screens.open("level", profile);
      }
    },
  };
}

// Has the level list read when a success is shown, once for each success, and takes that reading
// away with the success: at the first change, at a new run and at "play again" (GR-S4, GR-S7). The
// session does not tell these from back to start, which only hides the success. There its playback
// is still there, so that skip has something to do. To be called before anything draws from the
// session, so that the list is asked for when the success is drawn.
function followSuccess(play: PlaySession, next: NextLevel): void {
  play.onChange(() => {
    const state = play.state();
    if (state.kind !== "level") {
      return;
    }
    if (state.result?.outcome === "reached_goal") {
      next.readNext(state.result, state.level);
    } else if (!state.controls.skip) {
      next.takeAway();
    }
  });
}

// Says in the message area why the run that was tapped gave nothing to play, and takes that message
// away with its reason: with the next tap on Run, and with the wait after a limit (GR-R4, GR-R5,
// DA-14). The session gives a reason only to the visit of the run (WR-C8). Each time it comes, the
// message is put in anew, so that a screen reader says the same one again.
function sayNotices(play: PlaySession, screens: ScreenNavigation, messages: Messages): void {
  let noted: RunNotice | undefined;
  let said: Message | undefined;
  play.onChange(() => {
    const state = play.state();
    const notice = state.kind === "level" ? state.notice : undefined;
    if (notice === noted) {
      return;
    }
    noted = notice;
    // Only the message of the run is taken away, and no other one.
    if (said !== undefined && messages.shown() === said) {
      messages.hide();
    }
    said = notice === undefined ? undefined : noticeMessage(notice);
    if (said !== undefined) {
      messages.show(screens.shown(), said);
    }
  });
}

// The rest are the decisions and values of the frame that a component cannot hold,
// because a component may hold no text of its own (WR-L2).

export interface Way {
  readonly to: ScreenName;
  readonly sign: Sign;
}

// The controls that lead away from a screen: one step back, and one tap to the start
// screen where that is not the same (WR-W5).
export function waysOut(visit: Visit): Way[] {
  const [back, ...others] = waysBack(visit);
  return [
    ...(back === undefined ? [] : [{ to: back, sign: signs.back }]),
    ...others.filter((to) => to === "start").map((to) => ({ to, sign: signs.home })),
  ];
}

// Whose signs the frame shows. None on the general error, so that a fault in drawing them
// cannot come back there.
export function shownProfile({ screen, profile }: Visit): ProfileHandle | undefined {
  return screen === "general-error" ? undefined : profile;
}

// For a profile that was never read. No such key exists, so it gives the neutral word and
// the neutral picture.
export const noLooks: Looks = { nickname: "", avatar: "" };

// The kind of every button: one that sends no form.
export const plainButton = "button";
