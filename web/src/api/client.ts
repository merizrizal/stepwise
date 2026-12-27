// The only module that calls the server, and the only one that puts the ID of a
// profile into a header (ADR 0004 §3.8). It decides nothing about screens,
// waiting times or storage.

import type { Language, Pathway } from "../keys.ts";
import { type Program, wireForm } from "../play/program.ts";
import type { Clock } from "../storage/locks.ts";
import { handleOfId, idOfHandle, type ProfileHandle } from "../storage/profiles.ts";
import {
  type CreatedProfile,
  creationAnswer,
  deletionAnswer,
  type ExpectedAnswer,
  healthAnswer,
  type LevelList,
  levelListAnswer,
  type NewCode,
  newCodeAnswer,
  type Outcome,
  type Profile,
  profileAnswer,
  type ReceivedAnswer,
  type RecoveredProfile,
  readAnswer,
  recoveryAnswer,
} from "./outcome.ts";
import { type JudgedRun, type Level, levelAnswer, runAnswer } from "./play-answers.ts";

// Sends one request, as the browser's own function does.
export type Send = (address: string, options: RequestInit) => Promise<Response>;

// The server gives up writing an answer after 20 s. A call that changes something
// waits longer, so that the app does not give up on an answer that still comes.
const changeLimit = 25_000;
const readLimit = 15_000;

// Every call sends at most one request and always ends, with an outcome and never
// with an error. It repeats nothing (WR-C4, WR-C5).
//
// The signal ends a call early, and its outcome is then "lost". A request that
// changes something may have reached the server all the same.
export interface ApiClient {
  // The next two take no signal: the server can have made the profile or used the
  // code up already, and an ended call would lose the ID. The handle that they give
  // is not stored yet. The recovery code of a new profile is not in the result
  // (WR-S5).
  createProfile(language: Language): Promise<Outcome<CreatedProfile<ProfileHandle>>>;
  recoverProfile(code: string): Promise<Outcome<RecoveredProfile<ProfileHandle>>>;
  readProfile(profile: ProfileHandle, ending?: AbortSignal): Promise<Outcome<Profile>>;
  saveLanguage(
    profile: ProfileHandle,
    language: Language,
    ending?: AbortSignal,
  ): Promise<Outcome<Profile>>;
  // The code that was made before stops working, also when the answer is lost.
  makeNewCode(profile: ProfileHandle, ending?: AbortSignal): Promise<Outcome<NewCode>>;
  deleteProfile(profile: ProfileHandle, ending?: AbortSignal): Promise<Outcome<"deleted">>;
  readLevels(
    profile: ProfileHandle,
    pathway: Pathway,
    ending?: AbortSignal,
  ): Promise<Outcome<LevelList>>;
  // Gives the latest version of the level.
  readLevel(profile: ProfileHandle, id: string, ending?: AbortSignal): Promise<Outcome<Level>>;
  // Takes no signal: a run is not ended when the child leaves, because its answer can
  // still mark a card (ADR 0005 §3.6). The level is the one that was read, so that the
  // run names the version of that reading (GR-O2).
  runProgram(profile: ProfileHandle, level: Level, program: Program): Promise<Outcome<JudgedRun>>;
  checkHealth(ending?: AbortSignal): Promise<Outcome<"ok">>;
}

export interface ClientParts {
  // Only tests give one. The app leaves it out and so has no other way to the server
  // than the calls above.
  readonly send?: Send;
  readonly clock: Clock;
}

interface Call<T> {
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  readonly address: string;
  readonly expected: ExpectedAnswer<T>;
  readonly profile?: ProfileHandle;
  readonly content?:
    | { readonly language: Language }
    | { readonly code: string }
    | { readonly level_id: string; readonly level_version: number; readonly program: Program };
  readonly ending?: AbortSignal | undefined;
}

// The browser refuses its own function when it is called as a member of another
// object, so it is called on its own.
const browserSend: Send = (address, options) => fetch(address, options);

