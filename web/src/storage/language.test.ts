import assert from "node:assert/strict";
import { test } from "node:test";
import { languages } from "../keys.ts";
import { languageKey, readLanguage } from "./language.ts";

test("the device language has its own storage key", () => {
  assert.equal(languageKey, "stepwise.language");
});

test("each stored language is read back", () => {
  assert.deepEqual(languages.map(readLanguage), ["id", "en"]);
});

test("no stored language gives Indonesian", () => {
  assert.equal(readLanguage(null), "id");
});

test("an unknown or unreadable stored language gives Indonesian", () => {
  for (const text of ["", " ", "fr", "EN", "en ", "en-US", '"en"', "null", "{", "constructor"]) {
    assert.equal(readLanguage(text), "id", JSON.stringify(text));
  }
});

test("the language of the system is not read", (t) => {
  const navigator = t.mock.getter(globalThis, "navigator", () => ({
    language: "en",
    languages: ["en"],
  }));
  assert.equal(globalThis.navigator.language, "en");
  assert.equal(navigator.mock.callCount(), 1);

  assert.equal(readLanguage(null), "id");
  assert.equal(readLanguage("fr"), "id");
  assert.equal(navigator.mock.callCount(), 1);
});
