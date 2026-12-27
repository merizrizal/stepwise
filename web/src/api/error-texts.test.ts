import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { languages } from "../keys.ts";
import { translations } from "../translations.ts";
import { errorText, generalCodes, ownTexts } from "./error-texts.ts";
import { errorCodes, readAnswer, recoveryAnswer } from "./outcome.ts";

const serverCodes = readFileSync(
  new URL("../../../internal/api/errors.go", import.meta.url),
  "utf8",
);

// Reads the constants of the Go file and not the table of their statuses. It
// fails when it finds none or a line that it cannot read, so that a changed Go
// file cannot make a test empty.
function readServerCodes(source: string): string[] {
  const block = /^const \(\n((?:\tcode[^\n]*\n|\t\/\/[^\n]*\n|\n)*)\)$/m.exec(source)?.[1];
  assert.ok(block !== undefined, "no block of codes");
  const lines = block.split("\n").filter((line) => line !== "" && !line.startsWith("\t//"));
  assert.ok(lines.length > 0, "the block of codes is empty");
  return lines.map((line) => {
    const code = /^\tcode\w+\s+errorCode = "([a-z_]+)"$/.exec(line)?.[1];
    assert.ok(code !== undefined, "a code cannot be read");
    return code;
  });
}

function compareCodes(server: readonly string[], app: readonly string[]): string[] {
  const repeated = (codes: readonly string[]) =>
    codes.filter((code, at) => codes.indexOf(code) !== at);
  return [
    ...server.filter((code) => !app.includes(code)).map((code) => `missing in the app: ${code}`),
    ...app.filter((code) => !server.includes(code)).map((code) => `unknown to the server: ${code}`),
    ...repeated(server).map((code) => `repeated on the server: ${code}`),
    ...repeated(app).map((code) => `repeated in the app: ${code}`),
  ];
}

const mappedCodes = [...Object.keys(ownTexts), ...generalCodes];

test("the codes of the app equal the server's 16 codes", (t) => {
  const server = readServerCodes(serverCodes);
  assert.deepEqual(compareCodes(server, errorCodes), []);
  assert.equal(server.length, 16);
  t.diagnostic(`codes: ${server.length} on the server, ${errorCodes.length} in the app`);
});

test("each of the server's codes has its own text or is on the general list, not both", (t) => {
  const server = readServerCodes(serverCodes);
  assert.deepEqual(compareCodes(server, mappedCodes), []);
  assert.equal(mappedCodes.length, 16);
  t.diagnostic(`own text: ${Object.keys(ownTexts).join(", ")}`);
  t.diagnostic(`general text: ${generalCodes.join(", ")}`);
});

function changedServerCodes(from: string | RegExp, to: string): string {
  const changed = serverCodes.replace(from, () => to);
  assert.notEqual(changed, serverCodes);
  return changed;
}

test("an added, a removed, a renamed and a repeated code are found", () => {
  const last = '\tcodeInternalError        errorCode = "internal_error"\n';
  const findingsAfter = (to: string) =>
    compareCodes(readServerCodes(changedServerCodes(last, to)), mappedCodes);

  assert.deepEqual(findingsAfter(`${last}\tcodeNew errorCode = "made_up"\n`), [
    "missing in the app: made_up",
  ]);
  assert.deepEqual(findingsAfter(""), ["unknown to the server: internal_error"]);
  assert.deepEqual(findingsAfter('\tcodeInternalError errorCode = "server_error"\n'), [
    "missing in the app: server_error",
    "unknown to the server: internal_error",
  ]);
  assert.deepEqual(findingsAfter(`${last}\tcodeAgain errorCode = "not_found"\n`), [
    "repeated on the server: not_found",
  ]);
  assert.deepEqual(compareCodes(errorCodes, [...mappedCodes, "not_found"]), [
    "repeated in the app: not_found",
  ]);
});

test("a missing, an empty or an unreadable block of codes in the Go file is an error", () => {
  const block = /^const \(\n[^)]*\n\)$/m;
  const reading = (to: string) => () => readServerCodes(changedServerCodes(block, to));

  assert.throws(() => readServerCodes(""), /no block of codes/);
  assert.throws(reading(""), /no block of codes/);
  assert.throws(reading('var (\n\tcodeNew errorCode = "made_up"\n)'), /no block of codes/);
  assert.throws(reading("const (\n)"), /the block of codes is empty/);
  assert.throws(reading('const (\n\t// codeNew errorCode = "made_up"\n)'), /is empty/);
  assert.throws(reading('const (\n\tcodeNew = "made_up"\n)'), /a code cannot be read/);
  assert.throws(reading("const (\n\tcodeNew errorCode = madeUp\n)"), /a code cannot be read/);
});

test("each code gives its own text or the general one", () => {
  for (const language of languages) {
    const { general, recoveryFailed, rateLimited, recoveryBlocked } = translations.errors;
    for (const code of generalCodes) {
      assert.equal(errorText({ kind: "refused", code }, language), general[language], code);
    }
    const limited = { kind: "refused", waitSeconds: 60 } as const;
    assert.deepEqual(
      [
        errorText({ kind: "refused", code: "recovery_failed" }, language),
        errorText({ ...limited, code: "rate_limited" }, language),
        errorText({ ...limited, code: "recovery_blocked" }, language),
      ],
      [recoveryFailed[language], rateLimited[language], recoveryBlocked[language]],
    );
  }
});

