import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import type { Pathway } from "../keys.ts";
import type { BackupStorage } from "./backup.ts";
import { FakeClock, FakeLocks, FakeStorage } from "./fakes.ts";
import { type LockManager, writeLockName } from "./locks.ts";
import {
  handleOfId,
  idOfHandle,
  type ProfileHandle,
  type ProfileList,
  profileList,
} from "./profiles.ts";

const idA = "a".repeat(32);
const idB = "b".repeat(32);
const idC = "0123456789abcdef".repeat(2);
const idD = "d".repeat(32);
const idE = "e".repeat(32);
const zeros = "0".repeat(32);
const allIds = [idA, idB, idC, idD, idE];

const listKey = "stepwise.profiles";
const copyKey = (number: number) => `stepwise.profiles.backup.${number}`;

// The entries are written out as text, so that "unchanged" means every character.
function entryText(id: string, mark: number, pathway?: Pathway): string {
  return `{"id":"${id}","mark":${mark}${pathway === undefined ? "" : `,"pathway":"${pathway}"`}}`;
}

function listText(entries: readonly string[], version = 1): string {
  return `{"version":${version},"profiles":[${entries.join(",")}]}`;
}

const a1 = entryText(idA, 1, "explorer");
const b2 = entryText(idB, 2);
const c3 = entryText(idC, 3, "builder");
const abc = listText([a1, b2, c3]);
// A and B can be used, the entry with the shortened ID cannot.
const lostEntry = `{"id":"${idE.slice(1)}","mark":4}`;
const damaged = listText([a1, b2, lostEntry]);
const newer = listText([a1, b2], 2);

interface Page {
  readonly list: ProfileList;
  readonly storage: FakeStorage;
  readonly locks: FakeLocks;
  readonly clock: FakeClock;
}

function openPage(text?: string, copies: Record<string, string> = {}): Page {
  const storage = new FakeStorage(text === undefined ? copies : { [listKey]: text, ...copies });
  const locks = new FakeLocks();
  const clock = new FakeClock();
  return {
    list: profileList({ storage: () => storage, locking: { locks, clock } }),
    storage,
    locks,
    clock,
  };
}

// What a reading shows, with IDs in place of handles, so that it can be compared.
function shown(list: ProfileList) {
  return list.read().profiles.map(({ handle, mark, pathway, saved }) => {
    const id = idOfHandle(handle);
    return pathway === undefined ? { id, mark, saved } : { id, mark, pathway, saved };
  });
}

// Ways in which a write can fail, and how each of them ends.
interface Fault {
  readonly name: string;
  readonly begin: (page: Page) => () => void;
}

const throwing = (member: keyof BackupStorage): Fault => ({
  name: `${member} throws`,
  begin: ({ storage }) => {
    storage.throwing.add(member);
    return () => storage.throwing.delete(member);
  },
});

