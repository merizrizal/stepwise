import assert from "node:assert/strict";
import { test } from "node:test";
import {
  lowestFreeMark,
  profilesKey,
  type ReadState,
  readProfiles,
  type StoredProfile,
  writeProfiles,
} from "./format.ts";

const idA = "a".repeat(32);
const idB = "b".repeat(32);
const idC = "0123456789abcdef".repeat(2);
const idD = "d".repeat(32);
const idE = "e".repeat(32);

// The text of a stored list with any content, also one that the app never writes.
function listText(profiles: unknown, version: unknown = 1): string {
  return JSON.stringify({ version, profiles });
}

interface Row {
  name: string;
  texts: (string | null)[];
  state: ReadState;
  profiles: StoredProfile[];
}

const goodEntries: StoredProfile[] = [
  { id: idA, mark: 1, pathway: "explorer" },
  { id: idB, mark: 2 },
];

const rows: Row[] = [
  { name: "no value is nothing stored", texts: [null], state: "nothing", profiles: [] },
  { name: "an empty text is damaged", texts: ["", " ", "\n"], state: "damaged", profiles: [] },
  {
    name: "a text that is no JSON is damaged",
    texts: ["profiles", "{", listText(goodEntries).slice(0, -1), `${listText(goodEntries)}}`],
    state: "damaged",
    profiles: [],
  },
  {
    name: "a value of a wrong type is damaged",
    texts: ["null", "true", "1", '"text"', "[]", "{}", JSON.stringify(goodEntries)],
    state: "damaged",
    profiles: [],
  },
  {
    name: "a list of a wrong type is damaged",
    texts: [
      '{"version":1}',
      ...[null, 1, idA, {}, { 0: goodEntries[0] }].map((one) => listText(one)),
    ],
    state: "damaged",
    profiles: [],
  },
  {
    name: "a missing or impossible version is damaged, with its usable entries",
    texts: [
      JSON.stringify({ profiles: goodEntries }),
      ...[null, 0, -1, 1.5, 2.5, "1", "2", true, [2]].map((one) => listText(goodEntries, one)),
      listText(goodEntries).replace('"version":1', '"version":1e999'),
    ],
    state: "damaged",
    profiles: goodEntries,
  },
  {
    name: "version 2 is newer, with its usable entries",
    texts: [
      listText(goodEntries, 2),
      listText([...goodEntries, { id: "made-up" }], 2),
      JSON.stringify({ version: 2, profiles: goodEntries, more: true }),
    ],
    state: "newer",
    profiles: goodEntries,
  },
  {
    name: "a newer version in another form is newer, not damaged",
    texts: ['{"version":2}', listText({ [idA]: {} }, 3)],
    state: "newer",
    profiles: [],
  },
  { name: "an empty list is fine", texts: [listText([])], state: "fine", profiles: [] },
  {
    name: "a list as the app writes it is fine",
    texts: [listText(goodEntries)],
    state: "fine",
    profiles: goodEntries,
  },
  {
    name: "one bad entry among good ones is damaged, and the good ones are used",
    texts: [null, 1, "text", idC, [], [idC], {}, { mark: 3 }, { id: null }, { id: [idC] }].map(
      (bad) => listText([goodEntries[0], bad, goodEntries[1]]),
    ),
    state: "damaged",
    profiles: goodEntries,
  },
  {
    name: "an upper-case ID is not used and not repaired",
    texts: [listText([{ id: "A".repeat(32), mark: 3 }, ...goodEntries])],
    state: "damaged",
    profiles: goodEntries,
  },
  {
    name: "an ID of another form is not used",
    texts: [
      "",
      "a".repeat(31),
      "a".repeat(33),
      "g".repeat(32),
      `${idC}\n`,
      ` ${idC}`,
      `${idC} `,
    ].map((id) => listText([...goodEntries, { id, mark: 3 }])),
    state: "damaged",
    profiles: goodEntries,
  },
  {
    name: "a repeated ID counts once, as its first entry",
    texts: [listText([...goodEntries, { id: idA, mark: 3, pathway: "builder" }])],
    state: "fine",
    profiles: goodEntries,
  },
  {
    name: "five entries are all kept",
    texts: [listText([idE, idD, idC, idB, idA].map((id, at) => ({ id, mark: at + 1 })))],
    state: "fine",
    profiles: [idE, idD, idC, idB, idA].map((id, at) => ({ id, mark: at + 1 })),
  },
  {
    name: "marks after a removal stay as they are",
    texts: [
      listText([
        { id: idB, mark: 2 },
        { id: idC, mark: 5 },
      ]),
    ],
    state: "fine",
    profiles: [
      { id: idB, mark: 2 },
      { id: idC, mark: 5 },
    ],
  },
  {
    name: "a missing mark gets the lowest free number",
    texts: [listText([{ id: idA, mark: 1 }, { id: idB }, { id: idC, mark: 3 }, { id: idD }])],
    state: "fine",
    profiles: [
      { id: idA, mark: 1 },
      { id: idB, mark: 2 },
      { id: idC, mark: 3 },
      { id: idD, mark: 4 },
    ],
  },
  {
    name: "an impossible mark counts as missing",
    texts: [null, 0, -1, 1.5, "3", true, [3], 2 ** 53].map((mark) =>
      listText([
        { id: idA, mark },
        { id: idB, mark: 2 },
      ]),
    ),
    state: "fine",
    profiles: [
      { id: idA, mark: 1 },
      { id: idB, mark: 2 },
    ],
  },
  {
    name: "the first holder of a repeated mark keeps it",
    texts: [
      listText([
        { id: idA, mark: 2 },
        { id: idB, mark: 2 },
        { id: idC, mark: 2 },
      ]),
    ],
    state: "fine",
    profiles: [
      { id: idA, mark: 2 },
      { id: idB, mark: 1 },
      { id: idC, mark: 3 },
    ],
  },
  {
    name: "a new number is never one that a later entry holds",
    texts: [
      listText([{ id: idA }, { id: idB, mark: 1 }, { id: idC, mark: 1 }, { id: idD, mark: 2 }]),
    ],
    state: "fine",
    profiles: [
      { id: idA, mark: 3 },
      { id: idB, mark: 1 },
      { id: idC, mark: 4 },
      { id: idD, mark: 2 },
    ],
  },
  {
    name: "an entry that is not used holds no mark",
    texts: [listText([{ id: "made-up", mark: 1 }, { id: idA }])],
    state: "damaged",
    profiles: [{ id: idA, mark: 1 }],
  },
  {
    name: "an unknown pathway is dropped",
    texts: ["runner", "Explorer", "", "length", null, 1, ["explorer"]].map((pathway) =>
      listText([{ id: idA, mark: 1, pathway }]),
    ),
    state: "fine",
    profiles: [{ id: idA, mark: 1 }],
  },
  {
    name: "unknown members are not taken over",
    texts: [
      listText([{ id: idA, mark: 1, nickname: "sunny", code: "ABC123" }]),
      `{"version":1,"more":1,"profiles":[{"id":"${idA}","mark":1,"__proto__":{"pathway":"builder"}}]}`,
    ],
    state: "fine",
    profiles: [{ id: idA, mark: 1 }],
  },
];

