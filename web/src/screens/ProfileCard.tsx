// One stored profile on the start screen: avatar, nickname and cue, and what is the
// matter with it (WR-P1, WR-P2, WR-P4, WR-P5).

import { Control, Cue, Picture, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { nicknameWord } from "../text.ts";
import styles from "./ProfileCard.module.css";
import { cardFace, cardName, isRemoving, removeAgain, removeAgainName, tapCard } from "./picker.ts";

interface ProfileCardProps {
  readonly profile: ProfileHandle;
  readonly mark: number;
}

export function ProfileCard({ profile, mark }: ProfileCardProps) {
  const app = useApp();
  const language = useLanguage();
  const state = useNow(app.cards, () => app.cards.stateOf(profile));
  const lastLooks = useNow(app.cards, () => app.cards.looksOf(profile));
  const isBusy = useNow(app.actions, () => isRemoving(app, profile));
  const face = cardFace(state, lastLooks);
  const { note } = face;
  return (
    <li className={styles.card}>
      <Control
        name={cardName(face, mark, language)}
        isBusy={isBusy}
        onTap={() => tapCard(app, profile)}
      >
        <span className={styles.face}>
          <span className={styles.avatar}>
            <Picture address={face.picture} />
          </span>
          <span>{nicknameWord(face.looks.nickname, language)}</span>
          <Cue mark={mark} />
          {face.isReadAgain && (
            <span className={styles.reading}>
              <Picture address={signs.waiting.picture} />
            </span>
          )}
          {note !== undefined && (
            <span className={styles.note}>
              <span className={styles.signs}>
                {note.sign !== undefined && <Picture address={note.sign.picture} />}
                <Picture address={note.action.picture} />
              </span>
              <span>{note.text[language]}</span>
            </span>
          )}
        </span>
      </Control>
      {face.canRemoveAgain && (
        <Control
          name={removeAgainName(face, mark, language)}
          isBusy={isBusy}
          onTap={() => void removeAgain(app, profile)}
        >
          <span className={styles.again}>
            <Picture address={signs.tryAgain.picture} />
            <span>{signs.tryAgain.name[language]}</span>
          </span>
        </Control>
      )}
    </li>
  );
}
