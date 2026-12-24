import assert from "node:assert/strict";
import { test } from "node:test";
import { type BackupStorage, blankInCopies, isCopyDue, makeDueCopy } from "./backup.ts";
import { profilesKey } from "./format.ts";

const idA = "a".repeat(32);
const idB = "b".repeat(32);
const idC = "0123456789abcdef".repeat(2);
const zeros = "00000000000000000000000000000000";

function copyKey(number: number | string): string {
  return `stepwise.profiles.backup.${number}`;
}

function listText(entries: readonly unknown[], version = 1): string {
  return JSON.stringify({ version, profiles: entries });
}

const fineText = listText([{ id: idA, mark: 1 }]);
const damagedText = `${listText([{ id: idA, mark: 1 }]).slice(0, -2)},{"id":"${idB}","mar`;
const otherDamagedText = listText([{ id: idC, mark: 2 }, { id: idA.toUpperCase() }]);
const newerText = listText([{ id: idA, mark: 1 }], 2);

// A storage in memory that can fail in every way that a browser's storage can.
class FakeStorage implements BackupStorage {
  readonly values: Map<string, string>;
  readonly written: string[] = [];
  readonly throwing = new Set<keyof BackupStorage>();
  readonly refusedKeys = new Set<string>();
  ignoresWrites = false;
  // The number of characters that fit, keys included.
  space = Number.POSITIVE_INFINITY;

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
    if (this.refusedKeys.has(key) || size(next) > this.space) {
      throw new Error("no space");
    }
    if (this.ignoresWrites) {
      return;
    }
    this.values.delete(key);
    this.values.set(key, value);
    this.written.push(key);
  }

  content(): Record<string, string> {
    return Object.fromEntries(this.values);
  }

  #access(member: keyof BackupStorage): void {
    if (this.throwing.has(member)) {
      throw new Error("no access");
    }
  }
}

function size(values: ReadonlyMap<string, string>): number {
  return [...values].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
}

const members: readonly (keyof BackupStorage)[] = ["length", "key", "getItem", "setItem"];

test("a copy is due for unreadable and newer data and for an entry unused because of its ID", () => {
  for (const text of [
    "",
    "no JSON",
    "null",
    damagedText,
    otherDamagedText,
    newerText,
    listText([{ id: idA, mark: 1 }, { id: idB.slice(1) }]),
    JSON.stringify({ profiles: [{ id: idA, mark: 1 }] }),
  ]) {
    assert.equal(isCopyDue(text), true, text);
  }
});

test("no copy is due without a value, for a fine list or for a repaired mark alone", () => {
  for (const text of [
    null,
    listText([]),
    fineText,
    listText([{ id: idA }, { id: idB, mark: 1 }, { id: idC, mark: 1 }]),
    listText([
      { id: idA, mark: 1 },
      { id: idA, mark: 2 },
    ]),
    listText([{ id: idA, mark: 1, pathway: "runner" }]),
  ]) {
    assert.equal(isCopyDue(text), false, String(text));
  }
});

test("copying: a value that needs no copy leaves the storage alone and is no failure", () => {
  const storage = new FakeStorage({ [profilesKey]: fineText });
  assert.equal(makeDueCopy(storage, fineText), true);
  assert.equal(makeDueCopy(storage, null), true);
  assert.deepEqual(storage.written, []);

  for (const member of members) {
    storage.throwing.add(member);
  }
  assert.equal(makeDueCopy(storage, fineText), true);
  assert.equal(makeDueCopy(storage, null), true);
});

test("copying: a second damaged value gets its own copy and the first copy is unchanged", () => {
  const storage = new FakeStorage({ [profilesKey]: damagedText });
  assert.equal(makeDueCopy(storage, damagedText), true);
  assert.deepEqual(storage.content(), { [profilesKey]: damagedText, [copyKey(1)]: damagedText });

  storage.values.set(profilesKey, otherDamagedText);
  assert.equal(makeDueCopy(storage, otherDamagedText), true);
  assert.equal(storage.values.get(copyKey(1)), damagedText);
  assert.deepEqual(storage.content(), {
    [profilesKey]: otherDamagedText,
    [copyKey(1)]: damagedText,
    [copyKey(2)]: otherDamagedText,
  });
  assert.deepEqual(storage.written, [copyKey(1), copyKey(2)]);
});

