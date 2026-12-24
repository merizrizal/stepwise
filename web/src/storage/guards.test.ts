import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { inspect } from "node:util";
import type { Pathway } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "./fakes.ts";
import {
  checkAvailability,
  type GuardedList,
  type GuardedStorage,
  guardedList,
  type Persistence,
  type StorageEvents,
} from "./guards.ts";
import { type LockManager, writeLockName } from "./locks.ts";
import { handleOfId, idOfHandle, type ProfileList, profileList } from "./profiles.ts";

const idA = "a".repeat(32);
const idB = "b".repeat(32);
const idC = "0123456789abcdef".repeat(2);
const idD = "d".repeat(32);
const idE = "e".repeat(32);

const listKey = "stepwise.profiles";
const testKey = "stepwise.test";
const copyKey = (number: number) => `stepwise.profiles.backup.${number}`;

function entryText(id: string, mark: number, pathway?: Pathway): string {
  return `{"id":"${id}","mark":${mark}${pathway === undefined ? "" : `,"pathway":"${pathway}"`}}`;
}

function listText(entries: readonly string[], version = 1): string {
  return `{"version":${version},"profiles":[${entries.join(",")}]}`;
}

const a1 = entryText(idA, 1, "explorer");
const b2 = entryText(idB, 2);
const ab = listText([a1, b2]);
const damaged = listText([a1, b2, `{"id":"${idE.slice(1)}","mark":4}`]);
const newer = listText([a1, b2], 2);

interface Page {
  readonly storage: FakeStorage;
  readonly locks: FakeLocks;
  readonly clock: FakeClock;
  readonly events: EventTarget;
  readonly list: ProfileList;
  readonly guarded: GuardedList;
}

// The part of a window that is used. Node has the target, but no StorageEvent.
const asWindow = (events: EventTarget) => events as unknown as StorageEvents;

function openPage(text?: string, persistence?: Persistence): Page {
  const storage = new FakeStorage(text === undefined ? {} : { [listKey]: text });
  const locks = new FakeLocks();
  const clock = new FakeClock();
  const events = new EventTarget();
  const list = profileList({ storage: () => storage, locking: { locks, clock } });
  const guarded = guardedList({ list, events: asWindow(events), clock, persistence });
  return { storage, locks, clock, events, list, guarded };
}

const available = ({ storage, locks, clock }: Page) =>
  checkAvailability({ storage: () => storage, locking: { locks, clock } });

// The browser tells this page that another one changed the key.
function tellChange({ events }: Page, key: string | null = listKey): void {
  events.dispatchEvent(Object.assign(new Event("storage"), { key }));
}

// Another page writes the list, and the browser tells about it.
function writeElsewhere(page: Page, text: string): void {
  page.storage.values.set(listKey, text);
  tellChange(page);
}

function shown({ list }: Page) {
  return list.read().profiles.map(({ handle, mark, pathway, saved }) => {
    const id = idOfHandle(handle);
    return pathway === undefined ? { id, mark, saved } : { id, mark, pathway, saved };
  });
}

const stored = (page: Page) => page.storage.content()[listKey];

// Ends the time of the check, with everything that it starts.
async function endOfCheck({ clock }: Page): Promise<void> {
  clock.pass(5_000);
  await nextTurn();
}

test("availability: a storage that works stays as it was, and the test value is gone", async () => {
  for (const text of [undefined, listText([]), ab]) {
    const page = openPage(text);
    const before = page.storage.content();
    assert.equal(await available(page), "available");
    assert.deepEqual(page.storage.content(), before);
    // The test value was really written, below a key that is no copy.
    assert.deepEqual(page.storage.written, [testKey]);
  }
});

test("availability: every access is made under the write lock", async () => {
  for (const text of [undefined, ab, damaged, newer]) {
    const page = openPage(text);
    const unlocked: string[] = [];
    let accesses = 0;
    page.storage.watch = (member) => {
      accesses += 1;
      if (!page.locks.held.has(writeLockName)) {
        unlocked.push(member);
      }
    };
    await available(page);
    assert.ok(accesses > 0);
    assert.deepEqual(unlocked, []);
  }
});

