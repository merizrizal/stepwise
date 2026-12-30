// One visit of the play screen (GR-E13, GR-R2 to GR-R6, GR-A10, GR-F2, GR-F3, GR-S1, GR-S2,
// GR-S7, GR-K4, GR-K6, ADR 0005 §3.1): the reading of the level, the editing, the run and its
// playback as one value for the screen, with the taps as functions. The rules of each part stay
// in their modules. Here is only what one means for another. Nothing here judges a run: the
// outcome and the star are those of the answer, and the mark follows from the outcome and the
// trace (INV-1). Each level that is read has a play of its own, which ends with the visit, so
// nothing of one visit is shown in another.

import type { RefusalCode, Refused } from "../api/outcome.ts";
import type { JudgedRun, Level, RunOutcome, TraceStep } from "../api/play-answers.ts";
import { listenerSet, type ScreenNavigation } from "../app/navigation.ts";
import type { Clock } from "../storage/locks.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import {
  type EditorAction,
  type EditorState,
  edit as editProgram,
  openEditor,
  type Path,
  type Refusal,
} from "./editor.ts";
import type { KeptPrograms } from "./kept-programs.ts";
import type { LevelReading, LevelReadingState } from "./level-reading.ts";
import { type Playback, type PlaybackState, playback } from "./playback.ts";
import type { ProgramRunResult, ProgramRuns } from "./running.ts";

// Why the run that was tapped in this visit gave nothing to play. "wait": shown only while the
// page waits after a limit. "outdated": the level has a new version, and it can be read again.
// "gone" and "locked": only the way to the map is left. "refused": any other refusal. "lost": no
// answer that could be read.
export type RunNotice = "wait" | "outdated" | "gone" | "locked" | "refused" | "lost";

// What Builder marks in the program (GR-F2).
type Mark = { readonly kind: "block"; readonly path: Path } | { readonly kind: "end" };

export interface ShownResult {
  readonly outcome: RunOutcome;
  // "empty": the level has a star target and this success did not earn the star.
  readonly star: "earned" | "empty" | "none";
  // Never one for Explorer, and none after a success or too many steps.
  readonly mark: Mark | undefined;
}

// What stands on the board: the start, or one step of the playback.
type Board = Pick<PlaybackState, "step" | "position" | "direction" | "event" | "block">;

export interface PlayControls {
  // Whether the program can be changed (GR-E13).
  readonly editor: boolean;
  // Only "ready" sends. "waiting": with the waiting sign.
  readonly run: "ready" | "waiting" | "resting";
  // What the one control does now. undefined: it rests.
  readonly pauseOrGoOn: "pause" | "go-on" | undefined;
  readonly backToStart: boolean;
  readonly skip: boolean;
}

export interface PlayedLevel {
  readonly kind: "level";
  // As it was read. A run names its version.
  readonly level: Level;
  // Whether a kept program was dropped at this reading (GR-K5).
  readonly dropped: boolean;
  readonly editor: EditorState;
  // Why the last tap in the editor was refused (GR-E9).
  readonly refused: Refusal | undefined;
  readonly notice: RunNotice | undefined;
  readonly board: Board;
  // Only while the result is shown: never before the last step or a skip (GR-R3).
  readonly result: ShownResult | undefined;
  readonly controls: PlayControls;
}

export type PlayState = Exclude<LevelReadingState, { readonly kind: "level" }> | PlayedLevel;

export interface PlaySession {
  // The same object until something changes.
  state(): PlayState;
  // Tells that the state changed. The result takes the listener away.
  onChange(listener: () => void): () => void;
  // The taps. One that rests in the present state does nothing.
  edit(action: EditorAction): void;
  run(): void;
  pause(): void;
  goOn(): void;
  backToStart(): void;
  skip(): void;
  // After a success: takes it away and keeps the program (GR-S7).
  playAgain(): void;
  // Reads the level once more: after a reading that failed, and after a run that was refused
  // because the level has a new version.
  readAgain(): void;
}

export interface PlaySessionParts {
  readonly screens: Pick<ScreenNavigation, "shown" | "onChange">;
  readonly reading: Pick<LevelReading, "state" | "readLevel" | "readAgain" | "onChange">;
  readonly runs: ProgramRuns;
  readonly kept: Pick<KeptPrograms, "keep">;
  // For the playback.
  readonly clock: Clock;
}

