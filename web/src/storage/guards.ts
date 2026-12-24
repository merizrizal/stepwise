// The guards around the profile list (ADR 0004 §3.7): whether a call that adds a
// profile may start, and whether a new ID is still there some seconds after it was
// stored. The check after storing repairs a list that another tab wrote over. A
// small window stays in which two tabs write in the same instant and one change is
// lost, also with locks (WR-K2).

import { type BackupStorage, makeDueCopy } from "./backup.ts";
import { profilesKey, readProfiles } from "./format.ts";
import { type Clock, type Locking, underWriteLock } from "./locks.ts";
import type { ProfileHandle, ProfileList } from "./profiles.ts";

export type GuardedStorage = BackupStorage & Pick<Storage, "removeItem">;

const testKey = "stepwise.test";
// Longer than what one more profile adds to the list, so that a storage without
// space for the profile is found before the call.
const testValue = "-".repeat(200);

const checkTime = 5_000;

// "newer-data": a newer version of the app wrote the list. The child is asked for a
// reload, or goes on by goOnWithNewerData() of the list.
// "unavailable": this browser cannot remember a player now.
// Only after "available" may a creation or a recovery be sent.
export type Availability = "available" | "newer-data" | "unavailable";

export interface StorageAccess {
  // For example () => window.localStorage. Reaching for it may already throw.
  readonly storage: () => GuardedStorage;
  readonly locking: Locking;
}

// Makes a due copy, then writes, reads back and removes a test value. All of it is
// one piece of work under the write lock, so a copy cannot take in an ID that
// another tab is removing. Never rejects.
export async function checkAvailability({
  storage,
  locking,
}: StorageAccess): Promise<Availability> {
  const result = await underWriteLock<Availability>(locking, () => {
    try {
      const reached = storage();
      const text = reached.getItem(profilesKey);
      if (readProfiles(text).state === "newer") {
        return "newer-data";
      }
      return makeDueCopy(reached, text) && takesTestValue(reached) ? "available" : "unavailable";
    } catch {
      return "unavailable";
    }
  });
  return result.ran ? result.value : "unavailable";
}

// A test value that stays is a failure too. Throws when the storage does.
function takesTestValue(storage: GuardedStorage): boolean {
  let same = false;
  try {
    storage.setItem(testKey, testValue);
    same = storage.getItem(testKey) === testValue;
  } finally {
    storage.removeItem(testKey);
  }
  return same && storage.getItem(testKey) === null;
}

// The browser's window fits. It tells about changes by other tabs only. The key is
// null when the whole storage was cleared.
export interface StorageEvents {
  addEventListener(type: "storage", listener: (event: StorageChange) => void): void;
  removeEventListener(type: "storage", listener: (event: StorageChange) => void): void;
}

export interface StorageChange {
  readonly key: string | null;
}

// navigator.storage fits. Without a secure context it is undefined, although its
// type does not say so.
export interface Persistence {
  persist?(): Promise<boolean>;
}

export interface GuardedList {
  // As add() of the list. After "written" the ID is checked for some seconds, and
  // after the first profile the browser is asked to keep the storage. To be used
  // for every new ID, also for another try.
  add(handle: ProfileHandle): ReturnType<ProfileList["add"]>;
  // Tells that the list may read differently now: another tab changed it, or the
  // check did. The result takes the listener away again.
  onChange(listener: () => void): () => void;
}

export interface GuardedListParts {
  readonly list: ProfileList;
  readonly events: StorageEvents;
  readonly clock: Clock;
  readonly persistence: Persistence | undefined;
}

// One for each page, around the one list of the page.
export function guardedList({ list, events, clock, persistence }: GuardedListParts): GuardedList {
  const checks = new Set<() => void>();
  const listeners = new Set<() => void>();
  let askedToPersist = false;

  const onStorage = ({ key }: StorageChange) => {
    if (key === profilesKey || key === null) {
      // First the checks: they take a missing ID into memory at once, so that the
      // listeners still find its card.
      runAll(checks);
      runAll(listeners);
    }
  };

  // The page listens as long as somebody needs it. Adding the same listener again
  // changes nothing.
  function include(actions: Set<() => void>, action: () => void): () => void {
    actions.add(action);
    events.addEventListener("storage", onStorage);
    return () => {
      actions.delete(action);
      if (checks.size + listeners.size === 0) {
        events.removeEventListener("storage", onStorage);
      }
    };
  }

  function checkAfterStoring(handle: ProfileHandle): void {
    const check = async () => {
      const result = await list.putBack(handle);
      if (result !== "already-there" && result !== "removed-here") {
        runAll(listeners);
      }
    };
    const stop = include(checks, check);
    clock.setTimeout(() => {
      stop();
      void check();
    }, checkTime);
  }

  // The answer, its absence and every error are without meaning for the app.
  async function askToPersist(): Promise<void> {
    const stored = list.read().profiles.filter(({ saved }) => saved);
    if (!askedToPersist && stored.length === 1) {
      askedToPersist = true;
      try {
        await persistence?.persist?.();
      } catch {}
    }
  }

  return {
    async add(handle) {
      const result = await list.add(handle);
      if (result === "written") {
        checkAfterStoring(handle);
        void askToPersist();
      }
      return result;
    },

    onChange(listener) {
      // A function of its own, so that the same listener can be given twice.
      return include(listeners, () => listener());
    },
  };
}

// An error in one of them concerns neither the others nor the page.
function runAll(actions: ReadonlySet<() => void>): void {
  for (const action of [...actions]) {
    try {
      if (actions.has(action)) {
        action();
      }
    } catch {}
  }
}
