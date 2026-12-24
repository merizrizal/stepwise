// The stored text of the profile list (ADR 0004 §3.7). Both directions are pure
// functions; reading and writing the storage itself is done elsewhere.

import { type Pathway, pathways } from "../keys.ts";

export const profilesKey = "stepwise.profiles";

export interface StoredProfile {
  id: string;
  // Selects the second cue of the card. No two profiles of a list share it.
  mark: number;
  // The pathway that was opened last.
  pathway?: Pathway;
}

// nothing: there is no stored value.
// fine: every ID of the text is used. A mark may have been given a free number,
//   and a repeated ID or an unknown pathway may have been left out.
// damaged: the text or a part of it cannot be used, so it may hold an ID that is
//   not in the result.
// newer: a later version of the app wrote the text.
// With "damaged" and "newer" the text must not be overwritten without a copy.
export type ReadState = "nothing" | "fine" | "damaged" | "newer";

export interface ReadResult {
  state: ReadState;
  // The usable entries in stored order, whatever the state is.
  profiles: StoredProfile[];
}

const version = 1;
const idForm = /^[0-9a-f]{32}$/;

type Members = Record<string, unknown>;

function isMembers(value: unknown): value is Members {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMark(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The lowest number from 1 that is not among the given marks.
export function lowestFreeMark(marks: Iterable<number>): number {
  const taken = new Set(marks);
  let mark = 1;
  while (taken.has(mark)) {
    mark += 1;
  }
  return mark;
}

// Never throws, whatever the text is.
export function readProfiles(text: string | null): ReadResult {
  if (text === null) {
    return { state: "nothing", profiles: [] };
  }
  const value = parse(text);
  const list = isMembers(value) ? value : {};
  const writtenVersion = list.version;
  const entries: unknown[] = Array.isArray(list.profiles) ? list.profiles : [];

  const used = new Map<string, Members>();
  let allUsable = Array.isArray(list.profiles);
  for (const entry of entries) {
    if (!isMembers(entry) || typeof entry.id !== "string" || !idForm.test(entry.id)) {
      allUsable = false;
    } else if (!used.has(entry.id)) {
      used.set(entry.id, entry);
    }
  }

  const profiles = toProfiles(used);
  if (
    typeof writtenVersion === "number" &&
    Number.isInteger(writtenVersion) &&
    writtenVersion > version
  ) {
    return { state: "newer", profiles };
  }
  return { state: writtenVersion === version && allUsable ? "fine" : "damaged", profiles };
}

// Valid marks are settled for all entries before a free number is given out.
// Otherwise a new number could be one that a later entry holds, and the card of
// that profile would change its cue (WR-P2).
function toProfiles(entries: ReadonlyMap<string, Members>): StoredProfile[] {
  const marks = new Map<string, number>();
  const taken = new Set<number>();
  for (const [id, { mark }] of entries) {
    if (isMark(mark) && !taken.has(mark)) {
      marks.set(id, mark);
      taken.add(mark);
    }
  }

  return [...entries].map(([id, entry]) => {
    const mark = marks.get(id) ?? lowestFreeMark(taken);
    taken.add(mark);
    const pathway = pathways.find((one) => one === entry.pathway);
    return pathway === undefined ? { id, mark } : { id, mark, pathway };
  });
}

// Names the members one by one, so that nothing else can be stored (WR-K1).
export function writeProfiles(profiles: readonly StoredProfile[]): string {
  return JSON.stringify({
    version,
    profiles: profiles.map(({ id, mark, pathway }) => ({ id, mark, pathway })),
  });
}
