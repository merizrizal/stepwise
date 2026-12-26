import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { codeCharacters, codeInput, codeKeys, codeLength, codePlaces } from "./code-input.ts";
import { type ScreenNavigation, screenNavigation } from "./navigation.ts";

const serverSource = readFileSync(
  new URL("../../../internal/store/recovery.go", import.meta.url),
  "utf8",
);

// The alphabet from which the server makes its codes, read from its source.
function serverAlphabet(source: string): string {
  const found = source.match(/^\s*(?:const\s+)?recoveryAlphabet\s*=\s*"([^"]*)"/m)?.[1];
  if (found === undefined || found === "") {
    throw new Error("no alphabet of recovery codes in the source of the server");
  }
  return found;
}

// An app that is on code entry, with a count of what is told.
function open() {
  const screens = screenNavigation();
  const input = codeInput(screens);
  screens.open("code-entry");
  let told = 0;
  input.onChange(() => {
    told += 1;
  });
  return {
    screens,
    input,
    told: () => told,
    press(characters: string) {
      for (const character of characters) {
        input.press(character);
      }
    },
  };
}

test("code entry: the 32 keys are the server's 32 characters, in its order", () => {
  const alphabet = serverAlphabet(serverSource);
  assert.equal(alphabet.length, 32);
  assert.equal(codeCharacters, alphabet);
  assert.equal(codeKeys.map(({ character }) => character).join(""), alphabet);
  assert.equal(new Set(codeKeys.map(({ name }) => name)).size, 32);
});

test("code entry: a changed or a missing alphabet in the server is found", () => {
  const changed = serverSource.replace("0123456789ABC", "0123456789ABO");
  assert.notEqual(changed, serverSource);
  assert.notEqual(serverAlphabet(changed), codeCharacters);
  const renamed = serverSource.replaceAll("recoveryAlphabet", "otherAlphabet");
  assert.throws(() => serverAlphabet(renamed), /no alphabet/);
});

test("code entry: the 0 key has a small O and the 1 key a small I and L, in their names too, and no other key has one", () => {
  assert.deepEqual(
    codeKeys.filter(({ lookAlikes }) => lookAlikes !== ""),
    [
      { character: "0", lookAlikes: "O", name: "0, O" },
      { character: "1", lookAlikes: "IL", name: "1, I, L" },
    ],
  );
  for (const { character, lookAlikes, name } of codeKeys) {
    if (lookAlikes === "") {
      assert.equal(name, character);
    }
  }
});

test("code entry: there are six places, filled from the left", () => {
  assert.equal(codeLength, 6);
  assert.deepEqual(
    codePlaces("A1").map(({ place, character }) => [place, character]),
    [
      [0, "A"],
      [1, "1"],
      [2, ""],
      [3, ""],
      [4, ""],
      [5, ""],
    ],
  );
  assert.equal(codePlaces("").length, 6);
  assert.equal(
    codePlaces("ABCDEF")
      .map(({ character }) => character)
      .join(""),
    "ABCDEF",
  );
});

test("code entry: a key adds its character, and the seventh does nothing", () => {
  const { input, told, press } = open();
  assert.equal(input.characters(), "");
  press("A0Z19");
  assert.equal(input.characters(), "A0Z19");
  press("7");
  assert.equal(input.characters(), "A0Z197");
  assert.equal(told(), 6);
  press("8");
  press("9");
  assert.equal(input.characters(), "A0Z197");
  assert.equal(told(), 6);
});

test("code entry: only what a key enters is taken: no look-alike, no small letter and no two at once", () => {
  const { input } = open();
  for (const other of ["O", "I", "L", "U", "a", "o", " ", "-", "AB", "", "0, O", "constructor"]) {
    input.press(other);
    assert.equal(input.characters(), "", JSON.stringify(other));
  }
});

test("code entry: erase takes the last character away, and nothing when there is none", () => {
  const { input, told, press } = open();
  input.erase();
  assert.equal(told(), 0);
  press("ABCDEF");
  input.erase();
  assert.equal(input.characters(), "ABCDE");
  press("Z");
  assert.equal(input.characters(), "ABCDEZ");
  for (let at = 0; at < 8; at += 1) {
    input.erase();
  }
  assert.equal(input.characters(), "");
  press("7");
  assert.equal(input.characters(), "7");
});

type Leaving = [name: string, leave: (screens: ScreenNavigation) => void];

test("code entry: every way out drops the characters before anybody is told of the next screen", () => {
  const ways: Leaving[] = [
    ["another screen", (screens) => screens.open("start")],
    ["the way back", (screens) => screens.goBack("start")],
    ["the same screen again", (screens) => screens.open("code-entry")],
    ["an explanation", (screens) => screens.open("full-browser")],
  ];
  for (const [name, leave] of ways) {
    const { screens, input, told, press } = open();
    press("ABC");
    const visit = screens.shown();
    const found: string[] = [];
    screens.onChange(() => found.push(input.characters()));
    leave(screens);
    assert.notEqual(screens.shown(), visit, name);
    assert.deepEqual(found, [""], name);
    // Three keys, and once that they are gone.
    assert.equal(told(), 4, name);
    screens.open("code-entry");
    assert.equal(input.characters(), "", name);
    press("Z");
    assert.equal(input.characters(), "Z", name);
  }
});

test("code entry: a key on another screen enters nothing", () => {
  const { screens, input, told } = open();
  screens.open("start");
  input.press("A");
  input.erase();
  assert.equal(input.characters(), "");
  assert.equal(told(), 0);
});

test("code entry: leaving the page drops the characters on the same visit, and another one can be entered", () => {
  const { screens, input, press } = open();
  press("ABCDEF");
  const visit = screens.shown();
  input.leavePage();
  assert.equal(screens.shown(), visit);
  assert.equal(input.characters(), "");
  press("Z");
  assert.equal(input.characters(), "Z");
  screens.open("start");
  screens.open("code-entry");
  assert.equal(input.characters(), "");
});
