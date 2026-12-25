// Code entry: six places, a keypad of the 32 characters of a code, "erase" and "send"
// (WR-R2, WR-R3). There is no field to write in, and nothing listens to a keyboard: the keys
// are controls like all others. What is entered stands in the text of the places, and in no
// attribute and no name. A translation service is asked to leave those characters and the
// ones on the keys as they are.

import { codeKeys, codePlaces, notTranslated } from "../app/code-input.ts";
import { Control, SignControl, useApp, useNow } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import styles from "./CodeEntryScreen.module.css";
import { isComplete, sendCode } from "./code-entry.ts";
import { hasWords } from "./settings.ts";
import { isCreating } from "./start.ts";

export function CodeEntryScreen() {
  const app = useApp();
  const { input, actions, screens, place } = app;
  const entered = useNow(input, input.characters);
  // From the start screen no pathway is known, so the pictures have to do alone.
  const withWord = hasWords(useNow(screens, place.pathway));
  // A creation and a recovery are one action, so "send" also rests while a creation runs.
  const isRunning = useNow(actions, () => isCreating(app));
  const { recovery } = app.adding.waits;
  const isWaiting = useNow(recovery, recovery.isWaiting);
  return (
    <div className={styles.entry}>
      <ol className={styles.places} translate={notTranslated}>
        {codePlaces(entered).map(({ place, character }) => (
          <li key={place} className={character === "" ? styles.empty : undefined}>
            {character}
          </li>
        ))}
      </ol>
      <div className={styles.keys}>
        {codeKeys.map(({ character, lookAlikes, name }) => (
          <Control key={character} name={name} onTap={() => input.press(character)}>
            <span className={styles.face} translate={notTranslated}>
              <span>{character}</span>
              {lookAlikes !== "" && <span className={styles.lookAlikes}>{lookAlikes}</span>}
            </span>
          </Control>
        ))}
      </div>
      <div className={styles.ends}>
        <SignControl sign={signs.erase} withWord={withWord} onTap={() => input.erase()} />
        <SignControl
          sign={signs.send}
          withWord={withWord}
          isBusy={isRunning || isWaiting}
          isOff={!isComplete(entered)}
          onTap={() => void sendCode(app)}
        />
      </div>
    </div>
  );
}
