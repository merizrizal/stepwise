// What the question before a player is deleted shows, and what the tap on its confirming
// control does (WR-T5 to WR-T7).
//
// Deleting takes all progress for good. So deleteShownPlayer() is the tap on that control, and
// nothing else may call it: no other control, no effect, no timer and no return. Opening the
// question only changes the screen, and leaving it deletes nothing.

import type { Visit } from "../app/navigation.ts";
import type { RemovingResult } from "../app/removing.ts";
import type { AppState, Message } from "../app/state.ts";
import { type Sign, signs } from "../art/index.ts";
import { type Text, translations } from "../translations.ts";
import type { SettingsVisit } from "./settings.ts";

const { deletion: words } = translations;

// The two pictures say without words what the confirming control does (WR-A1).
export const question: { readonly signs: readonly Sign[]; readonly text: Text } = {
  signs: [signs.deletePlayer, signs.progressLost],
  text: words.question,
};

// After a try that did not delete. Each says only what is known.
const notDeleted: Message = { sign: signs.notDeleted, text: words.notDeleted };
const notKnown: Message = { sign: signs.notKnown, text: words.notKnown };

type DeletingApp = Pick<AppState, "messages" | "removing" | "screens">;

export async function deleteShownPlayer(app: DeletingApp, visit: SettingsVisit): Promise<void> {
  // A second tap in the same moment was meant for the question that is gone.
  if (app.screens.shown() !== visit) {
    return;
  }
  app.messages.hide();
  const { result, here } = await app.removing.confirmDeletion();
  if (here) {
    showEnd(app, visit, result);
  }
}

// After a removal the start screen is shown already: without the card, or with a card that
// says that it could not be taken away here. The question is gone then, so there is nothing
// to say for it.
function showEnd({ messages, screens }: DeletingApp, visit: Visit, result: RemovingResult): void {
  switch (result.kind) {
    case "lost":
      messages.show(visit, notKnown);
      return;
    case "refused":
      messages.show(visit, notDeleted);
      return;
    case "not-begun":
      // Nothing was sent. The other reasons show nothing.
      if (result.reason === "newer-data") {
        screens.open("newer-data");
      }
  }
}
