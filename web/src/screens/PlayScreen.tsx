// The play screen of one level: its number, its board with the controls of a run and the place of
// the result, and the editor of its program with, for Builder, its code to read, or what went wrong
// (GR-O1, GR-O3, GR-O4, GR-K5, GR-V1, GR-R1, GR-A9). A result takes the focus and comes into the
// window with the place that it marks (GR-F6, GR-T5). Beside a success stand "play again" and the
// next level (GR-S4 to GR-S7). The app state reads the level when the screen
// is shown, so what stands here is of this visit. The frame shows whose level it is, leads back to
// the map and says why a run gave nothing to play. The screen then shows its top, where those words
// stand, and offers to read a level of an older version again (GR-R4).

import { type MouseEvent, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { notTranslated } from "../app/code-input.ts";
import { SignControl, useApp, useNow } from "../app/controls.tsx";
import { WaitingSign } from "../app/Frame.tsx";
import { signs } from "../art/index.ts";
import { Board } from "./Board.tsx";
import { CodePreview } from "./CodePreview.tsx";
import styles from "./PlayScreen.module.css";
import { NoteSign, ProgramEditor } from "./ProgramEditor.tsx";
import {
  awakeButton,
  buttonSelector,
  fromTheTop,
  hasResult,
  intoView,
  markedPlace,
  playView,
  type RunTap,
  screenFrame,
} from "./play-view.ts";
import { Result } from "./Result.tsx";
import { RunControls } from "./RunControls.tsx";

export function PlayScreen() {
  const { play, place, screens, next } = useApp();
  const state = useNow(play, play.state);
  const opened = useNow(screens, () => place.level()?.position);
  const view = playView(state, opened, useNow(next, next.state));
  const { isWaiting, number, note, dropped, board, editor, controls, result, canReadAgain } = view;
  const { waysOn } = view;
  const hasNotice = view.hasNotice === true;
  const onward = waysOn?.next;
  const isHint = view.isHint === true;
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const outcome = useRef<HTMLDivElement>(null);

  // The tap can begin a playback, so the board and its controls come into the window at once, with
  // the place of the result where there is room for it (GR-A9). First the change is drawn, which
  // can take a message away that stood above. A tap that ends with a result, as a skip does, has
  // brought that into view already, and the board may then stay out of the window (GR-F6).
  function tapRun(tap: RunTap) {
    flushSync(() => play[tap]());
    if (!hasResult(play.state())) {
      outcome.current?.scrollIntoView(intoView);
      stage.current?.scrollIntoView(intoView);
    }
  }

  // To a control of the run: the first one that has something to do, else the first one.
  function focusRun() {
    const control =
      stage.current?.querySelector<HTMLElement>(awakeButton) ??
      stage.current?.querySelector<HTMLElement>(buttonSelector);
    control?.focus({ preventScroll: true });
  }

  // The control goes with this tap, so the focus goes to Run, which comes into the window with the
  // board (GR-S7, GR-T5).
  function playAgain() {
    flushSync(() => play.playAgain());
    focusRun();
    stage.current?.scrollIntoView(intoView);
  }

  // Each time a result is shown, the focus goes to it, so that a screen reader says it, and it
  // comes into the window, and then the place that it marks (GR-A8, GR-F6, GR-T5). When the
  // result goes while the focus is in it, the focus goes to a control of the run.
  const isShown = result !== undefined;
  useLayoutEffect(() => {
    const box = outcome.current;
    const hadFocus = box !== null && document.activeElement === box;
    if (isShown) {
      // A tap on its empty place can have given it the focus before: taken anew, it is said.
      if (hadFocus) {
        box.blur();
      }
      box?.focus({ preventScroll: true });
      box?.scrollIntoView(intoView);
      area.current?.querySelector(markedPlace)?.scrollIntoView(intoView);
    } else if (hadFocus) {
      focusRun();
    }
  }, [isShown]);

  // When a run gave nothing to play, the words for it and what the child can do then come into
  // the window, wherever in a long program the child is (GR-R4). The focus stays where it is, and
  // nothing moves at a later change.
  useLayoutEffect(() => {
    if (hasNotice) {
      area.current?.closest(screenFrame)?.scrollIntoView(fromTheTop);
    }
  }, [hasNotice]);

  // A button that lies in part under the hint comes out when it is tapped (WR-A5), also one that
  // the tap moved there, as a choice moves the place of the next block. It is looked at once the
  // change is drawn.
  function uncover({ target }: MouseEvent) {
    const button = (target as Element).closest(buttonSelector);
    if (!isHint || button === null) {
      return;
    }
    requestAnimationFrame(() => {
      // Nothing to come out from under once the tap has taken the hint away.
      const hint = outcome.current?.firstElementChild?.getBoundingClientRect();
      const { top, right, bottom, left } = button.getBoundingClientRect();
      if (
        hint !== undefined &&
        top < hint.bottom &&
        bottom > hint.top &&
        left < hint.right &&
        right > hint.left
      ) {
        button.scrollIntoView(intoView);
      }
    });
  }

  // The control goes with this tap, so the focus goes into the screen, as on a new one (GR-T5).
  function readAgain() {
    area.current?.closest<HTMLElement>(screenFrame)?.focus({ preventScroll: true });
    play.readAgain();
  }

  return (
    <div
      ref={area}
      className={[
        styles.play,
        editor !== undefined && styles.withEditor,
        view.isMapMain && styles.mapIsMain,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {/* A numeral, and no character of a code. */}
      {number !== undefined && (
        <p className={styles.number} translate={notTranslated}>
          {number}
        </p>
      )}
      {/* Beside the words in the message area, and in no live region. It moves nothing. */}
      {canReadAgain && board !== undefined && (
        <div className={styles.newer}>
          <SignControl sign={signs.tryAgain} withWord onTap={readAgain} />
        </div>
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
      {board !== undefined && editor !== undefined && controls !== undefined && (
        <div className={styles.level}>
          <div className={styles.beside}>
            <div ref={stage} className={styles.stage}>
              <div className={styles.field}>
                <Board board={board} />
              </div>
              <RunControls controls={controls} onTap={tapRun} />
            </div>
            {/* The two ways on stand beside the result and not in it. */}
            <div
              className={
                waysOn === undefined ? styles.ending : `${styles.ending} ${styles.withWaysOn}`
              }
            >
              {waysOn !== undefined && (
                <div className={styles.way}>
                  <SignControl sign={waysOn.playAgain} onTap={playAgain} />
                </div>
              )}
              <Result ref={outcome} view={result} isHint={isHint} />
              {waysOn !== undefined && (
                <div className={styles.way}>
                  {waysOn.isReadingNext && <WaitingSign />}
                  {/* The level of the list, as a new visit, with the focus in the screen. */}
                  {onward !== undefined && (
                    <SignControl sign={onward.sign} onTap={() => place.openLevel(onward.level)} />
                  )}
                </div>
              )}
            </div>
          </div>
          {/* The style puts the code below or beside the program. */}
          <div
            className={editor.preview === undefined ? styles.plain : styles.withPreview}
            onClickCapture={uncover}
          >
            <ProgramEditor view={editor} isBelowHint={isHint} onTap={play.edit} />
            {editor.preview !== undefined && <CodePreview text={editor.preview} />}
          </div>
        </div>
      )}
      {canReadAgain && board === undefined && (
        <div className={styles.again}>
          <SignControl sign={signs.tryAgain} withWord onTap={readAgain} />
        </div>
      )}
    </div>
  );
}