test("availability: damaged data gets its copy before the test value, only once, and the list stays", async () => {
  const page = openPage(damaged);
  assert.equal(await available(page), "available");
  assert.deepEqual(page.storage.written, [copyKey(1), testKey]);
  assert.equal(await available(page), "available");
  assert.deepEqual(page.storage.content(), { [copyKey(1)]: damaged, [listKey]: damaged });
});

test("availability: a due copy that cannot be written means no call, and no test value is written", async () => {
  const page = openPage(damaged);
  page.storage.refusedKeys.add(copyKey(1));
  assert.equal(await available(page), "unavailable");
  assert.deepEqual(page.storage.content(), { [listKey]: damaged });
  assert.deepEqual(page.storage.written, []);
});

test("availability: any single access that fails means no call, and the test value is gone", async () => {
  for (const text of [undefined, ab, damaged]) {
    const counting = openPage(text);
    const members: (keyof GuardedStorage)[] = [];
    counting.storage.watch = (member) => members.push(member);
    await available(counting);
    assert.ok(members.includes("removeItem"));

    for (const [at, failing] of members.entries()) {
      const page = openPage(text);
      let accesses = 0;
      page.storage.watch = () => {
        accesses += 1;
        if (accesses === at + 1) {
          throw new Error("no access");
        }
      };
      assert.equal(await available(page), "unavailable", `${at} ${failing}`);
      const content = page.storage.content();
      assert.equal(content[listKey], text);
      // Only a removal that fails itself leaves it, and the next check takes it away.
      assert.equal(testKey in content, failing === "removeItem", `${at} ${failing}`);
      page.storage.watch = () => {};
      assert.equal(await available(page), "available");
      assert.equal(testKey in page.storage.content(), false);
    }
  }
});

test("availability: a storage that takes no value, keeps the test value or cannot be reached means no call", async () => {
  const ignoring = openPage(ab);
  ignoring.storage.ignoresWrites = true;
  assert.equal(await available(ignoring), "unavailable");

  const refusing = openPage(ab);
  refusing.storage.refusedKeys.add(testKey);
  assert.equal(await available(refusing), "unavailable");

  const keeping = openPage(ab);
  keeping.storage.ignoresRemovals = true;
  assert.equal(await available(keeping), "unavailable");

  const blocked = await checkAvailability({
    storage: () => {
      throw new Error("no access");
    },
    locking: { locks: undefined, clock: new FakeClock() },
  });
  assert.equal(blocked, "unavailable");
});

test("availability: a storage without space for one more profile is found before the call", async () => {
  const longest = entryText(idD, 3, "explorer");
  for (const text of [undefined, ab]) {
    const page = openPage(text);
    const used = Object.entries(page.storage.content()).flat().join("").length;
    const grown = text === undefined ? listKey + listText([longest]) : `,${longest}`;
    page.storage.space = used + grown.length - 1;
    assert.equal(await available(page), "unavailable");
    assert.equal(testKey in page.storage.content(), false);
  }
});

test("availability: damaged data and a held write lock give no copy, no list change, no test value and no call", async () => {
  const page = openPage(damaged);
  const release = page.locks.hold(writeLockName);
  const running = available(page);
  page.clock.pass(5_000);
  assert.equal(await running, "unavailable");
  release();
  await nextTurn();
  assert.deepEqual(page.storage.content(), { [listKey]: damaged });
  assert.deepEqual(page.storage.written, []);
});

test("availability: works without locks, and means no call when the lock manager refuses", async () => {
  const refusing: LockManager = { request: () => Promise.reject(new Error("no access")) };
  for (const locks of [undefined, refusing]) {
    const storage = new FakeStorage({ [listKey]: damaged });
    const locking = { locks, clock: new FakeClock() };
    const result = await checkAvailability({ storage: () => storage, locking });
    assert.equal(result, locks === undefined ? "available" : "unavailable");
    assert.deepEqual(storage.written, locks === undefined ? [copyKey(1), testKey] : []);
  }
});

