// The result of a run: the success with its star, or the hint (GR-S1, GR-S2, GR-F1, GR-R3). It is
// there before any result and empty until one comes, so that nothing moves when it comes. It is no
// live region: the focus goes to it each time a result is shown (GR-T5), and a screen reader then
// says what it holds, once (GR-A8). A live region beside the focus could say it twice. No control
// stands in it, so that no name of one is said with a result. What stands in it is decided in
// play-view.ts.

import type { Ref } from "react";
import { useLanguage } from "../app/controls.tsx";
import { noName, type ResultNote } from "./play-view.ts";
import styles from "./Result.module.css";

interface ResultProps {
  readonly view: ResultNote | undefined;
  // Whether it is a hint, which stays in the window while the program scrolls (GR-F6).
  readonly isHint: boolean;
  readonly ref: Ref<HTMLDivElement>;
}

export function Result({ view, isHint, ref }: ResultProps) {
  const language = useLanguage();
  return (
    // It can take the focus by the app, and Tab does not stop at it.
    <div
      ref={ref}
      className={isHint ? `${styles.result} ${styles.hint}` : styles.result}
      tabIndex={-1}
    >
      {view !== undefined && (
        <span
          className={view.star === undefined ? styles.shown : `${styles.shown} ${styles.starred}`}
        >
          <img
            className={styles.picture}
            src={view.sign.picture}
            alt={view.text === undefined ? view.sign.name[language] : noName}
            draggable={false}
          />
          {view.text !== undefined && <span>{view.text[language]}</span>}
          {view.star !== undefined && (
            <img
              className={styles.star}
              src={view.star.picture}
              alt={view.star.name[language]}
              draggable={false}
            />
          )}
        </span>
      )}
    </div>
  );
}
