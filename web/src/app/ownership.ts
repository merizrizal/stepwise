// What a late answer may still touch (WR-C8), and which actions run (WR-C6).

import type { ProfileHandle } from "../storage/profiles.ts";
import { listenerSet, type Visit } from "./navigation.ts";

// For whom an action runs. A creation or a recovery has no profile yet, whoever is
// open at that moment. A name of its own, because "no profile" would be equal to the
// start screen, on which no profile is open either.
export type ForWhom = ProfileHandle | "new-profile";

// To be remembered when an action begins, before the first wait.
export interface Asker {
  readonly visit: Visit["number"];
  readonly whom: ForWhom;
}

// "same-screen": the child is still there, so the answer may do everything.
// "same-profile": the profile is open on another screen, or was left and opened again.
//   Only what concerns the whole profile may move the child, for example a 401.
// "elsewhere": another profile is open or none. The answer shows and moves nothing.
// Whatever the answer is, it always settles the storage of its own profile.
export type Ownership = "same-screen" | "same-profile" | "elsewhere";

export function ownership({ visit, whom }: Asker, shown: Visit): Ownership {
  if (visit === shown.number) {
    return "same-screen";
  }
  return whom === shown.profile ? "same-profile" : "elsewhere";
}

export type RunResult<T> = { readonly ran: true; readonly value: T } | { readonly ran: false };

export interface RunningActions<Action extends string> {
  // Gives ran: false and does nothing while the same action runs for the same profile,
  // on whichever screen it was started. When the promise settles, the action has ended
  // and can be started again. An error in the work ends it too and rejects the promise.
  run<T>(action: Action, whom: ForWhom, work: () => Promise<T>): Promise<RunResult<T>>;
  // For the waiting sign and the control of the action.
  isRunning(action: Action, whom: ForWhom): boolean;
  // Tells that an action began or ended. The result takes the listener away.
  onChange(listener: () => void): () => void;
}

// One for each page, with the names of its actions.
export function runningActions<Action extends string>(): RunningActions<Action> {
  const running = new Map<ForWhom, Set<Action>>();
  const listeners = listenerSet();

  const isRunning = (action: Action, whom: ForWhom) => running.get(whom)?.has(action) ?? false;

  return {
    async run(action, whom, work) {
      if (isRunning(action, whom)) {
        return { ran: false };
      }
      const actions = running.get(whom) ?? new Set();
      running.set(whom, actions.add(action));
      listeners.tell();
      try {
        return { ran: true, value: await work() };
      } finally {
        actions.delete(action);
        listeners.tell();
      }
    },
    isRunning,
    onChange: listeners.add,
  };
}
