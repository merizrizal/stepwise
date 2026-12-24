// Proves that a forgotten or a hard-coded text cannot pass (ADR 0004 §3.3).
// The real type check and the real lint step run on a changed copy of the
// source, and each fault must be the only thing that they report.
//
// Not seen by any of these checks, so a review looks for it: a text built in a
// .ts file, the page title, a text in backticks between two JSX tags, and a
// comment that switches the lint rule off.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

interface Outcome {
  exitCode: number | null;
  output: string;
}

interface LintConfiguration {
  linter: { rules: { style: { noJsxLiterals: unknown } } };
}

const web = fileURLToPath(new URL("../../", import.meta.url));
const { scripts } = JSON.parse(readFileSync(join(web, "package.json"), "utf8")) as {
  scripts: Record<"typecheck" | "lint", string>;
};

const translationFile = "src/translations.ts";
const sampleFile = "src/Sample.tsx";

// Copies what the two steps read into a temporary directory, which is removed
// after the test. The installed packages are only linked; removing the
// directory removes the link and not the packages.
function copySource(t: TestContext): string {
  const copy = mkdtempSync(join(tmpdir(), "stepwise-texts-"));
  t.after(() => {
    rmSync(copy, { recursive: true });
  });
  for (const name of ["src", "package.json", "tsconfig.json", "biome.json"]) {
    cpSync(join(web, name), join(copy, name), { recursive: true });
  }
  symlinkSync(join(web, "node_modules"), join(copy, "node_modules"), "dir");
  return copy;
}

// Runs the command of a script of package.json, so that these tests follow it.
function runStep(copy: string, script: keyof typeof scripts, option: string): Outcome {
  const [program = "", ...options] = scripts[script].split(" ");
  const run = spawnSync(join(copy, "node_modules/.bin", program), [...options, option], {
    cwd: copy,
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.equal(run.error, undefined);
  return { exitCode: run.status, output: stripVTControlCharacters(run.stdout + run.stderr) };
}

// With this option the type check prints the source line of an error as well.
const checkTypes = (copy: string): Outcome => runStep(copy, "typecheck", "--pretty");
const checkLint = (copy: string): Outcome => runStep(copy, "lint", "--colors=off");

// Splits the output of the type check into its errors, each with its lines.
function typeErrors({ output }: Outcome): string[] {
  return output.split(/^(?=.*\berror TS\d+: )/m).filter((part) => /\berror TS\d+: /.test(part));
}

// Reads the place and the name of each finding of the lint step.
function lintFindings({ output }: Outcome): string[] {
  return [...output.matchAll(/^(\S+) (\S+) (?:.* )?━+$/gm)].map(([, at, rule]) => `${at} ${rule}`);
}

function changeTranslations(copy: string, from: RegExp, to: string): void {
  const path = join(copy, translationFile);
  const before = readFileSync(path, "utf8");
  const after = before.replace(from, to);
  assert.notEqual(after, before, "the change did not take place");
  writeFileSync(path, after);
}

// Expects exactly one type error, in the translation file, and returns it.
function onlyTypeError(copy: string): string {
  const outcome = checkTypes(copy);
  const [error = "", ...more] = typeErrors(outcome);
  assert.ok(error.startsWith(`${translationFile}:`), outcome.output);
  assert.deepEqual(more, []);
  assert.notEqual(outcome.exitCode, 0);
  return error;
}

function writeSample(copy: string, ...lines: string[]): void {
  writeFileSync(join(copy, sampleFile), `${lines.join("\n")}\n`);
}

test("the unchanged source passes the type check and the lint step", (t) => {
  const copy = copySource(t);
  const types = checkTypes(copy);
  assert.deepEqual(typeErrors(types), []);
  assert.equal(types.exitCode, 0, types.output);
  const lint = checkLint(copy);
  assert.deepEqual(lintFindings(lint), []);
  assert.equal(lint.exitCode, 0, lint.output);
});

test("a missing language fails the type check, which names the key", (t) => {
  for (const [language, change] of [
    ["en", '$1$2: { id: "$3" },'],
    ["id", '$1$2: { en: "$4" },'],
  ] as const) {
    const copy = copySource(t);
    changeTranslations(copy, /^( +)(calm): \{ id: "([^"]*)", en: "([^"]*)" \},$/m, change);
    const error = onlyTypeError(copy);
    assert.match(error, / TS2741: /);
    assert.ok(error.includes(`Property '${language}' is missing`), error);
    assert.match(error, /^\d+ +calm: \{/m);
  }
});

test("a repeated key fails the type check, which names the key", (t) => {
  const copy = copySource(t);
  changeTranslations(copy, /^ +calm: \{.*\},$/m, "$&\n$&");
  const error = onlyTypeError(copy);
  assert.match(error, / TS1117: /);
  assert.match(error, /^\d+ +calm: \{/m);
});

test("a missing nickname fails the type check, which names the key", (t) => {
  const copy = copySource(t);
  changeTranslations(copy, /^ +brave: \{.*\},\n/m, "");
  const error = onlyTypeError(copy);
  assert.match(error, / TS2741: /);
  assert.ok(error.includes("Property 'brave' is missing"), error);
});

test("a hard-coded text in an element fails the lint step", (t) => {
  const copy = copySource(t);
  writeSample(copy, "export function Sample() {", "  return <p>Halo</p>;", "}");
  const outcome = checkLint(copy);
  assert.deepEqual(lintFindings(outcome), [`${sampleFile}:2:13 lint/style/noJsxLiterals`]);
  assert.notEqual(outcome.exitCode, 0);
});

test("a hard-coded text in an attribute fails the lint step", (t) => {
  const copy = copySource(t);
  writeSample(copy, "export function Sample() {", '  return <p title="Halo" />;', "}");
  const outcome = checkLint(copy);
  assert.deepEqual(lintFindings(outcome), [`${sampleFile}:2:19 lint/style/noJsxLiterals`]);
  assert.notEqual(outcome.exitCode, 0);
});

test("a component with texts of the translation file passes both steps", (t) => {
  const copy = copySource(t);
  writeSample(
    copy,
    'import type { Language, Pathway } from "./keys.ts";',
    'import { pathwayName } from "./text.ts";',
    "",
    "export function Sample({ pathway, language }: { pathway: Pathway; language: Language }) {",
    "  const name = pathwayName(pathway, language);",
    "  return <p title={name}>{name}</p>;",
    "}",
  );
  const lint = checkLint(copy);
  assert.deepEqual(lintFindings(lint), []);
  assert.equal(lint.exitCode, 0, lint.output);
  const types = checkTypes(copy);
  assert.deepEqual(typeErrors(types), []);
  assert.equal(types.exitCode, 0, types.output);
});

// The whole list is compared, so that every addition is seen in a review.
test("the lint exceptions are only technical values and the product name", () => {
  const productName = "Stepwise";
  const technicalValues = ["root"];

  const configuration = readFileSync(join(web, "biome.json"), "utf8");
  const { linter } = JSON.parse(configuration) as LintConfiguration;
  assert.deepEqual(linter.rules.style.noJsxLiterals, {
    level: "error",
    options: { noStrings: true, allowedStrings: [productName, ...technicalValues] },
  });
  // No second place changes the rule for some of the files.
  assert.equal(configuration.split("noJsxLiterals").length - 1, 1);
});
