// The unfinished programs of the player who is open, by level (GR-K1 to GR-K5, ADR 0005 §3.5).
// They are in this module only: they end with the page, and they are dropped as soon as the
// open player is another one or none. Each question names the player, and only for the open one
// is anything given or taken, so no way leads from one player to the program of another.
// Nothing here says where a program leads.

import type { ScreenNavigation } from "../app/navigation.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { type LevelLimits, misfitOf, type Program, samePrograms } from "./program.ts";

// What a kept program is compared with. A level as it was read fits.
export type ReadLevel = LevelLimits & { readonly id: string; readonly version: number };

export interface Opening {
  // The program to begin with. It fits the level.
  readonly program: Program;
  // Whether a kept program was dropped because it no longer fits. The child is then told that
  // the level has changed (GR-K5).
  readonly dropped: boolean;
}

export interface KeptPrograms {
  // The program of a level as it is after a change.
  keep(player: ProfileHandle, levelId: string, program: Program): void;
  // The server has answered that this program reached the goal on this version of the level.
  // It is the program that was sent, which need not be the one that the child has by then. It
  // counts also when the child has left the level (GR-K4).
  noteSuccess(player: ProfileHandle, levelId: string, version: number, program: Program): void;
  // What a level that was read opens with. The question changes something: it can drop the
  // kept program. So it is asked only with the read that counts, whose level is shown.
  opening(player: ProfileHandle, level: ReadLevel): Opening;
}

const emptyProgram: Program = { blocks: [] };

// One for each page.
export function keptPrograms(screens: Pick<ScreenNavigation, "shown" | "onChange">): KeptPrograms {
  // Whose programs and successes these are.
  let owner: ProfileHandle | undefined;
  // By level ID.
  const programs = new Map<string, Program>();
  const successes = new Map<string, { readonly version: number; readonly program: Program }>();

  function followPlayer(): void {
    const { profile } = screens.shown();
    if (profile !== owner) {
      owner = profile;
      programs.clear();
      successes.clear();
    }
  }

  // At every change of the screen, and not only at a question: a child who went to the start
  // screen and opened the same player again finds nothing, also when nothing was asked between.
  screens.onChange(followPlayer);

  // It follows once more, because a listener that is told before this module can ask during a
  // change.
  function isOpen(player: ProfileHandle): boolean {
    followPlayer();
    return player === owner;
  }

  return {
    keep(player, levelId, program) {
      if (isOpen(player)) {
        programs.set(levelId, program);
      }
    },

    noteSuccess(player, levelId, version, program) {
      if (isOpen(player)) {
        successes.set(levelId, { version, program });
      }
    },

    opening(player, level) {
      const kept = isOpen(player) ? programs.get(level.id) : undefined;
      if (kept === undefined) {
        return { program: emptyProgram, dropped: false };
      }
      // Unchanged since a success on this version of the level (GR-K4).
      const success = successes.get(level.id);
      const isSolved = success?.version === level.version && samePrograms(success.program, kept);
      const isUnfit = !isSolved && misfitOf(kept, level) !== undefined;
      if (!isSolved && !isUnfit) {
        return { program: kept, dropped: false };
      }
      // It goes, so that no later reading brings it back.
      programs.delete(level.id);
      return { program: emptyProgram, dropped: isUnfit };
    },
  };
}
