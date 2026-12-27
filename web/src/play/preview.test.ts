import assert from "node:assert/strict";
import { test } from "node:test";
import { type Language, languages } from "../keys.ts";
import { translations } from "../translations.ts";
import { previewText } from "./preview.ts";
import type { Block, Program } from "./program.ts";

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const right: Block = { type: "turn_right" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
const program = (...blocks: Block[]): Program => ({ blocks });

// The text as GR-V2 reads it: every run of white space is one space. Nothing is trimmed, so
// that white space before or behind the statements is seen.
const read = (example: Program, language: Language = "id"): string =>
  previewText(example, language).replace(/\s+/g, " ");

// The table of GR-V2.
for (const [words, example, text] of [
  ["a move", program(move), "move()"],
  ["a left turn", program(left), "turn_left()"],
  ["a right turn", program(right), "turn_right()"],
  ["a repeat", program(repeat(3, move, left)), "repeat 3 { move() turn_left() }"],
  ["an empty repeat", program(repeat(2)), "repeat 2 { }"],
] as const) {
  test(`preview: ${words} reads "${text}"`, () => {
    for (const language of languages) {
      assert.equal(read(example, language), text);
    }
  });
}

test("preview: an empty program gives no statement", () => {
  for (const language of languages) {
    assert.equal(previewText(program(), language), "");
  }
});

test("preview: the statements stand in their order, one space apart", () => {
  assert.equal(
    read(program(right, move, move, repeat(4, right), left, repeat(2))),
    "turn_right() move() move() repeat 4 { turn_right() } turn_left() repeat 2 { }",
  );
});

test("preview: a repeat in a repeat has its own count and its own brackets", () => {
  for (const [example, text] of [
    [program(repeat(2, repeat(3, move))), "repeat 2 { repeat 3 { move() } }"],
    [
      program(repeat(9, move, repeat(5, left, right), move), move),
      "repeat 9 { move() repeat 5 { turn_left() turn_right() } move() } move()",
    ],
    [program(repeat(8, repeat(4))), "repeat 8 { repeat 4 { } }"],
    [
      program(repeat(6, repeat(7, move), repeat(2, left))),
      "repeat 6 { repeat 7 { move() } repeat 2 { turn_left() } }",
    ],
  ] as const) {
    assert.equal(read(example), text);
  }
});

test("preview: every count of a repeat is written as its numeral", () => {
  for (let count = 2; count <= 9; count += 1) {
    assert.equal(read(program(repeat(count, move))), `repeat ${count} { move() }`);
    assert.equal(read(program(repeat(count))), `repeat ${count} { }`);
  }
});

test("preview: each statement has a line, and the body of a repeat stands further in", () => {
  assert.equal(
    previewText(program(move, repeat(2, repeat(3, left), repeat(4)), right), "en"),
    [
      "move()",
      "repeat 2 {",
      "  repeat 3 {",
      "    turn_left()",
      "  }",
      "  repeat 4 { }",
      "}",
      "turn_right()",
    ].join("\n"),
  );
});

test("preview: both languages give the same text", () => {
  const example = program(move, repeat(2, left, repeat(3, right, move), repeat(4)));
  assert.equal(previewText(example, "id"), previewText(example, "en"));
});

// The words are spelled like the types of the blocks, so only a changed copy of the words
// shows where the text takes them from. The words are put back, also after a failure.
test("preview: the words come from the translation file, not from the types of the blocks", (t) => {
  const realWords = translations.previewWords;
  t.after(() => {
    translations.previewWords = realWords;
  });
  translations.previewWords = {
    move: { id: "maju", en: "go" },
    turn_left: { id: "kiri", en: "port" },
    turn_right: { id: "kanan", en: "starboard" },
    repeat: { id: "ulang", en: "again" },
  };
  const example = program(move, repeat(2, left, right));
  assert.equal(read(example, "id"), "maju() ulang 2 { kiri() kanan() }");
  assert.equal(read(example, "en"), "go() again 2 { port() starboard() }");
});
