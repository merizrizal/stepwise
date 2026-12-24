// The two locks that put the writes of this app in order between tabs (ADR 0004
// §3.7). They do nothing more: no standard promises that a tab sees the last
// write of another tab as soon as it gets a lock.
//
// The order is always the add lock, then the write lock inside it. The work of
// the write lock is synchronous, so it can wait neither for the server nor for
// the add lock.

export const writeLockName = "stepwise.profiles.write";
export const addLockName = "stepwise.profiles.add";

const writeLockLimit = 5_000;
const addLockLimit = 30_000;

// The members that are used of the browser's own lock manager.
export interface LockManager {
  request(
    name: string,
    options: { signal: AbortSignal },
    granted: () => Promise<void>,
  ): Promise<unknown>;
}

// The browser's window fits.
export interface Clock {
  setTimeout(action: () => void, milliseconds: number): unknown;
  clearTimeout(timer: unknown): void;
}

// Without a secure context navigator.locks is undefined, although its type does
// not say so. Then the work runs without a lock.
export interface Locking {
  readonly locks: LockManager | undefined;
  readonly clock: Clock;
}

// Why the work did not run and never will. "lock-error": there is a lock manager
// and it refuses, which counts like a lock that does not come. Only the add lock
// knows "left".
export type NotRunReason = "timeout" | "left" | "lock-error";

// An error inside the work is not a result: it rejects the promise.
export type LockResult<T> =
  | { readonly ran: true; readonly value: T }
  | { readonly ran: false; readonly reason: NotRunReason };

// For every read, change and write of the list or of a backup copy.
export function underWriteLock<T>(
  locking: Locking,
  work: () => T extends PromiseLike<unknown> ? never : T,
): Promise<LockResult<T>> {
  return run<T>(locking, writeLockName, writeLockLimit, work);
}

// For one creation or recovery, from the check for space to the write. The signal
// ends the wait when the child leaves. It does not end work that has begun.
export function underAddLock<T>(
  locking: Locking,
  leaving: AbortSignal,
  work: () => Promise<T>,
): Promise<LockResult<T>> {
  return run(locking, addLockName, addLockLimit, work, leaving);
}

async function run<T>(
  { locks, clock }: Locking,
  name: string,
  limit: number,
  work: () => T | Promise<T>,
  leaving?: AbortSignal,
): Promise<LockResult<T>> {
  if (leaving?.aborted) {
    return { ran: false, reason: "left" };
  }
  if (locks === undefined) {
    return { ran: true, value: await work() };
  }
  return new Promise((resolve, reject) => {
    // Either the work begins or the wait is given up, whichever comes first. A
    // lock that is granted after that is given back at once.
    let decided = false;
    const request = new AbortController();
    const decide = () => {
      decided = true;
      clock.clearTimeout(timer);
      leaving?.removeEventListener("abort", leave);
    };
    const giveUp = (reason: NotRunReason) => {
      if (!decided) {
        decide();
        resolve({ ran: false, reason });
        request.abort();
      }
    };
    const leave = () => giveUp("left");
    const granted = async () => {
      if (!decided) {
        decide();
        try {
          resolve({ ran: true, value: await work() });
        } catch (error) {
          reject(error);
        }
      }
    };
    const timer = clock.setTimeout(() => giveUp("timeout"), limit);
    leaving?.addEventListener("abort", leave);
    // Also catches a manager that throws. After the decision nothing is left to report.
    const ask = async () => locks.request(name, { signal: request.signal }, granted);
    ask().catch(() => giveUp("lock-error"));
  });
}
