// The time in which a call that the server limited must not be sent again (WR-C7).
// It is held in memory only, so a reload ends it. Then the server refuses again.

import type { Clock } from "../storage/locks.ts";
import { listenerSet } from "./navigation.ts";

// A timer of a browser can fire a little early. The server would then refuse again.
const margin = 1_000;

export interface RetryWait {
  // The waiting time of a refused answer. When another one runs, the later end counts.
  begin(seconds: number): void;
  isWaiting(): boolean;
  // Tells that a wait began or that the time has passed. That allows the child another
  // tap and does nothing more. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

// One for each limited action of the page. No screen owns it, so it goes on when the
// child leaves.
export function retryWait(clock: Clock): RetryWait {
  let running = 0;
  const listeners = listenerSet();
  return {
    begin(seconds) {
      running += 1;
      clock.setTimeout(
        () => {
          running -= 1;
          if (running === 0) {
            listeners.tell();
          }
        },
        seconds * 1_000 + margin,
      );
      listeners.tell();
    },
    isWaiting: () => running > 0,
    onChange: listeners.add,
  };
}