// The state table: what each control does in each stage of a visit that has its level (GR-E13,
// GR-A10). Whether Run sends depends also on the runs and on the last answer (see controlsOf).
// "open": before a run, after a refused or lost one, after the result has gone, and with the
// result of an answer without steps.
const stages = {
  open: { editor: true, run: true, pauseOrGoOn: undefined, backToStart: false, skip: false },
  sent: { editor: false, run: false, pauseOrGoOn: undefined, backToStart: false, skip: false },
  running: { editor: false, run: false, pauseOrGoOn: "pause", backToStart: true, skip: true },
  held: { editor: false, run: false, pauseOrGoOn: "go-on", backToStart: true, skip: true },
  heldAtStart: { editor: false, run: false, pauseOrGoOn: "go-on", backToStart: false, skip: true },
  result: { editor: true, run: true, pauseOrGoOn: undefined, backToStart: true, skip: false },
} as const;

// What a visit does with one level that it has read.
interface Play {
  readonly read: Extract<LevelReadingState, { readonly kind: "level" }>;
  readonly player: ProfileHandle;
  editor: EditorState;
  // A new object for each refusal, so that the same one twice is told twice.
  refused: { readonly reason: Refusal } | undefined;
  notice: RunNotice | undefined;
  // Whether the run that was tapped here has not ended yet.
  sent: boolean;
  // The playback of the last run, with its result. undefined: nothing to play.
  playing:
    | { readonly playback: Playback; readonly steps: number; readonly result: ShownResult }
    | undefined;
}

// The refusals of a run that are about the level.
const aboutLevel: Partial<Record<RefusalCode, RunNotice>> = {
  level_version_outdated: "outdated",
  unknown_level: "gone",
  level_locked: "locked",
};

// After these the same run would be refused again, so Run rests (GR-R4). Only a new reading of
// the level, which begins a new play, ends this.
const noMoreRuns: readonly (RunNotice | undefined)[] = Object.values(aboutLevel);

function noticeOf(refusal: Refused): RunNotice {
  return "waitSeconds" in refusal ? "wait" : (aboutLevel[refusal.code] ?? "refused");
}

function markOf(outcome: RunOutcome, steps: readonly TraceStep[]): Mark | undefined {
  if (outcome === "ended_short") {
    return { kind: "end" };
  }
  const block = outcome === "hit_wall" || outcome === "left_grid" ? steps.at(-1)?.block : undefined;
  return block === undefined ? undefined : { kind: "block", path: block };
}

// The answer as the screen shows it. The star is that of the answer and is never worked out
// from a count (GR-S2).
function resultOf(
  { pathway, starTarget }: Level,
  { outcome, star, steps }: JudgedRun,
): ShownResult {
  const without = starTarget === null ? "none" : "empty";
  return {
    outcome,
    star: outcome !== "reached_goal" ? "none" : star ? "earned" : without,
    mark: pathway === "builder" ? markOf(outcome, steps) : undefined,
  };
}

// With the result no block runs any more.
function boardOf({ read, playing }: Play): Board {
  const shown = playing?.playback.state();
  if (shown === undefined) {
    const { x, y, direction } = read.level.start;
    return { step: 0, position: { x, y }, direction, event: undefined, block: undefined };
  }
  const { step, position, direction, event } = shown;
  return {
    step,
    position,
    direction,
    event,
    block: shown.kind === "ended" ? undefined : shown.block,
  };
}

function stageOf({ sent, playing }: Play): keyof typeof stages {
  if (sent) {
    return "sent";
  }
  if (playing === undefined) {
    return "open";
  }
  const shown = playing.playback.state();
  if (shown.kind === "running") {
    return "running";
  }
  if (shown.kind === "held") {
    return shown.step === 0 ? "heldAtStart" : "held";
  }
  // An answer without steps has nothing to play again (GR-A10).
  return playing.steps === 0 ? "open" : "result";
}

// The row of the table, and what else keeps Run from sending. busy: a run of this player has
// not ended, or the page waits after a limit. That holds Run only (GR-R5, GR-R6).
function controlsOf(play: Play, busy: boolean): PlayControls {
  const row = stages[stageOf(play)];
  const free = row.run && !noMoreRuns.includes(play.notice);
  return { ...row, run: play.sent || busy ? "waiting" : free ? "ready" : "resting" };
}

function playedLevel(play: Play, busy: boolean): PlayedLevel {
  const { read, editor, refused, notice, playing } = play;
  return {
    kind: "level",
    level: read.level,
    dropped: read.dropped,
    editor,
    refused: refused?.reason,
    notice,
    board: boardOf(play),
    result: playing?.playback.state().kind === "ended" ? playing.result : undefined,
    controls: controlsOf(play, busy),
  };
}