test("availability: two tabs at the same time do not take the test value from each other", async () => {
  const page = openPage(ab);
  const results = await Promise.all([available(page), available(page), available(page)]);
  assert.deepEqual(results, ["available", "available", "available"]);
  assert.deepEqual(page.storage.content(), { [listKey]: ab });
});

test("availability: newer data asks for a reload and writes nothing, until the child goes on", async () => {
  const page = openPage(newer);
  assert.equal(await available(page), "newer-data");
  assert.deepEqual(page.storage.content(), { [listKey]: newer });
  assert.deepEqual(page.storage.written, []);

  assert.equal(await page.list.goOnWithNewerData(), "written");
  assert.equal(await available(page), "available");
  assert.deepEqual(page.storage.content(), { [copyKey(1)]: newer, [listKey]: ab });
});

test("check after storing: an old list written by another page right after storing brings the ID back", async () => {
  const page = openPage(ab);
  assert.equal(await page.guarded.add(handleOfId(idC)), "written");
  writeElsewhere(page, ab);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
  assert.deepEqual(shown(page).at(-1), { id: idC, mark: 3, saved: true });
  // Also a second time.
  writeElsewhere(page, listText([]));
  await nextTurn();
  assert.equal(stored(page), listText([entryText(idC, 3)]));
});

test("check after storing: the end of the time finds a loss that no event told about", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  page.storage.values.set(listKey, ab);
  page.clock.pass(4_999);
  await nextTurn();
  assert.equal(stored(page), ab);
  page.clock.pass(1);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
});

test("check after storing: a cleared storage wakes it, another key does not", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  page.storage.values.clear();
  for (const key of [copyKey(1), testKey, "stepwise.language", ""]) {
    tellChange(page, key);
  }
  await nextTurn();
  assert.equal(stored(page), undefined);
  tellChange(page, null);
  await nextTurn();
  assert.equal(stored(page), listText([entryText(idC, 3)]));
});

test("check after storing: nothing is written or told as long as the ID is there", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  let told = 0;
  page.guarded.onChange(() => {
    told += 1;
  });
  const written = [...page.storage.written];
  writeElsewhere(page, listText([entryText(idC, 3), b2]));
  await endOfCheck(page);
  assert.deepEqual(page.storage.written, written);
  assert.equal(stored(page), listText([entryText(idC, 3), b2]));
  // Only the change by the other page was told.
  assert.equal(told, 1);
});

test("check after storing: it ends with its time, and no listener stays", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  assert.equal(getEventListeners(page.events, "storage").length, 1);
  await endOfCheck(page);
  assert.equal(getEventListeners(page.events, "storage").length, 0);
  writeElsewhere(page, ab);
  await endOfCheck(page);
  assert.equal(stored(page), ab);
});

test("check after storing: a mark that is taken meanwhile is replaced by the lowest free one", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  const others = [entryText(idD, 3), entryText(idA, 1), entryText(idE, 4)];
  writeElsewhere(page, listText(others));
  await nextTurn();
  assert.equal(stored(page), listText([...others, entryText(idC, 2)]));
});

test("check after storing: a free old mark is kept, also when a lower one is free", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  writeElsewhere(page, listText([b2]));
  await nextTurn();
  assert.equal(stored(page), listText([b2, entryText(idC, 3)]));
});

