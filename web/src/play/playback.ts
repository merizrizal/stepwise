// The playback of the answer to a run (GR-A1 to GR-A6, GR-A10, ADR 0005 §3.4): the start,
// then one entry of the trace after the other, then the result. It is given the start, the
// entries, the outcome and a clock, and nothing else, so it can work out nothing: where the
// character stands and looks is what the entry says, and how the run ended is what the answer
// says (INV-2). The clock alone moves it from step to step.

import type { Cell, Direction, RunOutcome, StepEvent, TraceStep } from "../api/play-answers.ts";
import { listenerSet } from "../app/navigation.ts";
import type { Clock } from "../storage/locks.ts";

// The time from one step to the next, the same for every level and pathway (GR-A4).
export const stepMilliseconds = 400;

export interface PlaybackParts {
  readonly start: Cell & { readonly direction: Direction };
  readonly steps: readonly TraceStep[];
  readonly outcome: RunOutcome;
  readonly clock: Clock;
}

// What is shown: the start, or one step.
interface Picture {
  // The number of the step that is shown. 0: the start, before the first step.
  readonly step: number;
  readonly position: Cell;
  readonly direction: Direction;
  // What the step did and the path of the block that ran, both as the entry names them.
  // Neither at the start.
  readonly event: StepEvent | undefined;
  readonly block: readonly number[] | undefined;
}

// "ended": the result is shown. Before that no state holds it (GR-R3).
export type PlaybackState = Picture &
  (
    | { readonly kind: "running" | "held" }
    | { readonly kind: "ended"; readonly outcome: RunOutcome }
  );

export interface Playback {
  // The same object until it changes.
  state(): PlaybackState;
  // The controls. One that has nothing to do changes nothing and tells nobody.
  pause(): void;
  goOn(): void;
  backToStart(): void;
  skip(): void;
  // For when the child leaves or runs again. No timer stays, the state stays as it is, and
  // from then on every control has nothing to do.
  close(): void;
  // Tells that the state changed. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

// One for each answer that is played. It runs from the moment it is made. An answer without
// steps has its result at once, with the character at the start.
export function playback({ start, steps, outcome, clock }: PlaybackParts): Playback {
  const listeners = listenerSet();
  // The number of the last step.
  const last = steps.length;
  let state = picture(last === 0 ? "ended" : "running", 0);
  // There is never a second one: every change ends it before another one is set.
  let timer: unknown;
  let closed = false;

  function picture(kind: PlaybackState["kind"], step: number): PlaybackState {
    // There is no entry before the first step.
    const entry = steps[step - 1];
    const shown: Picture = {
      step,
      position: entry?.position ?? { x: start.x, y: start.y },
      direction: entry?.direction ?? start.direction,
      event: entry?.event,
      block: entry?.block,
    };
    return kind === "ended" ? { ...shown, kind, outcome } : { ...shown, kind };
  }

  // Only a running playback waits, for the next step or for the result.
  function wait(): void {
    if (state.kind === "running") {
      timer = clock.setTimeout(next, stepMilliseconds);
    }
  }

  function show(kind: PlaybackState["kind"], step: number): void {
    clock.clearTimeout(timer);
    state = picture(kind, step);
    wait();
    // Last, so that a listener that takes a control finds the timer of this state.
    listeners.tell();
  }

  // The time of a step has passed: the next one, or after the last one the result.
  function next(): void {
    if (state.step < last) {
      show("running", state.step + 1);
    } else {
      show("ended", last);
    }
  }

  wait();

  return {
    state: () => state,

    pause() {
      if (!closed && state.kind === "running") {
        show("held", state.step);
      }
    },

    goOn() {
      if (!closed && state.kind === "held") {
        show("running", state.step);
      }
    },

    backToStart() {
      // Without steps there is nothing to play again, and a playback that is held at the start
      // has nothing to change.
      const heldAtStart = state.kind === "held" && state.step === 0;
      if (!closed && last > 0 && !heldAtStart) {
        show("held", 0);
      }
    },

    skip() {
      if (!closed && state.kind !== "ended") {
        show("ended", last);
      }
    },

    close() {
      closed = true;
      clock.clearTimeout(timer);
    },

    onChange: listeners.add,
  };
}