export function apiClient({ send = browserSend, clock }: ClientParts): ApiClient {
  // Gives undefined for every call without a whole answer in time. The reason is
  // dropped, because the text of an error can hold a header and so the ID.
  function exchange(
    address: string,
    options: RequestInit,
    limit: number,
    ending: AbortSignal | undefined,
  ): Promise<ReceivedAnswer | undefined> {
    return new Promise((resolve) => {
      const request = new AbortController();
      // Only the first end counts, so a late answer changes nothing.
      const end = (answer: ReceivedAnswer | undefined) => {
        clock.clearTimeout(timer);
        ending?.removeEventListener("abort", giveUp);
        resolve(answer);
      };
      const giveUp = () => {
        end(undefined);
        request.abort();
      };
      // Covers the body as well, which can stop after the headers have come.
      const timer = clock.setTimeout(giveUp, limit);
      ending?.addEventListener("abort", giveUp);
      const ask = async () => {
        const response = await send(address, { ...options, signal: request.signal });
        const body = await response.text();
        return { status: response.status, body, retryAfter: response.headers.get("Retry-After") };
      };
      ask().then(end, () => end(undefined));
    });
  }

  async function call<T>(one: Call<T>): Promise<Outcome<T>> {
    const { method, address, expected, profile, content, ending } = one;
    const headers: Record<string, string> = {};
    // The same member decides what a 401 means, so the two cannot differ.
    if (expected.withBearer) {
      const id = profile === undefined ? undefined : idOfHandle(profile);
      if (id === undefined) {
        return readAnswer(undefined, expected);
      }
      headers.Authorization = `Bearer ${id}`;
    }
    if (ending?.aborted) {
      return readAnswer(undefined, expected);
    }
    const options: RequestInit = {
      method,
      headers,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    };
    if (content !== undefined) {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(content);
    }
    const limit = method === "GET" ? readLimit : changeLimit;
    return readAnswer(await exchange(address, options, limit, ending), expected);
  }

  const players = "/api/v1/players";
  const me = `${players}/me`;

  return {
    createProfile: (language) =>
      call({
        method: "POST",
        address: players,
        expected: creationAnswer(handleOfId),
        content: { language },
      }),
    recoverProfile: (code) =>
      call({
        method: "POST",
        address: `${players}/recover`,
        expected: recoveryAnswer(handleOfId),
        content: { code },
      }),
    readProfile: (profile, ending) =>
      call({ method: "GET", address: me, expected: profileAnswer, profile, ending }),
    saveLanguage: (profile, language, ending) =>
      call({
        method: "PATCH",
        address: me,
        expected: profileAnswer,
        profile,
        content: { language },
        ending,
      }),
    makeNewCode: (profile, ending) =>
      call({
        method: "POST",
        address: `${me}/recovery-code`,
        expected: newCodeAnswer,
        profile,
        ending,
      }),
    deleteProfile: (profile, ending) =>
      call({ method: "DELETE", address: me, expected: deletionAnswer, profile, ending }),
    readLevels: (profile, pathway, ending) =>
      call({
        method: "GET",
        address: `/api/v1/pathways/${pathway}/levels`,
        expected: levelListAnswer(pathway),
        profile,
        ending,
      }),
    readLevel: (profile, id, ending) =>
      call({
        method: "GET",
        // Encoded, so that a slash or a question mark in an ID cannot change the address.
        address: `/api/v1/levels/${encodeURIComponent(id)}`,
        expected: levelAnswer(id),
        profile,
        ending,
      }),
    runProgram: (profile, level, program) => {
      // The answer is read against what was sent.
      const sent = wireForm(program);
      return call({
        method: "POST",
        address: "/api/v1/runs",
        expected: runAnswer(level, sent),
        profile,
        content: { level_id: level.id, level_version: level.version, program: sent },
      });
    },
    checkHealth: (ending) =>
      call({ method: "GET", address: "/healthz", expected: healthAnswer, ending }),
  };
}
