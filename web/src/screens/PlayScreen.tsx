// The play screen of one level: its number, its board and the editor of its program with, for
// Builder, its code to read, or what went wrong (GR-O1, GR-O3, GR-O4, GR-K5, GR-V1). The app state
// reads the level when the screen is shown, so what stands here is of this visit. The frame shows
// whose level it is and leads back to the map.

import { useRef } from "react";
import { notTranslated } from "../app/code-input.ts";
import { SignControl, useApp, useNow } from "../app/controls.tsx";
import { WaitingSign } from "../app/Frame.tsx";
import { signs } from "../art/index.ts";
import { Board } from "./Board.tsx";
import { CodePreview } from "./CodePreview.tsx";
import styles from "./PlayScreen.module.css";
import { NoteSign, ProgramEditor } from "./ProgramEditor.tsx";
import { playView, screenFrame } from "./play-view.ts";

export function PlayScreen() {
  const { play, place, screens } = useApp();
  const state = useNow(play, play.state);
  const opened = useNow(screens, () => place.level()?.position);
  const { isWaiting, number, note, dropped, board, editor, canReadAgain } = playView(state, opened);
  const area = useRef<HTMLDivElement>(null);

  // The control goes with this tap, so the focus goes into the screen, as on a new one (GR-T5).
  function readAgain() {
    area.current?.closest<HTMLElement>(screenFrame)?.focus({ preventScroll: true });
    play.readAgain();
  }

  return (
    <div
      ref={area}
      className={editor === undefined ? styles.play : `${styles.play} ${styles.withEditor}`}
    >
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
        {note !== undefined && <NoteSign {...note} isLarge />}
        {dropped !== undefined && <NoteSign {...dropped} />}
      </output>
      {board !== undefined && editor !== undefined && (
        <div className={styles.level}>
          <div className={styles.stage}>
            <Board board={board} />
          </div>
          {/* The style puts the code below or beside the program. */}
          <div className={editor.preview === undefined ? styles.plain : styles.withPreview}>
            <ProgramEditor view={editor} onTap={play.edit} />
            {editor.preview !== undefined && <CodePreview text={editor.preview} />}
          </div>
        </div>
      )}
      {canReadAgain && (
        <div className={styles.again}>
          <SignControl sign={signs.tryAgain} withWord onTap={readAgain} />
        </div>
      )}
    </div>
  );
}
