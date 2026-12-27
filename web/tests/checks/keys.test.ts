// Ties the key lists and the translation file to the server's key lists, which
// are read as text from the Go file, and prints what waits for the owner's approval.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { avatarKeys, languages, nicknameKeys, pathways } from "../../src/keys.ts";
import { blockTypes } from "../../src/play/program.ts";
import { avatarName, nicknameWord, pathwayName } from "../../src/text.ts";
import { translations } from "../../src/translations.ts";
import { listedPictures, listedWords, type Subject } from "./placeholders.ts";

type ListName = "nicknameKeys" | "avatarKeys";
type TextGroups = Record<string, Record<string, Record<string, string>>>;

const serverKeys = readFileSync(
  new URL("../../../internal/store/keys.go", import.meta.url),
  "utf8",
);

// Reads one list of the Go file. It fails when it finds no list, an empty one or
// an entry it cannot read, so that a changed Go file cannot make a test empty.
function readServerKeys(source: string, name: ListName): string[] {
  const body = new RegExp(`^var ${name} = \\[\\]string\\{([^}]*)\\}`, "m").exec(source)?.[1];
  assert.ok(body !== undefined, `no list ${name}`);
  const entries = body
    .replace(/\/\/.*$/gm, "")
    .split(",")
    .map((one) => one.trim());
  if (entries.at(-1) === "") {
    entries.pop();
  }
  assert.ok(entries.length > 0, `the list ${name} is empty`);
  return entries.map((entry) => {
    const key = /^"([a-z]+)"$/.exec(entry)?.[1];
    assert.ok(key !== undefined, `the list ${name} has an unreadable entry`);
    return key;
  });
}

function compareKeys(server: readonly string[], app: readonly string[]): string[] {
  const repeated = (keys: readonly string[]) => keys.filter((key, at) => keys.indexOf(key) !== at);
  return [
    ...server.filter((key) => !app.includes(key)).map((key) => `missing in the app: ${key}`),
    ...app.filter((key) => !server.includes(key)).map((key) => `unknown to the server: ${key}`),
    ...repeated(server).map((key) => `repeated in the server's list: ${key}`),
    ...repeated(app).map((key) => `repeated in the app's list: ${key}`),
  ];
}

function checkTexts(groups: TextGroups): string[] {
  const findings: string[] = [];
  for (const [group, texts] of Object.entries(groups)) {
    for (const [key, text] of Object.entries(texts)) {
      for (const language of languages) {
        if ((text[language] ?? "").trim() === "") {
          findings.push(`no text: ${group}.${key}.${language}`);
        }
      }
    }
  }
  return findings;
}

// The words of the code preview that differ between the languages. They are code, so there
// must be none (GR-V3).
function differingWords(words: Record<string, Record<string, string>>): string[] {
  return Object.entries(words)
    .filter(([, text]) => new Set(languages.map((language) => text[language])).size !== 1)
    .map(([word]) => word);
}

// Compares the subjects that exist with those that the list names.
function compareSubjects(existing: string[], listed: readonly Subject[]): string[] {
  const named = listed.map((one) => one.subject);
  return [
    ...existing.filter((one) => !named.includes(one)).map((one) => `not listed: ${one}`),
    ...named.filter((one) => !existing.includes(one)).map((one) => `does not exist: ${one}`),
  ];
}

test("the nickname keys equal the server's 32 keys", (t) => {
  const server = readServerKeys(serverKeys, "nicknameKeys");
  assert.deepEqual(compareKeys(server, nicknameKeys), []);
  assert.deepEqual(compareKeys(server, Object.keys(translations.nicknames)), []);
  assert.equal(server.length, 32);
  assert.equal(nicknameKeys.length, 32);
  t.diagnostic(`nickname keys: ${server.length} on the server, ${nicknameKeys.length} in the app`);
});

test("the avatar keys equal the server's 16 keys", (t) => {
  const server = readServerKeys(serverKeys, "avatarKeys");
  assert.deepEqual(compareKeys(server, avatarKeys), []);
  assert.deepEqual(compareKeys(server, Object.keys(translations.avatars)), []);
  assert.equal(server.length, 16);
  assert.equal(avatarKeys.length, 16);
  t.diagnostic(`avatar keys: ${server.length} on the server, ${avatarKeys.length} in the app`);
});

// Changes a copy of the Go file and returns the text; the change must take place.
function changedServerKeys(from: string | RegExp, to: string): string {
  const changed = serverKeys.replace(from, () => to);
  assert.notEqual(changed, serverKeys);
  return changed;
}

test("an added, a removed, a renamed and a repeated key are found", () => {
  const findingsAfter = (from: string, to: string) =>
    compareKeys(readServerKeys(changedServerKeys(from, to), "avatarKeys"), avatarKeys);

  assert.deepEqual(findingsAfter('"parrot",', '"parrot", "zebra",'), ["missing in the app: zebra"]);
  assert.deepEqual(findingsAfter('"parrot",', ""), ["unknown to the server: parrot"]);
  assert.deepEqual(findingsAfter('"parrot",', '"macaw",'), [
    "missing in the app: macaw",
    "unknown to the server: parrot",
  ]);
  assert.deepEqual(findingsAfter('"parrot",', '"parrot", "fox",'), [
    "repeated in the server's list: fox",
  ]);
  assert.deepEqual(compareKeys(avatarKeys, [...avatarKeys, "owl"]), [
    "repeated in the app's list: owl",
  ]);
});

