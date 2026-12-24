import assert from "node:assert/strict";
import { test } from "node:test";
import { readRetryAfter } from "../api/outcome.ts";
import { FakeClock } from "../storage/fakes.ts";
import { retryWait } from "./retry-wait.ts";

test("retry wait: it is over only after the whole time and a margin for an early timer", () => {
  const clock = new FakeClock();
  const wait = retryWait(clock);
  assert.equal(wait.isWaiting(), false);
  wait.begin(60);
  clock.pass(60_000);
  assert.equal(wait.isWaiting(), true);
  clock.pass(999);
  assert.equal(wait.isWaiting(), true);
  clock.pass(1);
  assert.equal(wait.isWaiting(), false);
});

test("retry wait: of two waits the later end counts, in both orders", () => {
  for (const [first, second] of [
    [60, 10],
    [10, 60],
  ] as const) {
    const clock = new FakeClock();
    const wait = retryWait(clock);
    wait.begin(first);
    wait.begin(second);
    clock.pass(60_000);
    assert.equal(wait.isWaiting(), true);
    clock.pass(1_000);
    assert.equal(wait.isWaiting(), false);
    wait.begin(5);
    assert.equal(wait.isWaiting(), true);
  }
});

test("retry wait: whoever listens is told at the beginning and at the end, until it goes", () => {
  const clock = new FakeClock();
  const wait = retryWait(clock);
  const told: boolean[] = [];
  const stop = wait.onChange(() => told.push(wait.isWaiting()));
  wait.begin(3);
  assert.deepEqual(told, [true]);
  clock.pass(4_000);
  assert.deepEqual(told, [true, false]);
  stop();
  wait.begin(3);
  clock.pass(4_000);
  assert.deepEqual(told, [true, false]);
});

test("retry wait: the longest time that an answer can give fits into a timer of a browser", () => {
  const times: number[] = [];
  const wait = retryWait({
    setTimeout: (_, milliseconds) => times.push(milliseconds),
    clearTimeout: () => {},
  });
  wait.begin(readRetryAfter("9".repeat(40)));
  assert.equal(times.length, 1);
  assert.ok((times[0] ?? Number.POSITIVE_INFINITY) <= 2_147_483_647);
});

test("retry wait: two waits do not know each other", () => {
  const clock = new FakeClock();
  const [one, other] = [retryWait(clock), retryWait(clock)];
  one.begin(5);
  assert.deepEqual([one.isWaiting(), other.isWaiting()], [true, false]);
});
