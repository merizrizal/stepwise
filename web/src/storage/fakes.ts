// A replaced storage, lock manager and clock. Only tests import this file.

import type { GuardedStorage } from "./guards.ts";
import type { Clock, LockManager } from "./locks.ts";

// A storage in memory that can fail in every way that a browser's storage can.
export class FakeStorage implements GuardedStorage {
  readonly values: Map<string, string>;
  // The keys in the order of writing.
  readonly written: string[] = [];
  readonly throwing = new Set<keyof GuardedStorage>();
  readonly refusedKeys = new Set<string>();
  ignoresWrites = false;
  ignoresRemovals = false;
  // The number of characters that fit, keys included.
  space = Number.POSITIVE_INFINITY;
  // Is told about every access before it happens.
  watch: (member: keyof GuardedStorage) => void = () => {};

  constructor(values: Record<string, string> = {}) {
    this.values = new Map(Object.entries(values));
  }

  get length(): number {
    this.#access("length");
    return this.values.size;
  }

  key(index: number): string | null {
    this.#access("key");
    return [...this.values.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    this.#access("getItem");
    return this.values.get(key) ?? null;
  }

  // A written key moves to the end, so that nothing can rely on the order.
  setItem(key: string, value: string): void {
    this.#access("setItem");
    const next = new Map(this.values);
    next.delete(key);
    next.set(key, value);
    if (this.refusedKeys.has(key) || [...next].flat().join("").length > this.space) {
      throw new Error("no space");
    }
    if (this.ignoresWrites) {
      return;
    }
    this.values.delete(key);
    this.values.set(key, value);
    this.written.push(key);
  }

  removeItem(key: string): void {
    this.#access("removeItem");
    if (!this.ignoresRemovals) {
      this.values.delete(key);
    }
  }

  content(): Record<string, string> {
    return Object.fromEntries(this.values);
  }

  #access(member: keyof GuardedStorage): void {
    this.watch(member);
    if (this.throwing.has(member)) {
      throw new Error("no access");
    }
  }
}

interface Waiting {
  readonly name: string;
  readonly grant: () => void;
}

// Gives each lock to one holder at a time, in the order of asking, and takes a
// request back when its signal ends it.
export class FakeLocks implements LockManager {
  readonly held = new Set<string>();
  #waiting: Waiting[] = [];

  request(
    name: string,
    { signal }: { signal: AbortSignal },
    granted: () => Promise<void>,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const grant = () => {
        this.held.add(name);
        granted()
          .finally(() => {
            this.held.delete(name);
            this.#next();
          })
          .then(resolve, reject);
      };
      const entry = { name, grant };
      signal.addEventListener("abort", () => {
        if (this.#waiting.includes(entry)) {
          this.#waiting = this.#waiting.filter((other) => other !== entry);
          reject(signal.reason);
        }
      });
      this.#waiting.push(entry);
      this.#next();
    });
  }

  // Takes a lock that is free, as another tab would. The result gives it back.
  hold(name: string): () => void {
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    void this.request(name, { signal: new AbortController().signal }, () => released);
    return release;
  }

  #next(): void {
    const entry = this.#waiting.find(({ name }) => !this.held.has(name));
    if (entry !== undefined) {
      this.#waiting = this.#waiting.filter((other) => other !== entry);
      entry.grant();
      this.#next();
    }
  }
}

// Time passes only when a test says so.
export class FakeClock implements Clock {
  #now = 0;
  #timers = new Map<unknown, { at: number; action: () => void }>();

  setTimeout(action: () => void, milliseconds: number): unknown {
    const timer = Symbol("timer");
    this.#timers.set(timer, { at: this.#now + milliseconds, action });
    return timer;
  }

  clearTimeout(timer: unknown): void {
    this.#timers.delete(timer);
  }

  pass(milliseconds: number): void {
    this.#now += milliseconds;
    for (const [timer, { at, action }] of [...this.#timers]) {
      if (at <= this.#now) {
        this.#timers.delete(timer);
        action();
      }
    }
  }
}