test("an unknown code, HTML, an empty body and no answer give the general text", () => {
  const answers = [
    { status: 404, body: '{"error":{"code":"made_up"}}', retryAfter: null },
    { status: 404, body: "<!DOCTYPE html><title>404</title>", retryAfter: null },
    { status: 200, body: "", retryAfter: null },
    { status: 500, body: '{"error":{"code":"recovery_failed"}}', retryAfter: null },
    undefined,
  ];
  for (const answer of answers) {
    const outcome = readAnswer(
      answer,
      recoveryAnswer(() => ({})),
    );
    assert.ok(outcome.kind === "refused" || outcome.kind === "lost");
    for (const language of languages) {
      assert.equal(errorText(outcome, language), translations.errors.general[language]);
    }
  }
});

test("a level that is gone, locked or changed has a text of its own", () => {
  for (const language of languages) {
    const { levelGone, levelLocked, levelChanged } = translations.levelRefusals;
    assert.deepEqual(
      [
        errorText({ kind: "refused", code: "unknown_level" }, language),
        errorText({ kind: "refused", code: "level_locked" }, language),
        errorText({ kind: "refused", code: "level_version_outdated" }, language),
      ],
      [levelGone[language], levelLocked[language], levelChanged[language]],
    );
    // A refused program is no matter of the level, and keeps the general text (P5-V25).
    assert.equal(
      errorText({ kind: "refused", code: "invalid_program" }, language),
      translations.errors.general[language],
    );
  }
});

// The two groups that hold the texts of a failed call.
const failureGroups = [translations.errors, translations.levelRefusals];

test("the seven texts of a failed call all differ", () => {
  for (const language of languages) {
    const texts = failureGroups.flatMap((group) =>
      Object.values(group).map((text) => text[language]),
    );
    assert.equal(texts.length, 7);
    assert.equal(new Set(texts).size, 7);
  }
});

// The same call would be refused again, so nothing about a level asks for another try (GR-R4).
const anotherTry =
  /\b(?:try|again|later|retry|coba|cobalah|mencoba|dicoba|ulangi|nanti)\b|\b(?:buka|main|mainkan|kirim|jalankan) lagi\b/i;

test("no text of a refused level asks or promises anything of another try", () => {
  for (const [name, text] of Object.entries(translations.levelRefusals)) {
    for (const language of languages) {
      assert.doesNotMatch(text[language], anotherTry, `${name} ${language}`);
    }
  }
  for (const text of [
    "This level has changed. Try again.",
    "You can try again.",
    "Kamu bisa mencoba lagi.",
    "Mainkan lagi, ya.",
    "Please come back later.",
  ]) {
    assert.match(text, anotherTry, text);
  }
});

// Words that a child should not meet, in both languages.
const technicalWords = [
  ...["server", "error", "status", "http", "json", "api", "network", "internet", "request"],
  ...["response", "timeout", "limit", "limited", "blocked", "invalid", "unknown", "internal"],
  ...["unauthorized", "failed", "browser", "player id", "address"],
  ...["peladen", "galat", "jaringan", "permintaan", "respons", "batas", "dibatasi", "diblokir"],
  ...["gagal", "kesalahan", "alamat", "peramban", "sistem"],
];

function findTechnical(text: string): string[] {
  const words = ` ${text.toLowerCase().replace(/[^a-z0-9_]+/g, " ")} `;
  return [
    ...(/[0-9]/.test(text) ? ["a digit"] : []),
    ...(/[_{}<>]/.test(text) ? ["a technical sign"] : []),
    ...errorCodes.filter((code) => words.includes(` ${code} `)),
    ...errorCodes.filter((code) => words.includes(` ${code.replaceAll("_", " ")} `)),
    ...technicalWords.filter((word) => words.includes(` ${word} `)),
  ];
}

test("no text holds a code, a digit or a technical word", () => {
  for (const [name, text] of failureGroups.flatMap((group) => Object.entries(group))) {
    for (const language of languages) {
      assert.deepEqual(findTechnical(text[language]), [], `${name} ${language}`);
    }
  }
});

test("a code, a digit and a technical word in a text are found", () => {
  assert.deepEqual(findTechnical("Oops (recovery_failed)."), [
    "a technical sign",
    "recovery_failed",
  ]);
  assert.deepEqual(findTechnical("Level locked!"), ["level_locked"]);
  assert.deepEqual(findTechnical("Oops, 404."), ["a digit"]);
  assert.deepEqual(findTechnical("Server error."), ["server", "error"]);
  assert.deepEqual(findTechnical("Ada galat."), ["galat"]);
});

test("only a code that was checked is said not to have worked", () => {
  // Nothing about a code that is wrong, used up or still good.
  const claims =
    /did not work|wrong|incorrect|used|still|valid|tidak berhasil|salah|keliru|terpakai|dipakai|masih|berlaku/i;
  const { general, recoveryFailed, rateLimited, recoveryBlocked } = translations.errors;
  for (const language of languages) {
    assert.match(recoveryFailed[language], claims);
    assert.doesNotMatch(recoveryBlocked[language], claims);
    // These two also follow other calls, so they do not speak of a code.
    assert.doesNotMatch(general[language], /code|kode/i);
    assert.doesNotMatch(rateLimited[language], /code|kode/i);
  }
});
