// The choice between the two pathways, after a profile was opened or created (WR-W1). The
// one that this profile has opened last has a tick and a thicker line, and says to a screen
// reader that it is chosen (WR-W3). The frame shows whose choice it is.

import { Control, Picture, useApp, useLanguage, useNow } from "../app/controls.tsx";
import type { Visit } from "../app/navigation.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import styles from "./PathwayScreen.module.css";
import { choosePathway, pathwayChoices } from "./pathway-choice.ts";

interface PathwayScreenProps {
  readonly visit: Visit & { readonly profile: ProfileHandle };
}

export function PathwayScreen({ visit }: PathwayScreenProps) {
  const app = useApp();
  const language = useLanguage();
  const reading = useNow(app.shownList, app.shownList.read);
  return (
    <div className={styles.choices}>
      {pathwayChoices(visit.profile, reading, language).map(
        ({ pathway, picture, word, ages, name, isLast }) => (
          <Control
            key={pathway}
            name={name}
            isChosen={isLast}
            onTap={() => choosePathway(app, visit, pathway)}
          >
            <span className={styles.choice}>
              <Picture address={picture} isLarge />
              <span className={styles.word}>{word}</span>
              <span>{ages}</span>
              {isLast && (
                <span className={styles.mark}>
                  <span className={styles.tick} />
                </span>
              )}
            </span>
          </Control>
        ),
      )}
    </div>
  );
}
