// The warning before a new recovery code, and the screen that shows the code until it is
// left (WR-T2, WR-T3). The frame shows whose code it is, and its way back leads to the
// settings and sends nothing.

import { notTranslated } from "../app/code-input.ts";
import { Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { type Sign, signs } from "../art/index.ts";
import { isMakingCode, makeCode, placesOf, warning } from "./new-code.ts";
import styles from "./ShowCodeScreen.module.css";
import { hasWords, type SettingsVisit } from "./settings.ts";

export function ShowCodeScreen({ visit }: { readonly visit: SettingsVisit }) {
  const app = useApp();
  const language = useLanguage();
  const withWord = hasWords(useNow(app.screens, app.place.pathway));
  const isBusy = useNow(app.actions, () => isMakingCode(app, visit.profile));
  const { sign, text } = warning;
  return (
    <div className={styles.warning}>
      <div className={styles.what}>
        {withWord ? (
          <>
            <Picture address={sign.picture} isLarge />
            <p className={styles.text}>{text[language]}</p>
          </>
        ) : (
          <Picture address={sign.picture} name={sign.name[language]} isLarge />
        )}
      </div>
      <SignControl
        sign={signs.confirm}
        withWord={withWord}
        isBusy={isBusy}
        onTap={() => void makeCode(app, visit)}
      />
    </div>
  );
}

// The code stands in the text of this screen and nowhere else: in no attribute, no name and
// no key. Nothing here copies it, and a translation service is asked to leave it as it is.
export function CodeScreen() {
  const { codes } = useApp();
  const language = useLanguage();
  const code = useNow(codes, codes.shownCode);
  if (code === undefined) {
    return <Picture address={signs.neutral.picture} name={signs.neutral.name[language]} isLarge />;
  }
  return (
    <div className={styles.shown}>
      <ol className={styles.code} translate={notTranslated}>
        {placesOf(code).map(({ place, character }) => (
          <li key={place} className={styles.character}>
            {character}
          </li>
        ))}
      </ol>
      <div className={styles.hints}>
        <Hint sign={signs.writeDown} />
        <Hint sign={signs.worksOnce} />
      </div>
    </div>
  );
}

function Hint({ sign }: { readonly sign: Sign }) {
  const { screens, place } = useApp();
  const word = sign.name[useLanguage()];
  return hasWords(useNow(screens, place.pathway)) ? (
    <span className={styles.hint}>
      <Picture address={sign.picture} isLarge />
      <span>{word}</span>
    </span>
  ) : (
    <Picture address={sign.picture} name={word} isLarge />
  );
}
