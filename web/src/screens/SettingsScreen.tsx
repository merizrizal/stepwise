// The settings of the open player: a code to show, a code to enter, deleting, and the
// language (WR-T1). The frame shows whose they are and leads to the map and to the start
// screen.

import { useRef } from "react";
import { Control, Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { codeNotice } from "./new-code.ts";
import styles from "./SettingsScreen.module.css";
import {
  hasWords,
  languageNotSaved,
  openCodeEntryFrom,
  openDeletion,
  openShowCode,
  type SettingsVisit,
  saveLanguageAgain,
} from "./settings.ts";

interface SettingsProps {
  readonly visit: SettingsVisit;
}

interface PartProps extends SettingsProps {
  readonly withWord: boolean;
}

export function SettingsScreen({ visit }: SettingsProps) {
  const app = useApp();
  const withWord = hasWords(useNow(app.screens, app.place.pathway));
  return (
    <div className={styles.settings}>
      <CodeNoticeArea visit={visit} />
      <ShowCodeControl visit={visit} withWord={withWord} />
      <div className={styles.others}>
        <SignControl
          sign={signs.enterCode}
          withWord={withWord}
          onTap={() => openCodeEntryFrom(app, visit)}
        />
        <SignControl
          sign={signs.deletePlayer}
          withWord={withWord}
          onTap={() => openDeletion(app, visit)}
        />
      </div>
      {/* Active also while a choice is being saved: the last tap counts (WR-C6, WR-L6). */}
      <LanguageSwitch />
      <LanguageNotice visit={visit} withWord={withWord} />
    </div>
  );
}

// Says what is known about a new code of this player that the child did not wait for. It
// stands above the control that makes another one, and it has no control of its own.
function CodeNoticeArea({ visit }: SettingsProps) {
  const app = useApp();
  const language = useLanguage();
  const notice = useNow(app.codes, () => codeNotice(app, visit.profile));
  return (
    <output className={styles.codePlace}>
      {notice !== undefined && (
        <span className={styles.notice}>
          {notice.signs.map(({ picture }) => (
            <Picture key={picture} address={picture} />
          ))}
          <span className={styles.text}>{notice.text[language]}</span>
        </span>
      )}
    </output>
  );
}

// The largest one, because a code is all that brings a lost player back.
function ShowCodeControl({ visit, withWord }: PartProps) {
  const app = useApp();
  const word = signs.showCode.name[useLanguage()];
  return (
    <div className={styles.code}>
      <Control name={word} onTap={() => openShowCode(app, visit)}>
        <Picture address={signs.showCode.picture} isLarge />
        {withWord && <span>{word}</span>}
      </Control>
    </div>
  );
}

// Says that the language on the screen is not saved with the player, and offers another try.
// During that try it is gone, and the hourglass of the frame is there.
function LanguageNotice({ visit, withWord }: PartProps) {
  const app = useApp();
  const language = useLanguage();
  const place = useRef<HTMLDivElement>(null);
  const isNotSaved = useNow(app.languages, () => app.languages.isNotSaved(visit.profile));
  return (
    <div ref={place} className={styles.place} tabIndex={-1}>
      <div className={isNotSaved ? styles.notice : undefined}>
        {/* There from the beginning, so that a screen reader announces what comes into it. */}
        <output className={styles.said}>
          {isNotSaved && (
            <>
              {languageNotSaved.signs.map(({ picture }) => (
                <Picture key={picture} address={picture} />
              ))}
              <span className={styles.text}>{languageNotSaved.text[language]}</span>
            </>
          )}
        </output>
        {isNotSaved && (
          <SignControl
            sign={signs.tryAgain}
            withWord={withWord}
            onTap={() => {
              // The control goes away with this tap, and the focus would go with it.
              place.current?.focus({ preventScroll: true });
              saveLanguageAgain(app, visit);
            }}
          />
        )}
      </div>
    </div>
  );
}