for (const { name, texts, state, profiles } of rows) {
  test(`reading: ${name}`, () => {
    assert.ok(texts.length > 0);
    for (const text of texts) {
      assert.deepEqual(readProfiles(text), { state, profiles }, String(text));
    }
  });
}

test("reading: a very deep text does not throw", () => {
  const depth = 200_000;
  const deep = "[".repeat(depth) + "]".repeat(depth);
  assert.deepEqual(readProfiles("[".repeat(depth)), { state: "damaged", profiles: [] });
  assert.deepEqual(readProfiles(deep), { state: "damaged", profiles: [] });
  assert.deepEqual(readProfiles(`{"version":1,"profiles":${deep}}`), {
    state: "damaged",
    profiles: [],
  });
});

test("the profile list has its own storage key", () => {
  assert.equal(profilesKey, "stepwise.profiles");
});

test("writing gives exactly the text of version 1", () => {
  assert.equal(writeProfiles([]), '{"version":1,"profiles":[]}');
  assert.equal(
    writeProfiles([{ id: idA, mark: 1, pathway: "explorer" }]),
    '{"version":1,"profiles":[{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","mark":1,"pathway":"explorer"}]}',
  );
  assert.equal(
    writeProfiles([
      { pathway: "builder", mark: 3, id: idB },
      { mark: 1, id: idA },
    ]),
    '{"version":1,"profiles":[{"id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","mark":3,"pathway":"builder"},' +
      '{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","mark":1}]}',
  );
});

test("writing leaves out every other member", () => {
  const more = { id: idA, mark: 1, nickname: "sunny", avatar: "fox", recovery_code: "ABC123" };
  assert.equal(writeProfiles([more]), writeProfiles([{ id: idA, mark: 1 }]));
});

test("a written list is read back unchanged, also with five entries", () => {
  const profiles: StoredProfile[] = [
    { id: idE, mark: 4 },
    { id: idA, mark: 1, pathway: "builder" },
    { id: idC, mark: 7 },
    { id: idB, mark: 2, pathway: "explorer" },
    { id: idD, mark: 3 },
  ];
  const text = writeProfiles(profiles);
  assert.deepEqual(readProfiles(text), { state: "fine", profiles });
  assert.equal(writeProfiles(readProfiles(text).profiles), text);
});

test("a new profile gets the lowest mark that no other has", () => {
  assert.equal(lowestFreeMark([]), 1);
  assert.equal(lowestFreeMark([1, 2, 3]), 4);
  assert.equal(lowestFreeMark([3, 1]), 2);
  assert.equal(lowestFreeMark([2, 5]), 1);
});