test("a key that is only in a comment is not read as a key", () => {
  const source = changedServerKeys('"parrot",', '// "parrot",');
  assert.deepEqual(compareKeys(readServerKeys(source, "avatarKeys"), avatarKeys), [
    "unknown to the server: parrot",
  ]);
});

test("a missing, an empty or an unreadable list in the Go file is an error", () => {
  const list = /^var avatarKeys = \[\]string\{[^}]*\}/m;
  const reading = (to: string) => () => readServerKeys(changedServerKeys(list, to), "avatarKeys");

  assert.throws(reading(""), /no list avatarKeys/);
  assert.throws(reading('var animalKeys = []string{\n\t"fox",\n}'), /no list avatarKeys/);
  assert.throws(reading("var avatarKeys = []string{}"), /the list avatarKeys is empty/);
  assert.throws(reading("var avatarKeys = []string{\n}"), /the list avatarKeys is empty/);
  assert.throws(reading('var avatarKeys = []string{\n\t// "fox",\n}'), /is empty/);
  assert.throws(reading("var avatarKeys = []string{\n\tfoxKey,\n}"), /unreadable entry/);
});

test("every text is there in both languages", (t) => {
  assert.deepEqual(checkTexts(translations), []);
  const count = Object.values(translations).flatMap((texts) => Object.keys(texts)).length;
  assert.ok(count >= 32 + 16 + 2 + 2, `only ${count} texts`);
  t.diagnostic(`texts: ${count}, each in ${languages.join(" and ")}`);
});

test("an empty, a blank and a missing text are found", () => {
  const changed: TextGroups = structuredClone(translations);
  changed.nicknames = {
    ...changed.nicknames,
    brave: { id: "", en: "Brave" },
    calm: { id: "Tenang", en: " " },
    kind: { id: "Baik Hati" },
  };
  assert.deepEqual(checkTexts(changed), [
    "no text: nicknames.brave.id",
    "no text: nicknames.calm.en",
    "no text: nicknames.kind.en",
  ]);
});

test("the four words of the code preview are the same in both languages", () => {
  assert.equal(Object.keys(translations.previewWords).length, 4);
  assert.deepEqual(differingWords(translations.previewWords), []);
});

test("a word of the code preview that differs between the languages is found", () => {
  for (const word of blockTypes) {
    for (const language of languages) {
      const changed = structuredClone(translations.previewWords);
      changed[word] = { ...changed[word], [language]: "maju" };
      assert.deepEqual(differingWords(changed), [word]);
    }
  }
});

test("a known key gives its own word in each language", () => {
  for (const language of languages) {
    for (const key of nicknameKeys) {
      assert.equal(nicknameWord(key, language), translations.nicknames[key][language]);
    }
    for (const key of avatarKeys) {
      assert.equal(avatarName(key, language), translations.avatars[key][language]);
    }
    for (const pathway of pathways) {
      assert.equal(pathwayName(pathway, language), translations.pathways[pathway][language]);
    }
  }
});

test("an unknown nickname or avatar key gives the neutral word", () => {
  for (const key of ["zebra", "", "Sunny", "constructor", "toString", "__proto__"]) {
    for (const language of languages) {
      assert.equal(nicknameWord(key, language), translations.neutral.nickname[language]);
      assert.equal(avatarName(key, language), translations.neutral.avatar[language]);
    }
  }
});

function existingPictures(): string[] {
  const art = new URL("../../src/art/", import.meta.url);
  return readdirSync(art, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".svg"))
    .map((path) => `src/art/${path}`);
}

test("every picture and group of texts is listed, and those that wait for approval are printed", (t) => {
  assert.deepEqual(compareSubjects(existingPictures(), listedPictures), []);
  assert.deepEqual(compareSubjects(Object.keys(translations), listedWords), []);

  const isWaiting = ({ waitsFor }: Subject) => waitsFor !== undefined;
  const waiting = [...listedPictures, ...listedWords].filter(isWaiting);
  t.diagnostic(`waiting for approval: ${waiting.length}`);
  for (const { subject, waitsFor } of listedPictures.filter(isWaiting)) {
    t.diagnostic(`picture ${subject}: waits for ${waitsFor}`);
  }
  const groups: TextGroups = translations;
  for (const { subject, waitsFor } of listedWords.filter(isWaiting)) {
    t.diagnostic(`words "${subject}": wait for ${waitsFor}`);
    for (const [key, text] of Object.entries(groups[subject] ?? {})) {
      t.diagnostic(`  ${key}: ${languages.map((one) => `${one} "${text[one]}"`).join(", ")}`);
    }
  }
});

test("a picture or a group of texts that is not listed is found", () => {
  assert.deepEqual(
    compareSubjects([...existingPictures(), "src/art/made-up.svg"], listedPictures),
    ["not listed: src/art/made-up.svg"],
  );
  assert.deepEqual(compareSubjects([...Object.keys(translations), "madeUp"], listedWords), [
    "not listed: madeUp",
  ]);
});

test("a listed picture that does not exist is found", () => {
  const madeUp = { subject: "src/art/made-up.svg", waitsFor: "a drawing" };
  assert.deepEqual(compareSubjects(existingPictures(), [...listedPictures, madeUp]), [
    "does not exist: src/art/made-up.svg",
  ]);
});
