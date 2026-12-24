// Copies of a stored text that this version of the app cannot fully read, so
// that writing the list never destroys an ID (ADR 0004 §3.7). A copy is there for
// a person who helps or for a later version. The app never restores from one.
//
// The caller holds the write lock around every function here that takes the
// storage, together with the writing of the list. They are synchronous so that
// all of it fits into one piece of work under that lock.

import { profilesKey, readProfiles } from "./format.ts";

export type BackupStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem">;

const copyPrefix = `${profilesKey}.backup.`;
const copyNumber = /^[1-9][0-9]*$/;
const blankId = "0".repeat(32);

// Takes what is stored as the profile list. A repaired mark alone needs no copy.
export function isCopyDue(text: string | null): boolean {
  const { state } = readProfiles(text);
  return state === "damaged" || state === "newer";
}

// To be called with the stored text before the list is written. False means that
// a copy is due and could not be made: then the list must not be written either.
export function makeDueCopy(storage: BackupStorage, text: string | null): boolean {
  if (text === null || !isCopyDue(text)) {
    return true;
  }
  try {
    if (copyKeys(storage).some((key) => storage.getItem(key) === text)) {
      return true;
    }
    return store(storage, freeKey(storage), text);
  } catch {
    return false;
  }
}

// Replaces an ID that leaves the list by zeros in every copy. The rest of a copy
// stays, because it can hold the ID of another profile. False means that a copy
// may still hold the ID; another call does what is left.
export function blankInCopies(storage: BackupStorage, id: string): boolean {
  try {
    return copyKeys(storage).every((key) => {
      const text = storage.getItem(key) ?? "";
      const blanked = text.replaceAll(id, blankId);
      return blanked === text || store(storage, key, blanked);
    });
  } catch {
    return false;
  }
}

// The numbers can have gaps, so all keys of the storage are looked at. The result
// is complete before anything is written, because a write may change the order.
function copyKeys(storage: BackupStorage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(copyPrefix) && copyNumber.test(key.slice(copyPrefix.length))) {
      keys.push(key);
    }
  }
  return keys;
}

// Asks the storage for each key, so that no existing copy can be overwritten.
function freeKey(storage: BackupStorage): string {
  let number = 1;
  while (storage.getItem(`${copyPrefix}${number}`) !== null) {
    number += 1;
  }
  return `${copyPrefix}${number}`;
}

// Reads the value back, because only a text that is really there counts.
function store(storage: BackupStorage, key: string, text: string): boolean {
  storage.setItem(key, text);
  return storage.getItem(key) === text;
}