test("copying: the raw text is kept unchanged, whatever it holds", () => {
  for (const text of ["", " \n", newerText, `{"a":"\\u0061 é 🦊 \u0000"`]) {
    const storage = new FakeStorage();
    assert.equal(makeDueCopy(storage, text), true);
    assert.deepEqual(storage.content(), { [copyKey(1)]: text });
  }
});

test("copying: the same value again is not copied again, also in a full storage", () => {
  const storage = new FakeStorage({ [copyKey(1)]: otherDamagedText, [copyKey(7)]: damagedText });
  storage.space = size(storage.values);
  assert.equal(makeDueCopy(storage, damagedText), true);
  assert.equal(makeDueCopy(storage, otherDamagedText), true);
  assert.deepEqual(storage.written, []);
});

test("copying: a gap in the numbers is filled", () => {
  const storage = new FakeStorage({ [copyKey(3)]: "three", [copyKey(1)]: "one" });
  assert.equal(makeDueCopy(storage, damagedText), true);
  assert.equal(makeDueCopy(storage, otherDamagedText), true);
  assert.deepEqual(storage.content(), {
    [copyKey(3)]: "three",
    [copyKey(1)]: "one",
    [copyKey(2)]: damagedText,
    [copyKey(4)]: otherDamagedText,
  });
});

test("copying: no existing copy is overwritten, also an empty one and beyond nine", () => {
  const before: Record<string, string> = { [copyKey(1)]: "" };
  for (let number = 2; number <= 11; number += 1) {
    before[copyKey(number)] = `copy ${number}`;
  }
  const storage = new FakeStorage(before);
  assert.equal(makeDueCopy(storage, damagedText), true);
  assert.deepEqual(storage.content(), { ...before, [copyKey(12)]: damagedText });
});

test("copying: a key of another form is neither a copy nor changed", () => {
  const before: Record<string, string> = { "stepwise.profiles.backup": damagedText };
  for (const end of ["0", "01", "x", "1x", "-1", "1.5", "", "1\n"]) {
    before[copyKey(end)] = damagedText;
  }
  before[`my.${copyKey(1)}`] = damagedText;
  before["stepwise-profiles-backup-1"] = damagedText;
  const storage = new FakeStorage(before);

  assert.equal(makeDueCopy(storage, damagedText), true);
  assert.deepEqual(storage.content(), { ...before, [copyKey(1)]: damagedText });
  assert.equal(blankInCopies(storage, idA), true);
  assert.deepEqual(storage.content(), {
    ...before,
    [copyKey(1)]: damagedText.replace(idA, zeros),
  });
});

test("copying: a full storage is reported and changes nothing, and a later try works", () => {
  const before = { [profilesKey]: damagedText, [copyKey(1)]: "one" };
  const storage = new FakeStorage(before);
  storage.space = size(storage.values) + damagedText.length;
  assert.equal(makeDueCopy(storage, damagedText), false);
  assert.deepEqual(storage.content(), before);

  storage.space = Number.POSITIVE_INFINITY;
  assert.equal(makeDueCopy(storage, damagedText), true);
  assert.deepEqual(storage.content(), { ...before, [copyKey(2)]: damagedText });
});

test("copying: a storage that throws at any access is reported", () => {
  for (const member of members) {
    const before = { [profilesKey]: damagedText, [copyKey(1)]: "one" };
    const storage = new FakeStorage(before);
    storage.throwing.add(member);
    assert.equal(makeDueCopy(storage, damagedText), false, member);
    assert.deepEqual(storage.content(), before, member);
  }
});

