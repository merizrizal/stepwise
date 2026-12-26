// Both languages, each by its own name in its own words (WR-L8). The current one has the
// tick, a thicker line, and says to a screen reader that it is chosen.

import { Control, Picture, useApp, useLanguage } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import { languages } from "../keys.ts";
import { translations } from "../translations.ts";
import styles from "./LanguageSwitch.module.css";

export function LanguageSwitch() {
  const app = useApp();
  const shown = useLanguage();
  return (
    <fieldset className={styles.languages} aria-label={signs.languages.name[shown]}>
      <Picture address={signs.languages.picture} />
      {languages.map((language) => {
        const name = translations.languages[language][shown];
        const isShown = language === shown;
        return (
          <Control
            key={language}
            name={name}
            language={language}
            isChosen={isShown}
            onTap={() => app.languages.choose(language)}
          >
            <span className={styles.choice}>
              <span className={styles.place}>{isShown && <span className={styles.tick} />}</span>
              <span>{name}</span>
            </span>
          </Control>
        );
      })}
    </fieldset>
  );
}
