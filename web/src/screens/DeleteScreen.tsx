// The question before the open player is deleted (WR-T5). The frame shows whose it is, with
// the avatar, the nickname and the cue, and its way back leads to the settings and deletes
// nothing.

import { Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import styles from "./DeleteScreen.module.css";
import { deleteShownPlayer, question } from "./deletion.ts";
import { isRemoving } from "./picker.ts";
import { hasWords, type SettingsVisit } from "./settings.ts";

export function DeleteScreen({ visit }: { readonly visit: SettingsVisit }) {
  const app = useApp();
  const language = useLanguage();
  const withWord = hasWords(useNow(app.screens, app.place.pathway));
  const isBusy = useNow(app.actions, () => isRemoving(app, visit.profile));
  return (
    <div className={styles.question}>
      <div className={styles.what}>
        <div className={styles.signs}>
          {question.signs.map(({ picture, name }) =>
            // Where no words stand below them, the pictures say it to a screen reader.
            withWord ? (
              <Picture key={picture} address={picture} isLarge />
            ) : (
              <Picture key={picture} address={picture} name={name[language]} isLarge />
            ),
          )}
        </div>
        {withWord && <p className={styles.text}>{question.text[language]}</p>}
      </div>
      <div className={styles.confirm}>
        <SignControl
          sign={signs.confirm}
          withWord={withWord}
          isBusy={isBusy}
          onTap={() => void deleteShownPlayer(app, visit)}
        />
      </div>
    </div>
  );
}
