import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import {
  addLockName,
  type Clock,
  type Locking,
  type LockManager,
  type LockResult,
  underAddLock,
  underWriteLock,
  writeLockName,
} from "./locks.ts";

interface Waiting {
  readonly name: string;
  readonly grant: () => void;
}

// Gives each lock to one holder at a time, in the order of asking, and takes a
// request back when its signal ends it.
class FakeLocks implements LockManager {
  readonly held = new Set<string>();
  readonly asked: string[] = [];
  waiting: Waiting[] = [];

  request(
    name: string,
    { signal }: { signal: AbortSignal },
    granted: () => Promise<void>,
  ): Promise<void> {
    this.asked.push(name);
    return new Promise((resolve, reject) => {
      const grant = () => {
        this.held.add(name);
        granted()
          .finally(() => {
            this.held.delete(name);
            this.next();
          })
          .then(resolve, reject);
      };
      const entry = { name, grant };
      signal.addEventListener("abort", () => {
        if (this.takesBack(entry)) {
          reject(signal.reason);
        }
      });
      this.waiting.push(entry);
      this.next();
    });
  }

  takesBack(entry: Waiting): boolean {
    const found = this.waiting.includes(entry);
    this.waiting = this.waiting.filter((other) => other !== entry);
    return found;
  }

  next(): void {
    const entry = this.waiting.find(({ name }) => !this.held.has(name));
    if (entry !== undefined) {
      this.waiting = this.waiting.filter((other) => other !== entry);
      entry.grant();
      this.next();
    }
  }
}

// A grant can already be on its way when the request is ended.
class LateLocks extends FakeLocks {
  override takesBack(): boolean {
    return false;
  }
}

class FakeClock implements Clock {
  #now = 0;
  #timers = new Map<unknown, { at: number; action: () => void }>();

