// Turns what came back for a call into one of four outcomes (WR-C3). Nothing
// here sends anything. Every function is pure, except that an ID goes to the
// function that the caller gives for it.

import { type Language, languages, type Pathway } from "../keys.ts";

// The codes that the server can send, as in internal/api/errors.go. A test
// compares both lists.
export const errorCodes = [
  "invalid_request",
  "unauthorized",
  "level_locked",
  "not_found",
  "unknown_pathway",
  "unknown_level",
  "recovery_failed",
  "method_not_allowed",
  "level_version_outdated",
  "request_too_large",
  "unsupported_media_type",
  "invalid_language",
  "invalid_program",
  "rate_limited",
  "recovery_blocked",
  "internal_error",
] as const;

export type ErrorCode = (typeof errorCodes)[number];

// The two refusals that come with a waiting time.
type LimitCode = "rate_limited" | "recovery_blocked";

// "unknown" stands for a code that this version of the app does not know. The
// text that the server sent for it is not kept.
export type RefusalCode = ErrorCode | "unknown";

export type Refused =
  | { readonly kind: "refused"; readonly code: LimitCode; readonly waitSeconds: number }
  | { readonly kind: "refused"; readonly code: Exclude<RefusalCode, LimitCode> };

export interface Lost {
  readonly kind: "lost";
}

// success: the call did what it is for, and the data was checked.
// not-known: the server has no profile for the ID of this call. After a
//   confirmed delete this takes the ID out of the browser for good (WR-T6), so
//   nothing but the server's own answer may count as this.
// refused: the server did not do it and said why with a code.
// lost: everything else. It is not known whether the server did it (WR-R9).
export type Outcome<T> =
  { readonly kind: "success"; readonly data: T } | { readonly kind: "not-known" } | Refused | Lost;

export interface ReceivedAnswer {
  status: number;
  // The whole body as text, empty when there is none.
  body: string;
  // The Retry-After header, null when there is none.
  retryAfter: string | null;
}

// What one kind of call counts as success.
export interface ExpectedAnswer<T> {
  // The only status of a success. Another one below 300 is no success.
  readonly status: 200 | 201 | 204;
  // Whether the call carries the ID of a profile.
  readonly withBearer: boolean;
  // Gives the checked data, or undefined when the shape is wrong. The body is
  // the parsed value, undefined when the text is no JSON.
  readonly read: (body: unknown) => T | undefined;
}

type Members = Record<string, unknown>;