test("check after storing: the pathway that was opened last comes back too, whenever it was opened", async () => {
  const back = listText([a1, b2, entryText(idC, 3, "builder")]);
  const before = openPage(ab);
  await before.guarded.add(handleOfId(idC));
  await before.list.savePathway(handleOfId(idC), "explorer");
  await before.list.savePathway(handleOfId(idC), "builder");
  writeElsewhere(before, ab);
  await nextTurn();
  assert.equal(stored(before), back);

  // The entry is lost already, but no event has come.
  const after = openPage(ab);
  await after.guarded.add(handleOfId(idC));
  after.storage.values.set(listKey, ab);
  after.list.read();
  await after.list.savePathway(handleOfId(idC), "builder");
  assert.equal(stored(after), ab);
  await endOfCheck(after);
  assert.equal(stored(after), back);

  // Another tab opened it.
  const elsewhere = openPage(ab);
  await elsewhere.guarded.add(handleOfId(idC));
  writeElsewhere(elsewhere, back);
  await nextTurn();
  writeElsewhere(elsewhere, ab);
  await nextTurn();
  assert.equal(stored(elsewhere), back);
});

test("check after storing: two new IDs in the same time are both checked", async () => {
  const page = openPage(listText([a1]));
  await page.guarded.add(handleOfId(idB));
  page.clock.pass(2_000);
  await page.guarded.add(handleOfId(idC));
  writeElsewhere(page, listText([a1]));
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));

  // The first one has its end at 5 s, the second one at 7 s.
  page.storage.values.set(listKey, listText([a1]));
  page.clock.pass(3_000);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2]));
  page.clock.pass(2_000);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
});

test("check after storing: damaged data is copied before the ID is put back", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  writeElsewhere(page, damaged);
  await nextTurn();
  assert.deepEqual(page.storage.content(), {
    [copyKey(1)]: damaged,
    [listKey]: listText([a1, b2, entryText(idC, 3)]),
  });
});

// The moments at which a confirmed removal by this page can meet the check. Each
// one ends when the removal and what it met are over.
const removalMoments: readonly { name: string; run: (page: Page) => Promise<void> }[] = [
  {
    name: "before the check begins",
    run: async (page) => {
      await page.list.remove(handleOfId(idC));
      writeElsewhere(page, ab);
    },
  },
  {
    name: "after another page has lost it, before the check begins",
    run: async (page) => {
      page.storage.values.set(listKey, ab);
      assert.equal(await page.list.remove(handleOfId(idC)), "written");
      tellChange(page);
    },
  },
  {
    name: "in front of the check, both waiting for the lock",
    run: async (page) => {
      const release = page.locks.hold(writeLockName);
      const removing = page.list.remove(handleOfId(idC));
      writeElsewhere(page, ab);
      release();
      assert.equal(await removing, "written");
    },
  },
  {
    name: "behind the check, both waiting for the lock",
    run: async (page) => {
      const release = page.locks.hold(writeLockName);
      writeElsewhere(page, ab);
      const removing = page.list.remove(handleOfId(idC));
      release();
      assert.equal(await removing, "written");
    },
  },
  {
    name: "after a check has put it back",
    run: async (page) => {
      writeElsewhere(page, ab);
      await nextTurn();
      assert.ok(stored(page)?.includes(idC));
      assert.equal(await page.list.remove(handleOfId(idC)), "written");
    },
  },
];

for (const { name, run } of removalMoments) {
  test(`check after storing: a profile deleted by this tab in the same time stays away, ${name}`, async () => {
    const page = openPage(ab);
    await page.guarded.add(handleOfId(idC));
    await run(page);
    await nextTurn();
    for (const step of [() => tellChange(page), () => page.clock.pass(5_000)]) {
      assert.equal(stored(page), ab);
      assert.equal(shown(page).length, 2);
      step();
      await nextTurn();
    }
    assert.equal(stored(page), ab);
    assert.equal(shown(page).length, 2);
  });
}

test("check after storing: an ID that was removed and then added on purpose is checked again", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  await page.list.remove(handleOfId(idC));
  assert.equal(await page.guarded.add(handleOfId(idC)), "written");
  writeElsewhere(page, ab);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
});

test("check after storing: a removal that failed does not stop it", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  page.storage.refusedKeys.add(listKey);
  assert.equal(await page.list.remove(handleOfId(idC)), "failed");
  page.storage.refusedKeys.clear();
  writeElsewhere(page, ab);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
});

