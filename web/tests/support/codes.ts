// Recovery codes in a browser test: using them up on the real server, making another one and
// entering one on code entry, without printing any.
//
// A real code is a function, so that printing what holds it shows nothing. It never becomes
// part of a locator or of an assertion: a failed one prints both, and Playwright writes the
// page of a failed test into a file.

import type { Page } from "@playwright/test";
import type { MadeProfile } from "./profiles.ts";
import type { StepwiseServer } from "./server.ts";

export type Code = () => string;

export const recoverPath = "/api/v1/players/recover";

type WithOrigin = Pick<StepwiseServer, "origin">;

export interface Recovery {
  readonly status: number;
  readonly error: unknown;
  // Whether the server gave the ID of this profile. Yes or no.
  isFor(profile: Pick<MadeProfile, "id">): boolean;
}

// Uses a code up, as another device would. It asks the server directly.
export async function useCode({ origin }: WithOrigin, code: Code): Promise<Recovery> {
  const answer = await fetch(`${origin}${recoverPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code() }),
  });
  // The error of a body that is no JSON would show the beginning of it.
  const body = await answer.json().catch(() => undefined);
  return {
    status: answer.status,
    error: body?.error?.code,
    isFor: (profile) => body?.player_id === profile.id(),
  };
}

// Another code for a stored player, as "show code" makes it on another device. The one before
// it ends.
export async function replaceCode(
  { origin }: WithOrigin,
  profile: Pick<MadeProfile, "id">,
): Promise<Code> {
  const answer = await fetch(`${origin}/api/v1/players/me/recovery-code`, {
    method: "POST",
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  const body = await answer.json().catch(() => undefined);
  const code = body?.recovery_code;
  if (answer.status !== 200 || typeof code !== "string") {
    throw new Error(`No new code: ${answer.status}`);
  }
  return () => code;
}

// Takes every try that the server gives one address, with codes that are made up, and tells
// the seconds that it asks to wait then.
export async function useUpTries(server: WithOrigin): Promise<number> {
  for (let tries = 0; tries < 45; tries += 1) {
    const answer = await fetch(`${server.origin}${recoverPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "ZZZZZZ" }),
    });
    await answer.arrayBuffer();
    if (answer.status === 429) {
      return Number(answer.headers.get("retry-after"));
    }
  }
  throw new Error("The server went on to check codes.");
}

// The code that stands on the screen of "show code".
export async function shownCode(page: Page): Promise<Code> {
  const code = await page.evaluate(() =>
    [...document.querySelectorAll("main ol > li")].map((one) => one.textContent).join(""),
  );
  if (!/^[0-9A-HJKMNP-TV-Z]{6}$/.test(code)) {
    throw new Error("No code is shown.");
  }
  return () => code;
}

// Taps the keys of a code on code entry. It happens within the page, because a locator of a
// key is named after a character, and an error of Playwright prints the locator.
export async function typeCode(page: Page, code: Code): Promise<void> {
  const isTyped = await page
    .evaluate((characters) => {
      const controls = [...document.querySelectorAll<HTMLButtonElement>("main button")];
      return [...characters].every((character) => {
        // The name of a key begins with what it enters.
        const key = controls.find(
          (one) => one.getAttribute("aria-label")?.split(",")[0] === character,
        );
        key?.click();
        return key !== undefined;
      });
    }, code())
    .catch(() => false);
  if (!isTyped) {
    throw new Error("The code could not be typed on the keys.");
  }
}

// Whether the six places of code entry hold just this code. Yes or no.
export function placesHold(page: Page, code: Code): Promise<boolean> {
  return page.evaluate(
    (wanted) =>
      [...document.querySelectorAll("main ol > li")].map((one) => one.textContent).join("") ===
      wanted,
    code(),
  );
}
