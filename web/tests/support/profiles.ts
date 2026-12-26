// Makes profiles on the server of a test and stores them in a page, as if the app had
// made them there earlier.

import type { Page } from "@playwright/test";
import type { Language, Pathway } from "../../src/keys.ts";
import type { StepwiseServer } from "./server.ts";

export interface MadeProfile {
  readonly nickname: string;
  readonly avatar: string;
  readonly language: Language;
  // A function, so that printing a profile, also by a failed test, does not show its ID.
  id(): string;
  // The recovery code of the creation, which the app drops. A function for the same reason.
  code(): string;
}

// One creation for each language, in this order. They count for the limit of the server.
export async function makeProfiles(
  { origin }: Pick<StepwiseServer, "origin">,
  ...languages: readonly Language[]
): Promise<MadeProfile[]> {
  const made: MadeProfile[] = [];
  for (const language of languages) {
    const answer = await fetch(`${origin}/api/v1/players`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language }),
    });
    // The error of a body that is no JSON would show the beginning of it.
    const body = await answer.json().catch(() => undefined);
    const { player_id: id, recovery_code: code, nickname, avatar } = body ?? {};
    const isWhole = typeof id === "string" && /^[0-9a-f]{32}$/.test(id) && typeof code === "string";
    if (answer.status !== 201 || !isWhole) {
      throw new Error(`No new profile: ${answer.status}`);
    }
    made.push({ nickname, avatar, language, id: () => id, code: () => code });
  }
  return made;
}

export interface StoredEntry {
  readonly profile: Pick<MadeProfile, "id">;
  // The place in the list, from 1, when it is left out.
  readonly mark?: number;
  readonly pathway?: Pathway;
}

export function listOf(entries: readonly StoredEntry[], version = 1): string {
  return JSON.stringify({
    version,
    profiles: entries.map(({ profile, mark, pathway }, at) => ({
      id: profile.id(),
      mark: mark ?? at + 1,
      ...(pathway === undefined ? {} : { pathway }),
    })),
  });
}

// Opens the page, stores the text once and opens the page again. A script that ran at
// every load would hide a list that the app has lost or changed.
export async function openWithList(page: Page, list: string): Promise<void> {
  await page.goto("/");
  await page.evaluate((text) => window.localStorage.setItem("stepwise.profiles", text), list);
  await page.reload();
}

// What the page has stored now. It holds IDs, so a test compares it and never gives it
// to expect().
export function storedList(page: Page): Promise<string | null> {
  return page.evaluate(() => window.localStorage.getItem("stepwise.profiles"));
}