const checkFaults: readonly { name: string; begin: (page: Page) => () => void }[] = [
  { name: "a write lock that does not come", begin: ({ locks }) => locks.hold(writeLockName) },
  {
    name: "no space for the list",
    begin: ({ storage }) => {
      storage.refusedKeys.add(listKey);
      return () => storage.refusedKeys.clear();
    },
  },
  {
    name: "a write that silently stores nothing",
    begin: ({ storage }) => {
      storage.ignoresWrites = true;
      return () => {
        storage.ignoresWrites = false;
      };
    },
  },
  {
    name: "a storage that throws",
    begin: ({ storage }) => {
      storage.throwing.add("getItem");
      return () => storage.throwing.clear();
    },
  },
];

for (const { name, begin } of checkFaults) {
  test(`check after storing: ${name}, the ID stays in memory as not saved and another try stores it`, async () => {
    const page = openPage(ab);
    await page.guarded.add(handleOfId(idC));
    await page.list.savePathway(handleOfId(idC), "builder");
    let told = 0;
    page.guarded.onChange(() => {
      told += 1;
    });
    const end = begin(page);
    page.storage.values.set(listKey, ab);
    // The check at the end of its time begins, and its wait for a lock ends.
    await endOfCheck(page);
    await endOfCheck(page);
    end();
    await nextTurn();
    assert.equal(told, 1);
    assert.equal(stored(page), ab);
    const entry = { id: idC, mark: 3, pathway: "builder" };
    assert.deepEqual(shown(page).at(-1), { ...entry, saved: false });

    assert.equal(await page.guarded.add(handleOfId(idC)), "written");
    assert.deepEqual(shown(page).at(-1), { ...entry, saved: true });
    assert.equal(stored(page), listText([a1, b2, entryText(idC, 3, "builder")]));
  });
}

test("check after storing: an ID that goes only while the check waits in vain is kept in memory", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  const release = page.locks.hold(writeLockName);
  page.clock.pass(5_000);
  page.storage.values.set(listKey, ab);
  await endOfCheck(page);
  release();
  await nextTurn();
  assert.equal(stored(page), ab);
  assert.deepEqual(shown(page).at(-1), { id: idC, mark: 3, saved: false });
});

test("check after storing: a newer list stays unchanged until the child goes on, and the ID is kept in memory", async () => {
  const page = openPage(ab);
  await page.guarded.add(handleOfId(idC));
  let told = 0;
  page.guarded.onChange(() => {
    told += 1;
  });
  writeElsewhere(page, newer);
  await nextTurn();
  // Once by the event and once by the check.
  assert.equal(told, 2);
  await endOfCheck(page);
  assert.deepEqual(page.storage.content(), { [listKey]: newer });
  assert.deepEqual(shown(page).at(-1), { id: idC, mark: 3, saved: false });
  assert.equal(await page.guarded.add(handleOfId(idC)), "newer-data");
  assert.deepEqual(page.storage.content(), { [listKey]: newer });

  assert.equal(await page.list.goOnWithNewerData(), "written");
  assert.equal(await page.guarded.add(handleOfId(idC)), "written");
  assert.deepEqual(page.storage.content(), {
    [copyKey(1)]: newer,
    [listKey]: listText([a1, b2, entryText(idC, 3)]),
  });
});

test("check after storing: only an ID that was stored now is checked", async () => {
  const page = openPage(ab);
  assert.equal(await page.guarded.add(handleOfId(idA)), "already-there");
  page.storage.refusedKeys.add(listKey);
  assert.equal(await page.guarded.add(handleOfId(idC)), "failed");
  assert.equal(getEventListeners(page.events, "storage").length, 0);

  // Another try that works is a new ID as well.
  page.storage.refusedKeys.clear();
  assert.equal(await page.guarded.add(handleOfId(idC)), "written");
  writeElsewhere(page, ab);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
});