  get running(): number {
    return this.#timers.size;
  }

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

// A promise that the test ends itself.
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// Takes a lock as another tab would. The result gives it back. The locks of Node are
// shared by the whole file, so a test also gives it back when it fails.
async function hold(locks: LockManager, name: string): Promise<() => void> {
  const free = deferred<void>();
  const held = deferred<void>();
  void locks.request(name, { signal: new AbortController().signal }, () => {
    held.resolve();
    return free.promise;
  });
  await held.promise;
  return free.resolve;
}

// Locks are given in the order of asking. Whoever asked before this call has had
// the lock, or will never get it, when this has ended.
async function everyEarlierRequestIsOver(locks: LockManager, name: string): Promise<void> {
  const release = await hold(locks, name);
  release();
}

const nobodyLeaves = new AbortController().signal;

const kinds = [
  {
    kind: "write lock",
    name: "stepwise.profiles.write",
    limit: 5_000,
    run: <T>(locking: Locking, work: () => T) =>
      underWriteLock(locking, work as () => T extends PromiseLike<unknown> ? never : T),
  },
  {
    kind: "add lock",
    name: "stepwise.profiles.add",
    limit: 30_000,
    run: <T>(locking: Locking, work: () => T) =>
      underAddLock(locking, nobodyLeaves, async () => work()),
  },
] as const;

const managers: readonly { manager: string; make: () => LockManager }[] = [
  { manager: "replaced locks", make: () => new FakeLocks() },
  { manager: "the locks of Node", make: () => navigator.locks },
];

for (const { kind, name, limit, run } of kinds) {
  for (const { manager, make } of managers) {
    test(`${kind}, ${manager}: free, the work runs under it and its result comes back`, async () => {
      const locks = make();
      const clock = new FakeClock();
      const events: string[] = [];
      const running = run({ locks, clock }, () => {
        events.push("work");
        void hold(locks, name).then((release) => {
          events.push("next holder");
          release();
        });
        return false;
      });
      assert.deepEqual(await running, { ran: true, value: false });
      await everyEarlierRequestIsOver(locks, name);
      assert.deepEqual(events, ["work", "next holder"]);
      assert.equal(clock.running, 0);
    });

    test(`${kind}, ${manager}: held and released just before the limit, the work runs then`, async (t) => {
      const locks = make();
      const clock = new FakeClock();
      const events: string[] = [];
      const release = await hold(locks, name);
      t.after(release);
      const running = run({ locks, clock }, () => events.push("work"));
      clock.pass(limit - 1);
      await Promise.resolve();
      events.push("released");
      release();
      assert.deepEqual(await running, { ran: true, value: 2 });
      assert.deepEqual(events, ["released", "work"]);
      assert.equal(clock.running, 0);
    });

    test(`${kind}, ${manager}: held past the limit, the work never runs, also when the lock is free later`, async (t) => {
      const locks = make();
      const clock = new FakeClock();
      let runs = 0;
      const release = await hold(locks, name);
      t.after(release);
      const running = run({ locks, clock }, () => {
        runs += 1;
      });
      clock.pass(limit);
      assert.deepEqual(await running, { ran: false, reason: "timeout" });
      release();
      await everyEarlierRequestIsOver(locks, name);
      assert.equal(runs, 0);
      assert.equal(clock.running, 0);
    });

    test(`${kind}, ${manager}: an error inside the work reaches the caller and releases the lock`, async () => {
      const locks = make();
      const clock = new FakeClock();
      const fault = new Error("made up");
      const running = run({ locks, clock }, () => {
        throw fault;
      });
      await assert.rejects(running, (error) => error === fault);
      await everyEarlierRequestIsOver(locks, name);
      assert.equal(clock.running, 0);
    });
  }

  test(`${kind}: a lock that is granted after the limit all the same is given back without work`, async (t) => {
    const locks = new LateLocks();
    const clock = new FakeClock();
    let runs = 0;
    const release = await hold(locks, name);
    t.after(release);
    const running = run({ locks, clock }, () => {
      runs += 1;
    });
    clock.pass(limit);
    assert.deepEqual(await running, { ran: false, reason: "timeout" });
    assert.equal(locks.waiting.length, 1);
    release();
    await everyEarlierRequestIsOver(locks, name);
    assert.deepEqual([runs, locks.waiting.length, locks.held.size], [0, 0, 0]);
  });

  test(`${kind}: without locks the work runs at once, and its result or error reaches the caller`, async () => {
    const clock = new FakeClock();
    const locking = { locks: undefined, clock };
    let runs = 0;
    const running = run(locking, () => {
      runs += 1;
      return "done";
    });
    assert.equal(runs, 1);
    assert.equal(clock.running, 0);
    assert.deepEqual(await running, { ran: true, value: "done" });
    const fault = new Error("made up");
    const failing = run(locking, () => {
      throw fault;
    });
    await assert.rejects(failing, (error) => error === fault);
  });

  test(`${kind}: an error of the lock manager is no finished work and no error of the work`, async () => {
    const fault = new Error("no access");
    const requests: LockManager["request"][] = [
      () => Promise.reject(fault),
      () => {
        throw fault;
      },
    ];
    for (const request of requests) {
      const clock = new FakeClock();
      let runs = 0;
      const running = run({ locks: { request }, clock }, () => {
        runs += 1;
      });
      assert.deepEqual(await running, { ran: false, reason: "lock-error" });
      assert.deepEqual([runs, clock.running], [0, 0]);
    }
  });
}

test("each lock is asked for by its own name", async () => {
  assert.deepEqual([writeLockName, addLockName], [kinds[0].name, kinds[1].name]);
  for (const { name, run } of kinds) {
    const locks = new FakeLocks();
    await run({ locks, clock: new FakeClock() }, () => {});
    assert.deepEqual(locks.asked, [name]);
  }
});

test("the limit covers only the wait: work that has begun is not cut off by time or by leaving", async () => {
  for (const { make } of managers) {
    const locks = make();
    const clock = new FakeClock();
    const leaving = new AbortController();
    const begun = deferred<void>();
    const answer = deferred<string>();
    const running = underAddLock({ locks, clock }, leaving.signal, () => {
      begun.resolve();
      return answer.promise;
    });
    await begun.promise;
    clock.pass(600_000);
    leaving.abort();
    answer.resolve("stored");
    assert.deepEqual(await running, { ran: true, value: "stored" });
  }
});

test("add lock: the child leaves during the wait, which ends at once, and the work never runs", async (t) => {
  for (const make of [...managers.map(({ make }) => make), () => new LateLocks()]) {
    const locks = make();
    const clock = new FakeClock();
    const leaving = new AbortController();
    let runs = 0;
    const release = await hold(locks, addLockName);
    t.after(release);
    const running = underAddLock({ locks, clock }, leaving.signal, async () => {
      runs += 1;
    });
    clock.pass(1);
    leaving.abort();
    assert.deepEqual(await running, { ran: false, reason: "left" });
    release();
    await everyEarlierRequestIsOver(locks, addLockName);
    assert.deepEqual([runs, clock.running], [0, 0]);
  }
});

test("add lock: a child that has already left starts no work and asks for no lock, also without locks", async () => {
  const fake = new FakeLocks();
  for (const locks of [fake, undefined]) {
    const clock = new FakeClock();
    let runs = 0;
    const result = await underAddLock({ locks, clock }, AbortSignal.abort(), async () => {
      runs += 1;
    });
    assert.deepEqual(result, { ran: false, reason: "left" });
    assert.deepEqual([runs, clock.running], [0, 0]);
  }
  assert.deepEqual(fake.asked, []);
});

test("add lock: after the wait no listener stays on the signal of the child and no request in the queue", async (t) => {
  const leaving = new AbortController();
  const locks = new FakeLocks();
  const clock = new FakeClock();
  await underAddLock({ locks, clock }, leaving.signal, async () => {});
  assert.equal(getEventListeners(leaving.signal, "abort").length, 0);
  const release = await hold(locks, addLockName);
  t.after(release);
  const running = underAddLock({ locks, clock }, leaving.signal, async () => {});
  assert.equal(getEventListeners(leaving.signal, "abort").length, 1);
  assert.equal(locks.waiting.length, 1);
  clock.pass(30_000);
  await running;
  assert.equal(locks.waiting.length, 0);
  assert.equal(getEventListeners(leaving.signal, "abort").length, 0);
  release();
});

test("work that has begun decides the result, also when the lock manager fails meanwhile", async () => {
  const answer = deferred<string>();
  const locks: LockManager = {
    request: (_name, _options, granted) => {
      void granted();
      return Promise.reject(new Error("lock lost"));
    },
  };
  const running = underAddLock(
    { locks, clock: new FakeClock() },
    nobodyLeaves,
    () => answer.promise,
  );
  // The failure of the manager has been dealt with when the answer comes.
  await nextTurn();
  answer.resolve("stored");
  assert.deepEqual(await running, { ran: true, value: "stored" });
});

test("the write lock is free for others during an adding, and the adding takes it at its end", async () => {
  for (const { make } of managers) {
    const locking: Locking = { locks: make(), clock: new FakeClock() };
    const events: string[] = [];
    const begun = deferred<void>();
    const answer = deferred<void>();
    const adding = underAddLock(locking, nobodyLeaves, async () => {
      begun.resolve();
      await answer.promise;
      return underWriteLock(locking, () => events.push("added"));
    });
    await begun.promise;
    const other = await underWriteLock(locking, () => events.push("deleted"));
    assert.deepEqual(other, { ran: true, value: 1 });
    answer.resolve();
    assert.deepEqual(await adding, { ran: true, value: { ran: true, value: 2 } });
    assert.deepEqual(events, ["deleted", "added"]);
  }
});

test("two addings at the same time run one after the other", async () => {
  for (const { make } of managers) {
    const locking: Locking = { locks: make(), clock: new FakeClock() };
    const events: string[] = [];
    const add = (tab: string) =>
      underAddLock(locking, nobodyLeaves, async () => {
        events.push(`${tab} begins`);
        await underWriteLock(locking, () => {});
        events.push(`${tab} ends`);
      });
    await Promise.all([add("one"), add("two")]);
    assert.deepEqual(events, ["one begins", "one ends", "two begins", "two ends"]);
  }
});

test("the type check refuses work for the write lock that is not synchronous", async () => {
  const locking: Locking = { locks: undefined, clock: new FakeClock() };
  // @ts-expect-error A promise is not finished work.
  await underWriteLock(locking, async () => "later");
  const nothing: LockResult<void> = await underWriteLock(locking, () => {});
  assert.deepEqual(nothing, { ran: true, value: undefined });
});

test("the locks and the clock of the platform can be given as they are", async () => {
  const locking: Locking = { locks: navigator.locks, clock: globalThis };
  assert.deepEqual(await underWriteLock(locking, () => 1), { ran: true, value: 1 });
  assert.deepEqual(await underAddLock(locking, nobodyLeaves, async () => 2), {
    ran: true,
    value: 2,
  });
});
