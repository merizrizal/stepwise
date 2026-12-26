// The one module that reads and writes the profile list (ADR 0004 §3.7, §3.8).
// Everything outside addresses a profile by its handle and never sees its ID.

import type { Pathway } from "../keys.ts";
import { type BackupStorage, blankInCopies, makeDueCopy } from "./backup.ts";
import {
  lowestFreeMark,
  profilesKey,
  type ReadResult,
  type ReadState,
  readProfiles,
  type StoredProfile,
  writeProfiles,
} from "./format.ts";
import { type Locking, underWriteLock } from "./locks.ts";

declare const handleBrand: unique symbol;

// Stands for one ID as long as the page is open, wherever its entry is in the
// list and also when it is gone. It holds nothing, so it can be printed. Two
// handles are compared by identity; for a deep comparison all of them are equal.
export interface ProfileHandle {
  readonly [handleBrand]: true;
}

// They belong to the module, so that every list and the client share them.
const ids = new WeakMap<ProfileHandle, string>();
const handles = new Map<string, ProfileHandle>();

// Only api/client.ts may import the next two functions, which are the only ones
// that show an ID or take one in.

// For the Authorization header. An object that is no handle has no ID.
export function idOfHandle(handle: ProfileHandle): string | undefined {
  return ids.get(handle);
}

// For an ID that the server has returned, after its form was checked. This
// stores nothing: the caller gives the handle to add().
export function handleOfId(id: string): ProfileHandle {
  const known = handles.get(id);
  if (known !== undefined) {
    return known;
  }
  const handle = Object.freeze({}) as ProfileHandle;
  ids.set(handle, id);
  handles.set(id, handle);
  return handle;
}

export interface ListedProfile {
  readonly handle: ProfileHandle;
  readonly mark: number;
  readonly pathway?: Pathway;
  // False as long as the entry is in memory only, also while it is being written.
  readonly saved: boolean;
}

export interface ListReading {
  // What is stored, whatever is in memory. "unreachable": the storage throws.
  readonly state: ReadState | "unreachable";
  // The usable stored entries in stored order, then those that are not saved.
  readonly profiles: readonly ListedProfile[];
}

// "newer-data": a newer version of the app wrote the list, so nothing was changed.
// The child is asked for a reload, or goes on by goOnWithNewerData().
// "failed": the write lock did not come, or the storage did not take a text.
// After both the entry is still there, and the same call is another try. Only an
// ID that does not have the form of one fails for good and is not kept.
export type WriteResult = "written" | "newer-data" | "failed";

export interface ProfileList {
  // Never writes and never throws.
  read(): ListReading;
  // Keeps an ID that the server has returned, whatever the length of the list is.
  // Until it is stored it stays in memory and is part of every reading.
  add(handle: ProfileHandle): Promise<WriteResult | "already-there">;
  // Only for the check after storing, in guards.ts: stores the ID again if it is
  // missing, with the mark and the pathway that this page saw last. Unlike add()
  // it never brings back an ID that remove() took out.
  putBack(handle: ProfileHandle): Promise<WriteResult | "already-there" | "removed-here">;
  // Only for a removal that was confirmed: takes the ID out of the list, every
  // copy and memory. "written" also when the entry was gone already.
  remove(handle: ProfileHandle): Promise<WriteResult>;
  // The next two are writes that nobody asked for, so a failure is silent.
  savePathway(handle: ProfileHandle, pathway: Pathway): Promise<void>;
  saveRepair(): Promise<void>;
  // Only when the child chose to go on without a reload: copies the newer text and
  // writes its usable entries in the version of this app. From then on every write
  // works again. A newer list that appears later is a new question.
  goOnWithNewerData(): Promise<"written" | "failed">;
  // Whether remove() took the ID out in this page and it was not added since.
  wasRemovedHere(handle: ProfileHandle): boolean;
}

export interface ListAccess {
  // For example () => window.localStorage. Reaching for it may already throw.
  readonly storage: () => BackupStorage;
  readonly locking: Locking;
}

