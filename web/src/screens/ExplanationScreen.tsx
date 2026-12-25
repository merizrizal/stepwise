// The one screen for everything that explains why nothing was sent or saved: a full
// browser, no storage, a newer list, unreadable data and a player that is not saved.

import { Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import type { Visit } from "../app/navigation.ts";
import { signs } from "../art/index.ts";
import styles from "./ExplanationScreen.module.css";
import { explanationOf } from "./explanations.ts";
import { isCreating } from "./start.ts";

export function ExplanationScreen({ visit }: { readonly visit: Visit }) {
  const app = useApp();
  const language = useLanguage();
  const reading = useNow(app.shownList, app.shownList.read);
  const isBusy = useNow(app.actions, () => isCreating(app));
  const explanation = explanationOf(visit, reading, isBusy);
  if (explanation === undefined) {
    return <Picture address={signs.neutral.picture} name={signs.neutral.name[language]} isLarge />;
  }
  return (
    <div className={styles.explanation}>
      <div className={styles.what}>
        <div className={styles.signs}>
          {explanation.pictures.map(({ picture }) => (
            <Picture key={picture} address={picture} isLarge />
          ))}
        </div>
        <p className={styles.text}>{explanation.text[language]}</p>
      </div>
      <div className={styles.controls}>
        {explanation.controls.map(({ sign, place, onTap }) => (
          <div key={place} className={styles[place]}>
            <SignControl
              sign={sign}
              withWord
              isBusy={isBusy}
              onTap={() => onTap(app, visit, window.location)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
