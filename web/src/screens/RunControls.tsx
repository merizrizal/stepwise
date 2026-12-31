// The four controls of a run: Run, pause or go on, back to start and skip (GR-R1, GR-A5, GR-A10).
// All four are there from the beginning, so that nothing jumps. Which of them rests, and whether
// Run waits, is decided in play-view.ts from the state of the session and nowhere else.

import { SignControl } from "../app/controls.tsx";
import type { RunControl, RunTap } from "./play-view.ts";
import styles from "./RunControls.module.css";

interface RunControlsProps {
  readonly controls: readonly RunControl[];
  readonly onTap: (tap: RunTap) => void;
}

export function RunControls({ controls, onTap }: RunControlsProps) {
  return (
    <div className={styles.controls}>
      {controls.map(({ key, tap, sign, isOff, isBusy }) => (
        <SignControl
          key={key}
          sign={sign}
          isOff={isOff}
          {...(isBusy === undefined ? {} : { isBusy })}
          onTap={() => onTap(tap)}
        />
      ))}
    </div>
  );
}