function endPlayback(play: Play): void {
  play.playing?.playback.close();
  play.playing = undefined;
}

// One for each page. From then on each visit of the play screen reads its level.
export function playSession({
  screens,
  reading,
  runs,
  kept,
  clock,
}: PlaySessionParts): PlaySession {
  const listeners = listenerSet();
  let play: Play | undefined;
  let state: PlayState = { kind: "nothing" };
  // What the state was made of, to tell only a change.
  let seen: readonly unknown[] = [];

  // Keeps the play with the level that was read for the visit that is shown. Leaving a visit
  // and each new reading end the playback, and begin without one.
  function update(): void {
    const read = reading.state();
    if (play !== undefined && play.read !== read) {
      endPlayback(play);
      play = undefined;
    }
    const visit = screens.shown();
    if (play === undefined && read.kind === "level" && visit.screen === "level") {
      play = {
        read,
        player: visit.profile,
        editor: openEditor(read.program),
        refused: undefined,
        notice: undefined,
        sent: false,
        playing: undefined,
      };
    }
    const busy = play !== undefined && runs.isBusy(play.player);
    // The message of a limit goes with the wait (GR-R5).
    if (play?.notice === "wait" && !busy) {
      play.notice = undefined;
    }
    // busy counts only where it is seen: not while the run of this visit has not ended.
    const made = [
      read,
      play?.editor,
      play?.refused,
      play?.notice,
      play?.sent,
      play?.playing?.playback.state(),
      play?.sent || busy,
    ];
    if (made.every((one, at) => one === seen[at])) {
      return;
    }
    seen = made;
    if (read.kind !== "level") {
      state = read;
    } else if (play !== undefined) {
      state = playedLevel(play, busy);
    }
    listeners.tell();
  }

  // What the answer to the run of this visit means for it. "not-known" and "not-sent" leave
  // nothing: the card is marked, or nothing was sent.
  function settle(on: Play, result: ProgramRunResult): void {
    on.sent = false;
    if (result.kind === "success") {
      const { level } = on.read;
      const { steps, outcome } = result.data;
      const played = playback({ start: level.start, steps, outcome, clock });
      played.onChange(update);
      on.playing = { playback: played, steps: steps.length, result: resultOf(level, result.data) };
    } else if (result.kind === "refused") {
      on.notice = noticeOf(result);
    } else if (result.kind === "lost") {
      on.notice = "lost";
    }
  }

  screens.onChange(() => {
    reading.readLevel();
    update();
  });
  reading.onChange(update);
  runs.onChange(update);
  update();

  return {
    state: () => state,
    onChange: listeners.add,

    edit(action) {
      if (play === undefined || !controlsOf(play, false).editor) {
        return;
      }
      const answer = editProgram(play.editor, action, play.read.level);
      if (answer.kind === "refused") {
        play.refused = { reason: answer.reason };
      } else if (answer.kind === "changed") {
        // A choice and a move of the place leave the program as it is, and with it the
        // result (GR-F3, GR-S7).
        if (answer.state.program !== play.editor.program) {
          endPlayback(play);
        }
        play.editor = answer.state;
        play.refused = undefined;
        kept.keep(play.player, play.read.level.id, play.editor.program);
      }
      update();
    },

    run() {
      const on = play;
      if (on === undefined || controlsOf(on, runs.isBusy(on.player)).run !== "ready") {
        return;
      }
      endPlayback(on);
      on.refused = undefined;
      on.notice = undefined;
      on.sent = true;
      const end = runs.run(on.player, on.read.level, on.editor.program);
      update();
      void end.then(({ result, here }) => {
        // Only for the visit that is shown (WR-C8), and for the level that was run.
        if (here && on === play) {
          settle(on, result);
          update();
        }
      });
    },

    // A playback takes only the control that has something to do in its state.
    pause: () => play?.playing?.playback.pause(),
    goOn: () => play?.playing?.playback.goOn(),
    backToStart: () => play?.playing?.playback.backToStart(),
    skip: () => play?.playing?.playback.skip(),

    playAgain() {
      const success = state.kind === "level" && state.result?.outcome === "reached_goal";
      if (success && play !== undefined) {
        endPlayback(play);
        update();
      }
    },

    readAgain() {
      // A level that was read is read again only after a run that came too late: another
      // reading would take a solved program away (GR-K4).
      if (
        state.kind === "not-readable" ||
        (state.kind === "level" && state.notice === "outdated")
      ) {
        reading.readAgain();
      }
    },
  };
}