test("check after storing: works without locks", async () => {
  const storage = new FakeStorage({ [listKey]: ab });
  const clock = new FakeClock();
  const events = new EventTarget();
  const list = profileList({ storage: () => storage, locking: { locks: undefined, clock } });
  const persistence = undefined;
  const guarded = guardedList({ list, events: asWindow(events), clock, persistence });
  await guarded.add(handleOfId(idC));
  storage.values.set(listKey, ab);
  clock.pass(5_000);
  await nextTurn();
  assert.equal(storage.content()[listKey], listText([a1, b2, entryText(idC, 3)]));
});

test("check after storing: over many mixed steps every ID that was not removed is there at the end, and no other", async (t) => {
  // Always the same numbers, so that a failure can be repeated.
  let seed = 7;
  const pick = (count: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % count;
  };
  const ids = Array.from({ length: 5 }, (_, at) => `${at + 1}`.repeat(32));
  const count = { lost: 0, removed: 0, waited: 0 };

  for (let round = 0; round < 300; round += 1) {
    const page = openPage();
    const expected = new Set<string>();
    const running: Promise<unknown>[] = [];
    let release: (() => void) | undefined;
    for (let step = 0; step < 12; step += 1) {
      const id = ids[pick(ids.length)] as string;
      const kind = pick(6);
      if (kind < 2) {
        running.push(page.guarded.add(handleOfId(id)));
        expected.add(id);
      } else if (kind === 2 && expected.has(id)) {
        running.push(page.list.remove(handleOfId(id)));
        expected.delete(id);
        count.removed += 1;
      } else if (kind === 3) {
        running.push(page.list.savePathway(handleOfId(id), "builder"));
      } else if (kind === 4) {
        // Another page writes a list in which some entries are missing.
        const { profiles = [] } = JSON.parse(stored(page) ?? "{}") as { profiles?: unknown[] };
        const old = profiles.filter(() => pick(2) === 0);
        count.lost += profiles.length - old.length;
        page.storage.values.set(listKey, JSON.stringify({ version: 1, profiles: old }));
        if (pick(2) === 0) {
          tellChange(page);
        }
      } else if (release === undefined) {
        release = page.locks.hold(writeLockName);
        count.waited += 1;
      } else {
        release();
        release = undefined;
      }
      if (pick(2) === 0) {
        await nextTurn();
      }
    }
    release?.();
    await Promise.all(running);
    await endOfCheck(page);
    const { profiles } = JSON.parse(stored(page) ?? listText([])) as { profiles: { id: string }[] };
    assert.deepEqual(new Set(profiles.map(({ id }) => id)), expected, `round ${round}`);
    assert.ok(shown(page).every(({ saved }) => saved));
  }
  t.diagnostic(JSON.stringify(count));
  assert.ok(count.lost > 100 && count.removed > 100 && count.waited > 100);
});

test("listeners: a change of the list or of the whole storage by another tab is told, another key is not", () => {
  const page = openPage(ab);
  let told = 0;
  page.guarded.onChange(() => {
    told += 1;
  });
  for (const key of [copyKey(1), testKey, "stepwise.language", ""]) {
    tellChange(page, key);
  }
  assert.equal(told, 0);
  tellChange(page);
  tellChange(page, null);
  assert.equal(told, 2);
});

test("listeners: each one can be taken away, also when the same one was given twice", () => {
  const page = openPage(ab);
  let told = 0;
  const listener = () => {
    told += 1;
  };
  const stopOne = page.guarded.onChange(listener);
  const stopOther = page.guarded.onChange(listener);
  tellChange(page);
  assert.equal(told, 2);
  stopOne();
  stopOne();
  tellChange(page);
  assert.equal(told, 3);
  stopOther();
  tellChange(page);
  assert.equal(told, 3);
  assert.equal(getEventListeners(page.events, "storage").length, 0);
});

test("listeners: one that is taken away by another during the telling is not called any more", () => {
  const page = openPage(ab);
  let told = 0;
  page.guarded.onChange(() => stopSecond());
  const stopSecond = page.guarded.onChange(() => {
    told += 1;
  });
  tellChange(page);
  assert.equal(told, 0);
});