test("copying: a write that silently stores nothing is reported", () => {
  const storage = new FakeStorage();
  storage.ignoresWrites = true;
  assert.equal(makeDueCopy(storage, damagedText), false);
});

test("blanking: of two IDs in one copy only the given one is blanked", () => {
  const storage = new FakeStorage({ [copyKey(1)]: damagedText });
  assert.equal(blankInCopies(storage, idA), true);
  assert.deepEqual(storage.content(), {
    [copyKey(1)]: `{"version":1,"profiles":[{"id":"${zeros}","mark":1},{"id":"${idB}","mar`,
  });
});

test("blanking: every occurrence in every copy goes, also behind a gap in the numbers", () => {
  const text = `${idB}${idA} ${idA}\n${idA.toUpperCase()}é${idA.slice(1)}`;
  const storage = new FakeStorage({
    [copyKey(2)]: text,
    [profilesKey]: text,
    [copyKey(12)]: text,
    [copyKey(5)]: text,
  });
  assert.equal(blankInCopies(storage, idA), true);
  const blanked = `${idB}${zeros} ${zeros}\n${idA.toUpperCase()}é${idA.slice(1)}`;
  assert.deepEqual(storage.content(), {
    [copyKey(2)]: blanked,
    [profilesKey]: text,
    [copyKey(12)]: blanked,
    [copyKey(5)]: blanked,
  });
});

test("blanking: a copy without the ID is not written", () => {
  const storage = new FakeStorage({ [copyKey(1)]: idB, [copyKey(2)]: idA, [copyKey(3)]: "" });
  assert.equal(blankInCopies(storage, idA), true);
  assert.deepEqual(storage.written, [copyKey(2)]);

  assert.equal(blankInCopies(storage, idA), true);
  assert.equal(blankInCopies(new FakeStorage({ [profilesKey]: idA }), idA), true);
  assert.deepEqual(storage.written, [copyKey(2)]);
});

test("blanking: an ID of zeros is no endless failure", () => {
  const storage = new FakeStorage({ [copyKey(1)]: zeros });
  assert.equal(blankInCopies(storage, zeros), true);
  assert.deepEqual(storage.content(), { [copyKey(1)]: zeros });
});

test("blanking: a copy that cannot be written is reported, and a second call finishes it", () => {
  for (const refused of [1, 2, 3]) {
    const storage = new FakeStorage({ [copyKey(1)]: idA, [copyKey(2)]: idA, [copyKey(3)]: idA });
    storage.refusedKeys.add(copyKey(refused));
    assert.equal(blankInCopies(storage, idA), false);
    assert.equal(storage.values.get(copyKey(refused)), idA);

    storage.refusedKeys.clear();
    assert.equal(blankInCopies(storage, idA), true);
    assert.deepEqual([...storage.values.values()], [zeros, zeros, zeros]);
  }
});

test("blanking: a storage that throws or silently stores nothing is reported", () => {
  for (const member of members) {
    const storage = new FakeStorage({ [copyKey(1)]: idA });
    storage.throwing.add(member);
    assert.equal(blankInCopies(storage, idA), false, member);
    assert.deepEqual(storage.content(), { [copyKey(1)]: idA }, member);
  }
  const storage = new FakeStorage({ [copyKey(1)]: idA });
  storage.ignoresWrites = true;
  assert.equal(blankInCopies(storage, idA), false);
});

test("a copy made just before the blanking loses the ID too, also when both are repeated", () => {
  const storage = new FakeStorage({ [profilesKey]: damagedText });
  // The list could not be written after the first round, so it still holds the ID.
  for (const round of [1, 2]) {
    assert.equal(makeDueCopy(storage, damagedText), true);
    assert.equal(blankInCopies(storage, idA), true);
    for (const [key, text] of storage.values) {
      assert.equal(text.includes(idA), key === profilesKey, `${key}, round ${round}`);
      assert.ok(text.includes(idB), `${key}, round ${round}`);
    }
  }
});
