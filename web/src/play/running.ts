// The runs that taps on Run send, and the wait of the page after a limit (GR-R1, GR-R2, GR-R5,
// GR-R6, ADR 0005 §3.6). A player has one run at a time, on whichever visit of whichever level it
// was sent, and another player can run at once. After a limit of the server nothing is sent from
// this page until the time has passed (WR-C7).
//
// What an answer means beyond the visit of the tap is settled here, before the run ends and also
// when the child has left: a success goes to the kept programs, a player whom the server does not
// know gets a marked card, and a limit begins the wait. Nothing here judges a run: the outcome
// and the star are those of the answer.

import type { ApiClient } from "../api/client.ts";
import type { Outcome } from "../api/outcome.ts";
import type { JudgedRun, Level } from "../api/play-answers.ts";
import type { ScreenNavigation } from "../app/navigation.ts";
import { type Asker, ownership, type RunningActions } from "../app/ownership.ts";
import { retryWait } from "../app/retry-wait.ts";
import type { Clock } from "../storage/locks.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import type { KeptPrograms } from "./kept-programs.ts";
import type { Program } from "./program.ts";

// The name of a run among the running actions, for the player who runs.
export type RunAction = "run";

export type ProgramRunResult =
  // Nothing was sent. "running": a run of this player has not ended yet. "waiting": the time
  // after a limit has not passed.
  | { readonly kind: "not-sent"; readonly reason: "running" | "waiting" }
  // What came back. "success" holds the run as the server judged it.
  | Outcome<JudgedRun>;

export interface ProgramRunEnd {
  readonly result: ProgramRunResult;
  // Whether the visit of the tap is still shown. Only then may the result be shown (WR-C8).
  readonly here: boolean;
}

export interface ProgramRuns {
  // To be called by a tap on Run only, never by a change, a return or a timer. Sends the program
  // as it is at this call, once, for the level that was read, and names its version. Leaving does
  // not end it. Never rejects.
  run(player: ProfileHandle, level: Level, program: Program): Promise<ProgramRunEnd>;
  // Whether Run has to wait for this player: a run of theirs has not ended, or the page waits
  // after a limit.
  isBusy(player: ProfileHandle): boolean;
  // Tells that a run or the wait began or ended, so that isBusy() is asked again. The result
  // takes the listener away.
  onChange(listener: () => void): () => void;
}

export interface ProgramRunsParts {
  readonly client: Pick<ApiClient, "runProgram">;
  readonly screens: Pick<ScreenNavigation, "shown">;
  readonly actions: Pick<RunningActions<RunAction>, "run" | "isRunning" | "onChange">;
  readonly kept: Pick<KeptPrograms, "noteSuccess">;
  // Marks the card of a profile that the server does not know, and moves only a child who has
  // that profile open (WR-P5).
  readonly markUnknown: (profile: ProfileHandle) => void;
  readonly clock: Clock;
}

// One for each page.
export function programRuns(parts: ProgramRunsParts): ProgramRuns {
  const { client, screens, actions, kept, markUnknown } = parts;
  // One for every level and player, because a limit can be that of the address (GR-R5).
  const wait = retryWait(parts.clock);

  // The work of one run. All that its answer means is done here, so that Run is not free for a
  // moment before the wait holds or before a success is noted.
  async function send(
    player: ProfileHandle,
    level: Level,
    program: Program,
  ): Promise<ProgramRunResult> {
    if (wait.isWaiting()) {
      return { kind: "not-sent", reason: "waiting" };
    }
    const outcome = await client.runProgram(player, level, program);
    if (outcome.kind === "success" && outcome.data.outcome === "reached_goal") {
      // The version and the program of this run, whatever the child has by now (GR-K4).
      kept.noteSuccess(player, level.id, level.version, program);
    } else if (outcome.kind === "not-known") {
      markUnknown(player);
    } else if (outcome.kind === "refused" && "waitSeconds" in outcome) {
      wait.begin(outcome.waitSeconds);
    }
    return outcome;
  }

  return {
    async run(player, level, program) {
      const asker: Asker = { visit: screens.shown().number, whom: player };
      const run = await actions.run("run", player, () => send(player, level, program));
      return {
        result: run.ran ? run.value : { kind: "not-sent", reason: "running" },
        here: ownership(asker, screens.shown()) === "same-screen",
      };
    },
    isBusy: (player) => wait.isWaiting() || actions.isRunning("run", player),
    onChange(listener) {
      const stops = [actions.onChange(listener), wait.onChange(listener)];
      return () => {
        for (const stop of stops) {
          stop();
        }
      };
    },
  };
}