export function profileList({ storage, locking }: ListAccess): ProfileList {
  // IDs that are not known to be stored, in the order of adding.
  const unsaved = new Map<string, StoredProfile>();
  const removedHere = new Set<string>();
  // Every entry as this page saw it in the storage last, to put it back unchanged.
  const lastSeen = new Map<string, StoredProfile>();

  function readText(text: string | null): ReadResult {
    const result = readProfiles(text);
    for (const profile of result.profiles) {
      lastSeen.set(profile.id, { ...profile });
    }
    return result;
  }

  function readStored(): Pick<ListReading, "state"> & { profiles: StoredProfile[] } {
    try {
      return readText(storage().getItem(profilesKey));
    } catch {
      return { state: "unreachable", profiles: [] };
    }
  }

  // Reading the joined list settles the marks: a stored entry keeps its own, and
  // an entry in memory gets another one only when its mark is taken.
  function withUnsaved(stored: readonly StoredProfile[]): StoredProfile[] {
    return readProfiles(writeProfiles([...stored, ...unsaved.values()])).profiles;
  }

  function newEntry(id: string): StoredProfile {
    const marks = withUnsaved(readStored().profiles).map(({ mark }) => mark);
    return { id, mark: lowestFreeMark(marks) };
  }

  function keepInMemory(id: string, entry: (id: string) => StoredProfile): void {
    if (!unsaved.has(id)) {
      unsaved.set(id, entry(id));
    }
  }

  // To be called under the write lock.
  function storeIfMissing(
    reached: BackupStorage,
    text: string | null,
    id: string,
    entry: (id: string) => StoredProfile,
  ): WriteResult | "already-there" {
    const { state, profiles } = readText(text);
    if (profiles.some((one) => one.id === id)) {
      unsaved.delete(id);
      return "already-there";
    }
    // A reading or a removal during the wait can have taken it out again.
    keepInMemory(id, entry);
    if (state === "newer") {
      return "newer-data";
    }
    const added = withUnsaved(profiles).filter((one) => one.id === id);
    if (!makeDueCopy(reached, text) || !store(reached, [...profiles, ...added])) {
      return "failed";
    }
    for (const one of added) {
      lastSeen.set(id, one);
    }
    unsaved.delete(id);
    return "written";
  }

  // The one way to change the storage. The work gets the text that is stored at
  // that moment, and never one that was read before the lock came. The result is
  // plain, so work that would go on after the lock is a type error.
  async function write<R extends string | boolean>(
    work: (storage: BackupStorage, text: string | null) => R,
  ): Promise<R | "failed"> {
    const result = await underWriteLock<{ end: R | "failed" }>(locking, () => {
      try {
        const reached = storage();
        return { end: work(reached, reached.getItem(profilesKey)) };
      } catch {
        return { end: "failed" };
      }
    });
    return result.ran ? result.value.end : "failed";
  }

  return {
    read() {
      const { state, profiles } = readStored();
      // Whoever stored an entry: it is no longer one that is not saved.
      for (const { id } of profiles) {
        unsaved.delete(id);
      }
      return {
        state,
        profiles: withUnsaved(profiles).map(({ id, ...shown }) => ({
          handle: handleOfId(id),
          ...shown,
          saved: !unsaved.has(id),
        })),
      };
    },

    async add(handle) {
      const id = usableId(handle);
      if (id === undefined) {
        return "failed";
      }
      // Before the wait for the lock, so that nothing after it can lose the ID.
      removedHere.delete(id);
      keepInMemory(id, newEntry);
      return write((reached, text) => {
        removedHere.delete(id);
        return storeIfMissing(reached, text, id, newEntry);
      });
    },

    async putBack(handle) {
      const id = usableId(handle);
      if (id === undefined) {
        return "failed";
      }
      const entry = () => ({ ...(lastSeen.get(id) ?? newEntry(id)) });
      const keepIfMissing = () => {
        if (!removedHere.has(id) && !readStored().profiles.some((one) => one.id === id)) {
          keepInMemory(id, entry);
        }
      };
      // Before the wait for the lock, so that the card does not go meanwhile.
      keepIfMissing();
      const result = await write((reached, text) =>
        // Asked under the lock, because a removal can have ended during the wait.
        removedHere.has(id) ? "removed-here" : storeIfMissing(reached, text, id, entry),
      );
      if (result === "failed") {
        // It can have gone from the storage only during the wait.
        keepIfMissing();
      }
      return result;
    },

    async remove(handle) {
      const id = usableId(handle);
      if (id === undefined) {
        return "failed";
      }
      return write((reached, text) => {
        const { state, profiles } = readText(text);
        if (state === "newer") {
          return "newer-data";
        }
        const others = profiles.filter((one) => one.id !== id);
        // The part of a damaged text that cannot be used may hold the ID as well,
        // and the next copy of the text would keep it.
        const inList = others.length < profiles.length || (text?.includes(id) ?? false);
        // First the copy, so that the blanking finds the ID there too. The list
        // comes last: until then a second try still finds the entry.
        if (
          (inList && !makeDueCopy(reached, text)) ||
          !blankInCopies(reached, id) ||
          (inList && !store(reached, others))
        ) {
          return "failed";
        }
        unsaved.delete(id);
        lastSeen.delete(id);
        removedHere.add(id);
        return "written";
      });
    },

    async savePathway(handle, pathway) {
      const id = idOfHandle(handle) ?? "";
      // Also for an entry that is missing in the storage and will be put back.
      const learn = () => {
        for (const entry of [unsaved.get(id), lastSeen.get(id)]) {
          if (entry !== undefined) {
            entry.pathway = pathway;
          }
        }
      };
      learn();
      await write((reached, text) => {
        const { state, profiles } = readText(text);
        learn();
        const entry = profiles.find((one) => one.id === id);
        if (state !== "newer" && entry !== undefined && entry.pathway !== pathway) {
          entry.pathway = pathway;
          return makeDueCopy(reached, text) && store(reached, profiles);
        }
        return false;
      });
    },

    async saveRepair() {
      await write((reached, text) => {
        const { state, profiles } = readText(text);
        return state === "fine" && writeProfiles(profiles) !== text && store(reached, profiles);
      });
    },

    goOnWithNewerData() {
      return write((reached, text) => {
        const { state, profiles } = readText(text);
        // Another tab can have gone on already.
        const done = state !== "newer" || (makeDueCopy(reached, text) && store(reached, profiles));
        return done ? "written" : "failed";
      });
    },

    wasRemovedHere(handle) {
      const id = idOfHandle(handle);
      return id !== undefined && removedHere.has(id);
    },
  };
}

// An ID of another form would be left out at the next reading, and blanking it could
// damage a copy. The reader of the list is asked, so that there is one rule for it.
function usableId(handle: ProfileHandle): string | undefined {
  const id = idOfHandle(handle) ?? "";
  return readProfiles(writeProfiles([{ id, mark: 1 }])).profiles[0]?.id;
}

// Reads the text back, because only a list that is really there counts.
function store(storage: BackupStorage, profiles: readonly StoredProfile[]): boolean {
  const text = writeProfiles(profiles);
  storage.setItem(profilesKey, text);
  return storage.getItem(profilesKey) === text;
}
