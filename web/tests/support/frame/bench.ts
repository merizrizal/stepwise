// What a browser test of the frame can reach in its page: the app with a replaced client,
// and some actions that the made-up screens start. It is not part of the app.

import { FakeClient } from "../../../src/app/fakes.ts";
import type { OtherScreen, ProfileScreen, ScreenName, Visit } from "../../../src/app/navigation.ts";
import { appState } from "../../../src/app/state.ts";
import { signs } from "../../../src/art/index.ts";
import { translations } from "../../../src/translations.ts";

const fake = new FakeClient();
const app = appState(window, fake.client);

export const bench = {
  app,
  fake,
  // The screen "level" throws while it is drawn.
  hasFault: false,
  // How often makeCode() was called, whatever came of it.
  taps: 0,

  // With the place of a profile in the list, or without one.
  open(screen: ScreenName, at?: number): void {
    const profile = at === undefined ? undefined : app.shownList.read().profiles[at]?.handle;
    if (profile === undefined) {
      app.screens.open(screen as OtherScreen);
    } else {
      app.screens.open(screen as ProfileScreen, profile);
    }
  },

  say(): void {
    const { recoveryFailed: text } = translations.errors;
    app.messages.show(app.screens.shown(), { sign: signs.codeNotWorking, text });
  },

  isAdding: () => app.actions.isRunning("adding", "new-profile"),

  play(): void {
    void app.adding.create();
  },

  isMaking(profile: Visit["profile"]): boolean {
    return profile !== undefined && app.actions.isRunning("new-code", profile);
  },

  async makeCode(visit: Visit): Promise<void> {
    bench.taps += 1;
    app.messages.hide();
    const { result, here } = await app.codes.make();
    if (here && result.kind === "lost") {
      app.messages.show(visit, { sign: signs.noCode, text: translations.errors.general });
    }
  },
};

declare global {
  interface Window {
    bench: typeof bench;
  }
}

window.bench = bench;