const listFaults: readonly Fault[] = [
  throwing("getItem"),
  throwing("setItem"),
  {
    name: "no space for the list",
    begin: ({ storage }) => {
      storage.refusedKeys.add(listKey);
      return () => storage.refusedKeys.delete(listKey);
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
];

const lockFault: Fault = {
  name: "a write lock that does not come",
  begin: ({ locks }) => locks.hold(writeLockName),
};

// Runs an action while the fault lasts. A wait for a lock is brought to its end.
async function during<T>(page: Page, fault: Fault, action: () => Promise<T>): Promise<T> {
  const end = fault.begin(page);
  const running = action();
  page.clock.pass(5_000);
  const result = await running;
  end();
  return result;
}

// Every kind of write, each on a list that holds A and B in front.
const writes: readonly { kind: string; run: (list: ProfileList) => Promise<unknown> }[] = [
  { kind: "adding", run: (list) => list.add(handleOfId(idD)) },
  { kind: "removing", run: (list) => list.remove(handleOfId(idA)) },
  { kind: "the last pathway", run: (list) => list.savePathway(handleOfId(idB), "builder") },
  { kind: "a repaired mark", run: (list) => list.saveRepair() },
  { kind: "putting back", run: (list) => list.putBack(handleOfId(idD)) },
];

test("reading gives handles with mark and pathway in stored order, and writes nothing", () => {
  const { list, storage } = openPage(abc);
  assert.equal(list.read().state, "fine");
  assert.deepEqual(shown(list), [
    { id: idA, mark: 1, pathway: "explorer", saved: true },
    { id: idB, mark: 2, saved: true },
    { id: idC, mark: 3, pathway: "builder", saved: true },
  ]);
  assert.deepEqual(storage.written, []);
});

test("reading says what was stored, and damaged or newer data is not nothing", () => {
  const states = [
    { text: undefined, state: "nothing", ids: [] },
    { text: listText([]), state: "fine", ids: [] },
    { text: "", state: "damaged", ids: [] },
    { text: damaged, state: "damaged", ids: [idA, idB] },
    { text: newer, state: "newer", ids: [idA, idB] },
  ];
  for (const { text, state, ids } of states) {
    const { list } = openPage(text);
    assert.equal(list.read().state, state, text);
    assert.deepEqual(
      shown(list).map(({ id }) => id),
      ids,
      text,
    );
  }
});

test("reading: a storage that cannot be reached has a state of its own and does not throw", () => {
  const { list, storage } = openPage(abc);
  storage.throwing.add("getItem");
  assert.deepEqual(list.read(), { state: "unreachable", profiles: [] });

  const blocked = profileList({
    storage: () => {
      throw new Error("no access");
    },
    locking: { locks: undefined, clock: new FakeClock() },
  });
  assert.deepEqual(blocked.read(), { state: "unreachable", profiles: [] });
});

test("the same ID keeps its handle, also when its entry moves, goes and comes back", () => {
  const { list, storage } = openPage(abc);
  const [handleA, handleB, handleC] = list.read().profiles.map(({ handle }) => handle);
  assert.ok(handleA && handleB && handleC);
  assert.equal(new Set([handleA, handleB, handleC]).size, 3);

  storage.values.set(listKey, listText([c3, a1]));
  assert.equal(list.read().profiles[0]?.handle, handleC);
  assert.equal(list.read().profiles[1]?.handle, handleA);
  assert.equal(list.read().profiles.length, 2);

  storage.values.set(listKey, listText([b2]));
  assert.equal(list.read().profiles[0]?.handle, handleB);
  assert.equal(handleOfId(idB), handleB);
  assert.deepEqual([handleA, handleB, handleC].map(idOfHandle), [idA, idB, idC]);
});

test("a handle that is printed, joined to a text or turned into JSON shows no ID", async () => {
  const page = openPage(damaged);
  page.storage.refusedKeys.add(copyKey(1));
  const results = [
    await page.list.add(handleOfId(idD)),
    await page.list.remove(handleOfId(idA)),
    await page.list.savePathway(handleOfId(idB), "builder"),
  ];
  const reading = page.list.read();
  assert.equal(reading.profiles.length, 3);
  const handle = reading.profiles[0]?.handle as ProfileHandle;
  assert.ok(Object.isFrozen(handle));
  assert.deepEqual(Reflect.ownKeys(handle), []);

  for (const value of [handle, reading, results, page.list, handleOfId, idOfHandle]) {
    const texts = [
      `${value}`,
      JSON.stringify(value) ?? "",
      inspect(value, { showHidden: true, depth: 9, getters: true }),
    ];
    for (const id of allIds) {
      // Also no part of an ID.
      assert.ok(!texts.join("\n").includes(id.slice(0, 8)));
    }
  }
});

test("an object that is no handle leads to no ID and writes nothing", async () => {
  const { list, storage } = openPage(abc);
  const madeUp = Object.freeze({}) as ProfileHandle;
  assert.equal(idOfHandle(madeUp), undefined);
  assert.equal(await list.add(madeUp), "failed");
  assert.equal(await list.remove(madeUp), "failed");
  await list.savePathway(madeUp, "builder");
  assert.equal(list.wasRemovedHere(madeUp), false);
  assert.deepEqual(storage.written, []);
  assert.equal(list.read().profiles.length, 3);
});

test("adding: the first profile gives exactly the text of version 1", async () => {
  const { list, storage } = openPage();
  assert.equal(await list.add(handleOfId(idA)), "written");
  assert.deepEqual(storage.content(), { [listKey]: listText([entryText(idA, 1)]) });
  assert.deepEqual(shown(list), [{ id: idA, mark: 1, saved: true }]);
});

test("adding: a new ID comes to the end with the lowest free mark, and the others stay", async () => {
  const { list, storage } = openPage(listText([c3, a1]));
  assert.equal(await list.add(handleOfId(idB)), "written");
  assert.deepEqual(storage.content(), { [listKey]: listText([c3, a1, entryText(idB, 2)]) });
});

test("adding: a fifth ID is kept too", async () => {
  const four = [a1, b2, c3, entryText(idD, 4)];
  const { list, storage } = openPage(listText(four));
  assert.equal(await list.add(handleOfId(idE)), "written");
  assert.deepEqual(storage.content(), { [listKey]: listText([...four, entryText(idE, 5)]) });
  assert.equal(list.read().profiles.length, 5);
});

test("adding: an ID that is there keeps its entry, and nothing is written", async () => {
  for (const text of [abc, damaged, newer]) {
    const { list, storage } = openPage(text);
    const before = shown(list);
    assert.equal(await list.add(handleOfId(idA)), "already-there");
    assert.deepEqual(storage.content(), { [listKey]: text });
    assert.deepEqual(storage.written, []);
    assert.deepEqual(shown(list), before);
  }
});

test("adding: damaged data is copied first, and its usable entries stay", async () => {
  const { list, storage } = openPage(damaged);
  assert.equal(await list.add(handleOfId(idC)), "written");
  assert.deepEqual(storage.content(), {
    [copyKey(1)]: damaged,
    [listKey]: listText([a1, b2, entryText(idC, 3)]),
  });
  assert.deepEqual(storage.written, [copyKey(1), listKey]);
});

for (const text of [undefined, abc, damaged]) {
  const copyFault: Fault = {
    name: "no space for a due copy",
    begin: ({ storage }) => {
      storage.refusedKeys.add(copyKey(1));
      return () => storage.refusedKeys.delete(copyKey(1));
    },
  };
  const faults = [...listFaults, lockFault, ...(text === damaged ? [copyFault] : [])];
  const data = text === undefined ? "nothing" : text === abc ? "a fine list" : "damaged data";
  for (const fault of faults) {
    test(`adding over ${data}: ${fault.name}, the ID stays in memory and another try stores it`, async () => {
      const page = openPage(text);
      const before = shown(page.list);
      const handle = handleOfId(idD);
      assert.equal(await during(page, fault, () => page.list.add(handle)), "failed");
      assert.equal(page.storage.content()[listKey], text);
      const mark = before.length + 1;
      assert.deepEqual(shown(page.list), [...before, { id: idD, mark, saved: false }]);
      assert.equal(page.list.read().profiles.at(-1)?.handle, handle);

      assert.equal(await page.list.add(handle), "written");
      assert.deepEqual(shown(page.list), [...before, { id: idD, mark, saved: true }]);
      assert.ok(page.storage.content()[listKey]?.endsWith(`${entryText(idD, mark)}]}`));
    });
  }
}

test("adding: the ID is in the reading at once, also while the write waits for its lock", async () => {
  const { list, storage, locks } = openPage(listText([a1]));
  const release = locks.hold(writeLockName);
  const running = list.add(handleOfId(idB));
  assert.deepEqual(shown(list).at(-1), { id: idB, mark: 2, saved: false });
  assert.deepEqual(storage.written, []);
  release();
  assert.equal(await running, "written");
  assert.deepEqual(shown(list).at(-1), { id: idB, mark: 2, saved: true });
});

test("adding over newer data writes nothing and keeps the ID in memory for another try", async () => {
  const { list, storage } = openPage(newer);
  assert.equal(await list.add(handleOfId(idC)), "newer-data");
  assert.deepEqual(storage.content(), { [listKey]: newer });
  assert.deepEqual(shown(list).at(-1), { id: idC, mark: 3, saved: false });
  assert.equal(list.read().state, "newer");

  storage.values.set(listKey, listText([a1, b2]));
  assert.equal(await list.add(handleOfId(idC)), "written");
  assert.equal(storage.content()[listKey], listText([a1, b2, entryText(idC, 3)]));
});

test("an ID that does not have the form of one is neither kept nor removed, and that is no success", async () => {
  for (const id of ["", "short", idA.toUpperCase(), `${idA}a`, `${idA}\n`]) {
    const { list, storage } = openPage(abc, { [copyKey(1)]: damaged });
    const before = shown(list);
    assert.equal(await list.add(handleOfId(id)), "failed");
    assert.equal(await list.putBack(handleOfId(id)), "failed");
    assert.equal(await list.remove(handleOfId(id)), "failed");
    assert.deepEqual(storage.content(), { [listKey]: abc, [copyKey(1)]: damaged });
    assert.deepEqual(storage.written, []);
    assert.deepEqual(shown(list), before);
  }
});

test("not saved: entries have marks of their own, and another try writes the mark that is shown", async () => {
  const page = openPage(listText([a1]));
  const [refuses] = listFaults.filter(({ name }) => name === "no space for the list");
  assert.ok(refuses);
  await during(page, refuses, () => page.list.add(handleOfId(idB)));
  await during(page, refuses, () => page.list.add(handleOfId(idC)));
  assert.deepEqual(
    shown(page.list).map(({ mark, saved }) => [mark, saved]),
    [
      [1, true],
      [2, false],
      [3, false],
    ],
  );
  assert.equal(await page.list.add(handleOfId(idC)), "written");
  assert.equal(page.storage.content()[listKey], listText([a1, entryText(idC, 3)]));

  // Somebody else takes the mark that B was shown with.
  page.storage.values.set(listKey, listText([a1, entryText(idC, 3), entryText(idD, 2)]));
  assert.deepEqual(shown(page.list).at(-1), { id: idB, mark: 4, saved: false });
  assert.equal(await page.list.add(handleOfId(idB)), "written");
  assert.equal(
    page.storage.content()[listKey],
    listText([a1, entryText(idC, 3), entryText(idD, 2), entryText(idB, 4)]),
  );
});

test("not saved: an entry that somebody else stored is saved, and does not come back when it goes", async () => {
  const page = openPage(listText([a1]));
  await during(page, lockFault, () => page.list.add(handleOfId(idB)));
  page.storage.values.set(listKey, listText([a1, entryText(idB, 7)]));
  assert.deepEqual(shown(page.list).at(-1), { id: idB, mark: 7, saved: true });
  assert.equal(await page.list.add(handleOfId(idB)), "already-there");

  page.storage.values.set(listKey, listText([a1]));
  assert.deepEqual(
    shown(page.list).map(({ id }) => id),
    [idA],
  );
});

test("not saved: an entry keeps its mark when another profile goes", async () => {
  const page = openPage(listText([a1, b2]));
  await during(page, lockFault, () => page.list.add(handleOfId(idC)));
  await page.list.remove(handleOfId(idA));
  assert.deepEqual(shown(page.list), [
    { id: idB, mark: 2, saved: true },
    { id: idC, mark: 3, saved: false },
  ]);
  assert.equal(await page.list.add(handleOfId(idC)), "written");
  assert.equal(page.storage.content()[listKey], listText([b2, entryText(idC, 3)]));
});

test("adding: an ID that was stored here and removed elsewhere does not come back", async () => {
  const { list, storage } = openPage(listText([a1]));
  assert.equal(await list.add(handleOfId(idB)), "written");
  storage.values.set(listKey, listText([a1]));
  assert.deepEqual(shown(list), [{ id: idA, mark: 1, pathway: "explorer", saved: true }]);
});

test("adding: an ID that came and went elsewhere during the wait is stored all the same", async () => {
  const { list, storage, locks } = openPage(listText([a1]));
  const release = locks.hold(writeLockName);
  const running = list.add(handleOfId(idB));
  storage.values.set(listKey, listText([a1, b2]));
  assert.equal(list.read().profiles.length, 2);
  storage.values.set(listKey, listText([a1]));
  assert.equal(list.read().profiles.length, 1);
  release();
  assert.equal(await running, "written");
  assert.equal(storage.content()[listKey], listText([a1, b2]));
});

test("adding: several at the same time, in one page and in two, are all kept", async () => {
  const { list, storage, locks, clock } = openPage(listText([a1]));
  const other = profileList({ storage: () => storage, locking: { locks, clock } });
  const results = await Promise.all([
    list.add(handleOfId(idB)),
    other.add(handleOfId(idC)),
    list.add(handleOfId(idD)),
    list.add(handleOfId(idB)),
    other.add(handleOfId(idE)),
  ]);
  assert.deepEqual(results, ["written", "written", "written", "already-there", "written"]);
  for (const one of [list, other]) {
    assert.deepEqual(
      shown(one).map(({ id, mark, saved }) => [id, mark, saved]),
      [idA, idB, idC, idD, idE].map((id, at) => [id, at + 1, true]),
    );
  }
});

test("removing: only that entry goes, the others stay in every character", async () => {
  const { list, storage } = openPage(abc);
  assert.equal(await list.remove(handleOfId(idB)), "written");
  assert.deepEqual(storage.content(), { [listKey]: listText([a1, c3]) });
  assert.equal(await list.remove(handleOfId(idA)), "written");
  assert.equal(await list.remove(handleOfId(idC)), "written");
  assert.deepEqual(storage.content(), { [listKey]: listText([]) });
});

test("removing: an entry that has moved since the reading goes, not the one in its place", async () => {
  const { list, storage } = openPage(abc);
  const second = list.read().profiles[1]?.handle as ProfileHandle;
  const d9 = entryText(idD, 9);
  storage.values.set(listKey, listText([d9, c3, b2, a1]));
  assert.equal(await list.remove(second), "written");
  assert.deepEqual(storage.content(), { [listKey]: listText([d9, c3, a1]) });
});

test("removing: an entry that is gone already is a success, and the copies lose the ID all the same", async () => {
  const { list, storage } = openPage(abc, { [copyKey(2)]: `${idA} ${idB}` });
  const first = list.read().profiles[0]?.handle as ProfileHandle;
  storage.values.set(listKey, listText([b2, c3]));
  assert.equal(await list.remove(first), "written");
  assert.deepEqual(storage.content(), {
    [listKey]: listText([b2, c3]),
    [copyKey(2)]: `${zeros} ${idB}`,
  });
  assert.deepEqual(storage.written, [copyKey(2)]);

  // Damaged data without the ID is not touched either.
  storage.values.set(listKey, damaged);
  assert.equal(await list.remove(handleOfId(idD)), "written");
  assert.deepEqual(storage.written, [copyKey(2)]);
});

test("removing: every entry with the ID goes, also one that spells it differently", async () => {
  const spelled = a1.replace(idA, `\\u0061${idA.slice(1)}`);
  for (const text of [listText([a1, b2, entryText(idA, 4)]), listText([spelled, b2])]) {
    const { list, storage } = openPage(text);
    assert.deepEqual(
      shown(list).map(({ id }) => id),
      [idA, idB],
    );
    assert.equal(await list.remove(handleOfId(idA)), "written");
    assert.deepEqual(storage.content(), { [listKey]: listText([b2]) });
  }
});

test("removing from damaged data makes a copy, and the ID is in neither the list nor a copy", async () => {
  const { list, storage } = openPage(damaged, { [copyKey(1)]: `earlier ${idA}` });
  assert.equal(await list.remove(handleOfId(idA)), "written");
  assert.deepEqual(storage.content(), {
    [copyKey(1)]: `earlier ${zeros}`,
    [copyKey(2)]: damaged.replace(idA, zeros),
    [listKey]: listText([b2]),
  });
  // The copy, the blanking of both copies, and the list at the end.
  assert.equal(storage.written[0], copyKey(2));
  assert.deepEqual(storage.written.slice(1, -1).sort(), [copyKey(1), copyKey(2)]);
  assert.equal(storage.written.at(-1), listKey);
});

test("removing: an ID that only the unreadable part of the text holds goes from there too", async () => {
  const cut = `{"version":1,"profiles":[${b2},{"id":"${idA}","mar`;
  const { list, storage } = openPage(cut);
  assert.equal(await list.remove(handleOfId(idA)), "written");
  assert.deepEqual(storage.content(), {
    [copyKey(1)]: cut.replace(idA, zeros),
    [listKey]: listText([]),
  });
  assert.ok(storage.content()[copyKey(1)]?.includes(idB));
});

const removalFaults: readonly { text: string; fault: Fault }[] = [
  ...[...listFaults, lockFault].map((fault) => ({ text: abc, fault })),
  ...[...listFaults, lockFault, throwing("length"), throwing("key")].map((fault) => ({
    text: damaged,
    fault,
  })),
  ...[1, 2].map((number) => ({
    text: damaged,
    fault: {
      name: `copy ${number} cannot be written`,
      begin: ({ storage }: Page) => {
        storage.refusedKeys.add(copyKey(number));
        return () => storage.refusedKeys.delete(copyKey(number));
      },
    },
  })),
];

for (const { text, fault } of removalFaults) {
  const data = text === abc ? "a fine list" : "damaged data";
  test(`removing from ${data}: ${fault.name}, the entry stays and a second try finishes`, async () => {
    const page = openPage(text, { [copyKey(1)]: `earlier ${idA} ${idC}` });
    const before = shown(page.list);
    const handle = handleOfId(idA);
    assert.equal(await during(page, fault, () => page.list.remove(handle)), "failed");
    assert.equal(page.storage.content()[listKey], text);
    assert.deepEqual(shown(page.list), before);
    assert.equal(page.list.wasRemovedHere(handle), false);

    assert.equal(await page.list.remove(handle), "written");
    assert.deepEqual(shown(page.list), before.slice(1));
    const values = Object.values(page.storage.content());
    assert.ok(values.every((value) => !value.includes(idA)));
    assert.equal(page.storage.content()[copyKey(1)], `earlier ${zeros} ${idC}`);
  });
}

test("removing over newer data changes nothing and says why, also for an entry in memory", async () => {
  const copy = `${idA} ${idC}`;
  const { list, storage } = openPage(newer, { [copyKey(1)]: copy });
  await list.add(handleOfId(idC));
  for (const id of [idA, idC, idD]) {
    assert.equal(await list.remove(handleOfId(id)), "newer-data");
    assert.equal(list.wasRemovedHere(handleOfId(id)), false);
  }
  assert.deepEqual(storage.content(), { [listKey]: newer, [copyKey(1)]: copy });
  assert.deepEqual(
    shown(list).map(({ id }) => id),
    [idA, idB, idC],
  );
});

test("removing an entry that is not saved takes it out of memory, but not when a step fails", async () => {
  const page = openPage(listText([a1]), { [copyKey(1)]: idB });
  await during(page, lockFault, () => page.list.add(handleOfId(idB)));
  assert.equal(await during(page, lockFault, () => page.list.remove(handleOfId(idB))), "failed");
  assert.deepEqual(shown(page.list).at(-1), { id: idB, mark: 2, saved: false });

  assert.equal(await page.list.remove(handleOfId(idB)), "written");
  assert.deepEqual(page.storage.content(), { [listKey]: listText([a1]), [copyKey(1)]: zeros });
  assert.deepEqual(
    shown(page.list).map(({ id }) => id),
    [idA],
  );
});

test("removing during an adding that waits for the lock: the ID is gone at the end", async () => {
  const { list, storage, locks } = openPage(listText([a1]));
  const release = locks.hold(writeLockName);
  const adding = list.add(handleOfId(idB));
  const removing = list.remove(handleOfId(idB));
  release();
  assert.deepEqual(await Promise.all([adding, removing]), ["written", "written"]);
  assert.equal(storage.content()[listKey], listText([a1]));
  assert.equal(list.read().profiles.length, 1);
  assert.equal(list.wasRemovedHere(handleOfId(idB)), true);
});

test("a removal is remembered by this page only, and forgotten when the ID is added again", async () => {
  const { list, storage, locks, clock } = openPage(abc);
  const other = profileList({ storage: () => storage, locking: { locks, clock } });
  const handle = handleOfId(idA);
  assert.equal(list.wasRemovedHere(handle), false);
  await list.remove(handle);
  assert.equal(list.wasRemovedHere(handle), true);
  assert.equal(list.wasRemovedHere(handleOfId(idB)), false);
  assert.equal(other.wasRemovedHere(handle), false);

  assert.equal(await list.add(handle), "written");
  assert.equal(list.wasRemovedHere(handle), false);
});

test("the last pathway changes only its own entry, also when that has moved", async () => {
  const { list, storage } = openPage(abc);
  const second = list.read().profiles[1]?.handle as ProfileHandle;
  storage.values.set(listKey, listText([c3, b2, a1]));
  await list.savePathway(second, "explorer");
  const b2Explorer = entryText(idB, 2, "explorer");
  assert.equal(storage.content()[listKey], listText([c3, b2Explorer, a1]));
  await list.savePathway(handleOfId(idC), "explorer");
  assert.equal(
    storage.content()[listKey],
    listText([entryText(idC, 3, "explorer"), b2Explorer, a1]),
  );
});

test("the last pathway: nothing is written for a gone entry or the pathway that is stored", async () => {
  const { list, storage } = openPage(abc);
  await list.savePathway(handleOfId(idD), "builder");
  await list.savePathway(handleOfId(idA), "explorer");
  assert.deepEqual(storage.written, []);
  assert.equal(list.read().profiles.length, 3);
});

test("the last pathway over newer data writes neither the list nor a copy", async () => {
  const { list, storage } = openPage(newer);
  await list.savePathway(handleOfId(idB), "builder");
  assert.deepEqual(storage.content(), { [listKey]: newer });
  assert.deepEqual(storage.written, []);
});

test("the last pathway of an entry that is not saved is written with it later", async () => {
  const page = openPage(listText([a1]));
  await during(page, lockFault, () => page.list.add(handleOfId(idB)));
  await page.list.savePathway(handleOfId(idB), "builder");
  assert.equal(page.storage.content()[listKey], listText([a1]));
  assert.deepEqual(shown(page.list).at(-1), {
    id: idB,
    mark: 2,
    pathway: "builder",
    saved: false,
  });
  assert.equal(await page.list.add(handleOfId(idB)), "written");
  assert.equal(page.storage.content()[listKey], listText([a1, entryText(idB, 2, "builder")]));
});

test("a repaired mark is written once, and nothing when no repair is due", async () => {
  const broken = listText([a1, `{"id":"${idB}"}`, entryText(idC, 1)]);
  const { list, storage } = openPage(broken);
  const before = shown(list);
  assert.deepEqual(storage.content(), { [listKey]: broken });
  await list.saveRepair();
  assert.deepEqual(storage.content(), {
    [listKey]: listText([a1, entryText(idB, 2), entryText(idC, 3)]),
  });
  assert.deepEqual(shown(list), before);
  await list.saveRepair();
  assert.deepEqual(storage.written, [listKey]);

  for (const text of [undefined, listText([]), abc, damaged, newer, ""]) {
    const page = openPage(text);
    await page.list.saveRepair();
    assert.deepEqual(page.storage.written, [], text);
  }
});

test("the last pathway and a repaired mark: every failure is silent and changes nothing", async () => {
  const broken = listText([a1, `{"id":"${idB}"}`]);
  for (const fault of [...listFaults, lockFault]) {
    const page = openPage(broken);
    assert.equal(
      await during(page, fault, () => page.list.savePathway(handleOfId(idB), "builder")),
      undefined,
    );
    assert.equal(await during(page, fault, () => page.list.saveRepair()), undefined);
    assert.deepEqual(page.storage.content(), { [listKey]: broken }, fault.name);
  }
});

test("the last pathway over damaged data makes a copy first, and no list without it", async () => {
  const { list, storage } = openPage(damaged);
  storage.refusedKeys.add(copyKey(1));
  await list.savePathway(handleOfId(idB), "builder");
  assert.deepEqual(storage.content(), { [listKey]: damaged });
  storage.refusedKeys.clear();
  await list.savePathway(handleOfId(idB), "builder");
  assert.deepEqual(storage.content(), {
    [copyKey(1)]: damaged,
    [listKey]: listText([a1, entryText(idB, 2, "builder")]),
  });
});

// The first three hold A and B, the last one can be read in parts only.
const newerTexts = [
  newer,
  listText([a1, b2], 7),
  `{"version":2,"profiles":[${a1},${b2}],"more":{"id":"${idE}"}}`,
  listText([a1, lostEntry, b2], 2),
];

test("newer data: no kind of write changes a character before the child goes on, and each works after it", async () => {
  for (const text of newerTexts) {
    for (const { kind, run } of writes) {
      const { list, storage } = openPage(text);
      await run(list);
      await run(list);
      assert.deepEqual(storage.content(), { [listKey]: text }, kind);
      assert.deepEqual(storage.written, [], kind);

      assert.equal(await list.goOnWithNewerData(), "written");
      const own = listText([a1, b2]);
      assert.deepEqual(storage.content(), { [copyKey(1)]: text, [listKey]: own }, kind);
      assert.deepEqual(storage.written, [copyKey(1), listKey]);
      assert.equal(list.read().state, "fine");

      await run(list);
      const changed = storage.content()[listKey] !== own;
      assert.equal(changed, kind !== "a repaired mark", kind);
    }
  }
});

test("going on: a newer list that appears later is not touched before the child goes on again", async () => {
  const { list, storage } = openPage(newer);
  assert.equal(await list.goOnWithNewerData(), "written");
  const again = listText([a1, b2, c3], 2);
  storage.values.set(listKey, again);
  assert.equal(await list.add(handleOfId(idD)), "newer-data");
  assert.equal(await list.remove(handleOfId(idA)), "newer-data");
  assert.equal(storage.content()[listKey], again);

  assert.equal(await list.goOnWithNewerData(), "written");
  assert.deepEqual(storage.content(), {
    [copyKey(1)]: newer,
    [copyKey(2)]: again,
    [listKey]: abc,
  });
});

test("going on writes nothing when the stored data is not newer any more", async () => {
  for (const text of [undefined, "", abc, damaged]) {
    const { list, storage } = openPage(text);
    assert.equal(await list.goOnWithNewerData(), "written");
    assert.deepEqual(storage.written, [], text);
  }
});

const noCopy: Fault = {
  name: "no space for the copy",
  begin: ({ storage }) => {
    storage.refusedKeys.add(copyKey(1));
    return () => storage.refusedKeys.delete(copyKey(1));
  },
};

for (const fault of [...listFaults, lockFault, noCopy]) {
  test(`going on: ${fault.name}, the newer list stays and a second try works`, async () => {
    const page = openPage(newer);
    assert.equal(await during(page, fault, () => page.list.goOnWithNewerData()), "failed");
    assert.equal(page.storage.content()[listKey], newer);
    assert.equal(await page.list.add(handleOfId(idC)), "newer-data");
    assert.equal(await page.list.goOnWithNewerData(), "written");
    assert.deepEqual(page.storage.content(), {
      [copyKey(1)]: newer,
      [listKey]: listText([a1, b2]),
    });
  });
}

test("going on: an ID in memory stays there, and another try stores it", async () => {
  const { list, storage } = openPage(newer);
  assert.equal(await list.add(handleOfId(idC)), "newer-data");
  assert.equal(await list.goOnWithNewerData(), "written");
  assert.deepEqual(shown(list).at(-1), { id: idC, mark: 3, saved: false });
  assert.equal(await list.add(handleOfId(idC)), "written");
  assert.equal(storage.content()[listKey], listText([a1, b2, entryText(idC, 3)]));
});

for (const { kind, run } of writes) {
  test(`${kind}: a held write lock stops the list and the copies, also when it is free later`, async () => {
    for (const text of [damaged, abc, listText([a1, `{"id":"${idB}"}`])]) {
      const page = openPage(text, { [copyKey(4)]: idA });
      const before = page.storage.content();
      const release = page.locks.hold(writeLockName);
      const running = run(page.list);
      page.clock.pass(5_000);
      await running;
      release();
      // Whoever waited for the lock would have had it before this one.
      await page.list.savePathway(handleOfId(zeros), "builder");
      assert.deepEqual(page.storage.content(), before);
      assert.deepEqual(page.storage.written, []);
    }
  });

  test(`${kind}: begins with what is stored when the lock comes, and writes only under the lock`, async () => {
    const { list, storage, locks } = openPage(listText([a1, b2]));
    list.read();
    const release = locks.hold(writeLockName);
    const running = run(list);
    // Another page writes last: C is new, and B has lost its mark.
    storage.values.set(listKey, listText([c3, a1, `{"id":"${idB}"}`]));
    const unlocked: string[] = [];
    storage.watch = (member) => {
      if (!locks.held.has(writeLockName)) {
        unlocked.push(member);
      }
    };
    release();
    await running;
    assert.deepEqual(unlocked, []);
    assert.deepEqual(storage.written, [listKey]);
    const text = storage.content()[listKey] ?? "";
    assert.ok(text.startsWith(`{"version":1,"profiles":[${c3},`), text);
    assert.ok(text.includes(`{"id":"${idB}","mark":2`), text);
  });

  test(`${kind}: works without locks, and not at all when the lock manager refuses`, async () => {
    const text = listText([a1, `{"id":"${idB}"}`]);
    const refusing: LockManager = { request: () => Promise.reject(new Error("no access")) };
    for (const locks of [undefined, refusing]) {
      const storage = new FakeStorage({ [listKey]: text });
      await run(
        profileList({ storage: () => storage, locking: { locks, clock: new FakeClock() } }),
      );
      assert.deepEqual(storage.written, locks === undefined ? [listKey] : []);
    }
  });

  test(`${kind}: a storage that throws when it is reached for is a failure, not an error`, async () => {
    const list = profileList({
      storage: () => {
        throw new Error("no access");
      },
      locking: { locks: new FakeLocks(), clock: new FakeClock() },
    });
    assert.ok([undefined, "failed"].includes((await run(list)) as string | undefined));
  });
}

test("no ID is lost over many mixed steps, except by a removal that was reported as done", async (t) => {
  // Always the same numbers, so that a failure can be repeated.
  let seed = 1;
  const pick = (count: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % count;
  };
  const ids = Array.from({ length: 6 }, (_, at) => `${at + 1}`.repeat(32));
  const faults = [...listFaults, lockFault, throwing("key")];
  const count = { steps: 0, failed: 0, removed: 0, copies: 0 };

  for (let round = 0; round < 400; round += 1) {
    const page = openPage();
    const { storage, locks, clock } = page;
    const other = profileList({ storage: () => storage, locking: { locks, clock } });
    // Each ID that must still be there, with the page that took it in.
    const kept = new Map<string, ProfileList>();

    for (let step = 0; step < 14; step += 1) {
      const id = ids[pick(ids.length)] as string;
      const list = pick(2) === 0 ? page.list : other;
      const fault = pick(3) === 0 ? faults[pick(faults.length)] : undefined;
      const perform = <T>(action: () => Promise<T>) =>
        fault === undefined ? action() : during(page, fault, action);
      const kind = pick(8);
      if (kind < 3) {
        const result = await perform(() => list.add(handleOfId(id)));
        count.failed += Number(result === "failed");
        if (!kept.has(id) || result !== "failed") {
          kept.set(id, list);
        }
      } else if (kind < 5) {
        // A page removes only what it shows.
        if (shown(list).some((one) => one.id === id)) {
          const result = await perform(() => list.remove(handleOfId(id)));
          if (result === "written" && kept.get(id) !== undefined) {
            const inStorage = Object.values(storage.content()).some((text) => text.includes(id));
            const inPage = shown(list).some((one) => one.id === id);
            assert.deepEqual([inStorage, inPage], [false, false], `round ${round}`);
            kept.delete(id);
            count.removed += 1;
          }
        }
      } else if (kind === 5) {
        await perform(() => list.savePathway(handleOfId(id), "builder"));
      } else if (kind === 6) {
        await perform(() => list.saveRepair());
      } else {
        // Something else damages the text, or a newer version writes it.
        const text = storage.values.get(listKey);
        if (text !== undefined) {
          const changes = [`${text}}`, text.replace('"id"', '"it"'), text.replace(":1,", ":2,")];
          storage.values.set(listKey, changes[pick(3)] as string);
        }
      }
      count.steps += 1;
      for (const [one, taker] of kept) {
        const inStorage = Object.values(storage.content()).some((text) => text.includes(one));
        const inMemory = shown(taker).some((entry) => entry.id === one);
        assert.ok(inStorage || inMemory, `round ${round}, step ${step}`);
      }
      for (const one of [page.list, other]) {
        const marks = one.read().profiles.map(({ mark }) => mark);
        assert.equal(new Set(marks).size, marks.length);
      }
    }
    count.copies += storage.values.size - 1;
  }
  t.diagnostic(JSON.stringify(count));
  assert.ok(count.failed > 100 && count.removed > 100 && count.copies > 100);
});
