// The play screen of one level: its number and its board, or what went wrong (GR-O1, GR-O3, GR-O4).
// The app state reads the level when the screen is shown, so what stands here is of this visit. The
// frame shows whose level it is and leads back to the map.

import { useRef } from "react";
import { notTranslated } from "../app/code-input.ts";
import { Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { WaitingSign } from "../app/Frame.tsx";
import { signs } from "../art/index.ts";
import { Board } from "./Board.tsx";
import styles from "./PlayScreen.module.css";
import { type PlayView, playView, screenFrame } from "./play-view.ts";

export function PlayScreen() {
  const { level, place, screens } = useApp();
  const state = useNow(level, level.state);
  const opened = useNow(screens, () => place.level()?.position);
  const { isWaiting, number, note, board, canReadAgain } = playView(state, opened);
  const area = useRef<HTMLDivElement>(null);

  // The control goes with this tap, so the focus goes into the screen, as on a new one (GR-T5).
  function readAgain() {
    area.current?.closest<HTMLElement>(screenFrame)?.focus({ preventScroll: true });
    level.readAgain();
  }

  return (
    <div ref={area} className={styles.play}>
      {/* A numeral, and no character of a code. */}
      {number !== undefined && (
        <p className={styles.number} translate={notTranslated}>
          {number}
        </p>
      )}
      {/* There from the beginning, so that a screen reader announces what comes into it. */}
      <output className={styles.news}>
        {isWaiting && (
          <span className={styles.waiting}>
            <WaitingSign />
          </span>
        )}
        {note !== undefined && <Note {...note} />}
      </output>
      {board !== undefined && <Board board={board} />}
      {canReadAgain && (
        <div className={styles.again}>
          <SignControl sign={signs.tryAgain} withWord onTap={readAgain} />
        </div>
      )}
    </div>
  );
}

function Note({ sign, text }: NonNullable<PlayView["note"]>) {
  const language = useLanguage();
  return text === undefined ? (
    <Picture address={sign.picture} name={sign.name[language]} isLarge />
  ) : (
    <>
      <Picture address={sign.picture} isLarge />
      <span>{text[language]}</span>
    </>
  );
}
