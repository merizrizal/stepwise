// The start screen: the stored players to pick from (WR-P1), Play or another player, code
// entry and the language (WR-S1, WR-S8, WR-R1, WR-L8). Showing it creates nothing and has
// no effect of its own.

import { Control, Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { ProfileCard } from "./ProfileCard.tsx";
import styles from "./StartScreen.module.css";
import { createPlayer, creationSign, isCreating, openCodeEntry } from "./start.ts";

export function StartScreen() {
  const app = useApp();
  // All of them, in stored order, also when they are more than a browser should have
  // (WR-F4). The mark is unique, and it is no secret as the ID is.
  const { profiles } = useNow(app.shownList, app.shownList.read);
  const hasPlayers = profiles.length > 0;
  return (
    <div className={styles.start}>
      {hasPlayers && (
        <ul className={styles.players}>
          {profiles.map(({ handle, mark }) => (
            <ProfileCard key={mark} profile={handle} mark={mark} />
          ))}
        </ul>
      )}
      <div className={hasPlayers ? styles.more : styles.first}>
        <CreationControl isLarge={!hasPlayers} />
        <SignControl sign={signs.enterCode} withWord onTap={() => openCodeEntry(app)} />
      </div>
      <LanguageSwitch />
    </div>
  );
}

function CreationControl({ isLarge }: { readonly isLarge: boolean }) {
  const app = useApp();
  const { creation } = app.adding.waits;
  const isRunning = useNow(app.actions, () => isCreating(app));
  const isWaiting = useNow(creation, creation.isWaiting);
  const sign = creationSign(useNow(app.shownList, app.shownList.read));
  const word = sign.name[useLanguage()];
  return (
    <div className={isLarge ? styles.creation : undefined}>
      <Control name={word} isBusy={isRunning || isWaiting} onTap={() => void createPlayer(app)}>
        <Picture address={sign.picture} isLarge={isLarge} />
        <span>{word}</span>
      </Control>
    </div>
  );
}