export function isMembers(value: unknown): value is Members {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const lost: Lost = { kind: "lost" };

// undefined: no answer came, or not all of it, for whatever reason. Never throws
// as long as the given reader does not.
export function readAnswer<T>(
  answer: ReceivedAnswer | undefined,
  expected: ExpectedAnswer<T>,
): Outcome<T> {
  if (answer === undefined) {
    return lost;
  }
  if (answer.status === expected.status) {
    const data = expected.read(parse(answer.body));
    return data === undefined ? lost : { kind: "success", data };
  }
  // After a 5xx it is not known what the server did, whatever code it sends.
  if (answer.status < 400 || answer.status > 499) {
    return lost;
  }
  return readRefusal(answer, expected.withBearer);
}

// Only the envelope of the server with a code is a refusal. A page of a proxy or
// a login page of a school network can have the same status, and it tells
// nothing about the profile or the code.
function readRefusal(
  { status, body, retryAfter }: ReceivedAnswer,
  withBearer: boolean,
): Outcome<never> {
  const envelope = parse(body);
  const error = isMembers(envelope) ? envelope.error : undefined;
  const sent = isMembers(error) ? error.code : undefined;
  if (typeof sent !== "string" || sent === "") {
    return lost;
  }
  const code = errorCodes.find((one) => one === sent) ?? "unknown";
  if (status === 401 && code === "unauthorized" && withBearer) {
    return { kind: "not-known" };
  }
  if (code === "rate_limited" || code === "recovery_blocked") {
    return { kind: "refused", code, waitSeconds: readRetryAfter(retryAfter) };
  }
  return { kind: "refused", code };
}

const defaultWait = 60;

// 23 days. A timer of a browser takes at most 2147483647 ms and runs at once
// when it gets more, so a larger number would end the wait and not prolong it.
const longestWait = 2_000_000;

// The waiting time in whole seconds (WR-C7). The text is checked before it is
// read as a number, because an empty text and "1e3" are numbers as well.
export function readRetryAfter(header: string | null): number {
  if (header === null || !/^[0-9]+$/.test(header)) {
    return defaultWait;
  }
  return Math.min(Number(header), longestWait);
}

// The form of a player ID (ADR 0004 §3.7), the same as in storage/format.ts,
// which would not keep another one. A test compares both.
const playerIdForm = /^[0-9a-f]{32}$/;

function isPlayerId(value: unknown): value is string {
  return typeof value === "string" && playerIdForm.test(value);
}

export interface CreatedProfile<H> {
  readonly profile: H;
  readonly nickname: string;
  readonly avatar: string;
}

// The ID goes to takeIn and only what that gives is in the result. The recovery
// code of the answer is dropped here (WR-S5).
export function creationAnswer<H>(
  takeIn: (playerId: string) => H,
): ExpectedAnswer<CreatedProfile<H>> {
  return {
    status: 201,
    withBearer: false,
    read(body) {
      if (
        !isMembers(body) ||
        !isPlayerId(body.player_id) ||
        typeof body.nickname !== "string" ||
        typeof body.avatar !== "string" ||
        typeof body.recovery_code !== "string"
      ) {
        return undefined;
      }
      return { profile: takeIn(body.player_id), nickname: body.nickname, avatar: body.avatar };
    },
  };
}

export interface RecoveredProfile<H> {
  readonly profile: H;
}

export function recoveryAnswer<H>(
  takeIn: (playerId: string) => H,
): ExpectedAnswer<RecoveredProfile<H>> {
  return {
    status: 200,
    withBearer: false,
    read(body) {
      if (!isMembers(body) || !isPlayerId(body.player_id)) {
        return undefined;
      }
      return { profile: takeIn(body.player_id) };
    },
  };
}

export interface Profile {
  // Keys, which can be newer than this app (WR-P6).
  readonly nickname: string;
  readonly avatar: string;
  readonly language: Language;
}

// The answer to the reading of a profile and to the change of its language.
export const profileAnswer: ExpectedAnswer<Profile> = {
  status: 200,
  withBearer: true,
  read(body) {
    if (
      !isMembers(body) ||
      typeof body.nickname !== "string" ||
      typeof body.avatar !== "string" ||
      typeof body.language !== "string"
    ) {
      return undefined;
    }
    const { nickname, avatar } = body;
    // An unknown language counts as "id" (WR-L4).
    const language = languages.find((one) => one === body.language) ?? "id";
    return { nickname, avatar, language };
  },
};

export interface NewCode {
  readonly recoveryCode: string;
}

// Six characters of the keypad (WR-R2). Another text could not be entered on
// another device, so it is not shown as a code.
const recoveryCodeForm = /^[0-9A-HJKMNP-TV-Z]{6}$/;

export const newCodeAnswer: ExpectedAnswer<NewCode> = {
  status: 200,
  withBearer: true,
  read(body) {
    if (
      !isMembers(body) ||
      typeof body.recovery_code !== "string" ||
      !recoveryCodeForm.test(body.recovery_code)
    ) {
      return undefined;
    }
    return { recoveryCode: body.recovery_code };
  },
};

// The status says it all; the answer has no body.
export const deletionAnswer: ExpectedAnswer<"deleted"> = {
  status: 204,
  withBearer: true,
  read: () => "deleted",
};

const levelStates = ["solved", "current", "locked"] as const;

export type LevelState = (typeof levelStates)[number];

export interface ListedLevel {
  readonly id: string;
  readonly version: number;
  readonly position: number;
  readonly state: LevelState;
  readonly star: boolean;
  // null as long as the level is not solved.
  readonly bestBlocks: number | null;
}

export interface LevelList {
  readonly pathway: Pathway;
  readonly levels: readonly ListedLevel[];
}

export function isWhole(value: unknown, least: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= least;
}

function readLevel(entry: unknown): ListedLevel | undefined {
  if (
    !isMembers(entry) ||
    typeof entry.id !== "string" ||
    entry.id === "" ||
    !isWhole(entry.version, 1) ||
    !isWhole(entry.position, 1) ||
    typeof entry.state !== "string" ||
    typeof entry.star !== "boolean" ||
    !(entry.best_blocks === null || isWhole(entry.best_blocks, 0))
  ) {
    return undefined;
  }
  const { id, version, position, star, best_blocks: bestBlocks } = entry;
  // An unknown state counts as locked (WR-M1).
  const state = levelStates.find((one) => one === entry.state) ?? "locked";
  return { id, version, position, state, star, bestBlocks };
}

// One wrong entry makes the whole list wrong: a map with a gap would look like
// the real one.
export function levelListAnswer(pathway: Pathway): ExpectedAnswer<LevelList> {
  return {
    status: 200,
    withBearer: true,
    read(body) {
      if (!isMembers(body) || body.pathway !== pathway || !Array.isArray(body.levels)) {
        return undefined;
      }
      const levels: ListedLevel[] = [];
      for (const entry of body.levels) {
        const level = readLevel(entry);
        if (level === undefined) {
          return undefined;
        }
        levels.push(level);
      }
      return { pathway, levels };
    },
  };
}

export const healthAnswer: ExpectedAnswer<"ok"> = {
  status: 200,
  withBearer: false,
  read: (body) => (isMembers(body) && body.status === "ok" ? "ok" : undefined),
};
