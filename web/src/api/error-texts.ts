// The text for a child after a call that did not work (WR-C3). A code never
// becomes a text, also not a part of one.

import type { Language } from "../keys.ts";
import { type ErrorText, translations } from "../translations.ts";
import type { ErrorCode, Lost, RefusalCode, Refused } from "./outcome.ts";

// The refusals that need words of their own (WR-S7, WR-R8).
export const ownTexts = {
  recovery_failed: "recoveryFailed",
  rate_limited: "rateLimited",
  recovery_blocked: "recoveryBlocked",
} as const satisfies Partial<Record<ErrorCode, ErrorText>>;

// The codes that share the general text on purpose. None of them tells a child
// anything to do other than to try again.
export const generalCodes = [
  // With a bearer this is no refusal but the outcome "not-known", which has a
  // card of its own (WR-P5). The calls without a bearer do not get it.
  "unauthorized",
  // The server failed. This always comes with a status that makes the answer
  // lost, and lost answers have the general text as well.
  "internal_error",
  // The app would have to send something that it never sends.
  "invalid_request",
  "not_found",
  "unknown_pathway",
  "method_not_allowed",
  "request_too_large",
  "unsupported_media_type",
  "invalid_language",
  // Answers to calls that the app does not make.
  "level_locked",
  "unknown_level",
  "level_version_outdated",
  "invalid_program",
] as const satisfies readonly ErrorCode[];

// The general text also serves an unknown code and every lost answer. A screen
// that has more to say about a lost answer has a text of its own.
export function errorText(failure: Refused | Lost, language: Language): string {
  const own: Partial<Record<RefusalCode, ErrorText>> = ownTexts;
  const name = failure.kind === "refused" ? own[failure.code] : undefined;
  return translations.errors[name ?? "general"][language];
}