test("listeners: one that throws stops neither the others nor the check", async () => {
  const page = openPage(ab);
  let told = 0;
  page.guarded.onChange(() => {
    throw new Error("made up");
  });
  page.guarded.onChange(() => {
    told += 1;
  });
  await page.guarded.add(handleOfId(idC));
  writeElsewhere(page, ab);
  await nextTurn();
  assert.equal(stored(page), listText([a1, b2, entryText(idC, 3)]));
  assert.equal(told, 2);
  await endOfCheck(page);
  assert.equal(getEventListeners(page.events, "storage").length, 1);
});

test("listeners: a lost ID is in every reading from the event on, and its return is told", async () => {
  const page = openPage(ab);
  const readings: unknown[] = [];
  // The listener was there before the check.
  page.guarded.onChange(() => readings.push(shown(page).at(-1)));
  await page.guarded.add(handleOfId(idC));
  const release = page.locks.hold(writeLockName);
  writeElsewhere(page, ab);
  release();
  await nextTurn();
  assert.deepEqual(readings, [
    { id: idC, mark: 3, saved: false },
    { id: idC, mark: 3, saved: true },
  ]);
});

test("persistence: the browser is asked once, after the first profile was stored", async () => {
  const asked: (string | undefined)[] = [];
  const persistence: Persistence = {
    async persist() {
      // A browser refuses a call without its own object.
      assert.equal(this, persistence);
      asked.push(stored(page));
      return false;
    },
  };
  const page = openPage(undefined, persistence);
  page.storage.refusedKeys.add(listKey);
  assert.equal(await page.guarded.add(handleOfId(idA)), "failed");
  await nextTurn();
  assert.deepEqual(asked, []);

  page.storage.refusedKeys.clear();
  assert.equal(await page.guarded.add(handleOfId(idA)), "written");
  await page.guarded.add(handleOfId(idB));
  await page.list.remove(handleOfId(idA));
  await page.list.remove(handleOfId(idB));
  await page.guarded.add(handleOfId(idC));
  await nextTurn();
  assert.deepEqual(asked, [listText([entryText(idA, 1)])]);
});

test("persistence: a browser with profiles is not asked again", async () => {
  let asked = 0;
  const page = openPage(ab, {
    persist: async () => {
      asked += 1;
      return true;
    },
  });
  await page.guarded.add(handleOfId(idC));
  await nextTurn();
  assert.equal(asked, 0);
});

test("persistence: no answer, a missing function and every error change nothing", async () => {
  const kinds: readonly (Persistence | undefined)[] = [
    undefined,
    {},
    { persist: () => new Promise(() => {}) },
    { persist: () => Promise.reject(new Error("made up")) },
    {
      persist: () => {
        throw new Error("made up");
      },
    },
  ];
  for (const persistence of kinds) {
    const page = openPage(undefined, persistence);
    assert.equal(await page.guarded.add(handleOfId(idA)), "written");
    // A rejection that nobody catches would fail this test.
    await nextTurn();
    assert.equal(stored(page), listText([entryText(idA, 1)]));
  }
});

test("no result and no printed object shows an ID", async () => {
  const page = openPage(damaged);
  const values = [
    await available(page),
    await page.guarded.add(handleOfId(idC)),
    await page.list.putBack(handleOfId(idC)),
    await page.list.goOnWithNewerData(),
    page.guarded,
    page.list,
  ];
  const texts = inspect(values, { showHidden: true, depth: 9, getters: true });
  for (const id of [idA, idB, idC]) {
    assert.ok(!texts.includes(id.slice(0, 8)));
  }
});

test("the type check accepts the browser's own window, storage and persistence", () => {
  // Never called, because Node has none of them.
  const inBrowser = (window: Window, list: ProfileList) => [
    checkAvailability({
      storage: () => window.localStorage,
      locking: { locks: window.navigator.locks, clock: window },
    }),
    guardedList({ list, events: window, clock: window, persistence: window.navigator.storage }),
  ];
  assert.equal(typeof inBrowser, "function");
});
