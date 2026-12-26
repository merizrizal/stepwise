// The question before the card of a profile that the server does not know is taken away
// (WR-P5). The frame shows whose card it is, and its way back changes nothing.

import { Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import type { Visit } from "../app/navigation.ts";
import { signs } from "../art/index.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { confirmRemoval, isRemoving, removalQuestion } from "./picker.ts";
import styles from "./RemoveCardScreen.module.css";

interface RemoveCardScreenProps {
  readonly visit: Visit & { readonly profile: ProfileHandle };
}

export function RemoveCardScreen({ visit: { profile } }: RemoveCardScreenProps) {
  const app = useApp();
  const language = useLanguage();
  const question = removalQuestion(useNow(app.cards, () => app.cards.stateOf(profile)));
  const isBusy = useNow(app.actions, () => isRemoving(app, profile));
  if (question === undefined) {
    return <Picture address={signs.neutral.picture} name={signs.neutral.name[language]} isLarge />;
  }
  return (
    <div className={styles.question}>
      <div className={styles.what}>
        <div className={styles.signs}>
          <Picture address={question.sign.picture} isLarge />
          <Picture address={signs.removeCard.picture} isLarge />
        </div>
        <p className={styles.text}>{question.text[language]}</p>
      </div>
      <div className={styles.confirm}>
        <SignControl
          sign={signs.confirm}
          withWord
          isBusy={isBusy}
          onTap={() => void confirmRemoval(app)}
        />
      </div>
    </div>
  );
}
