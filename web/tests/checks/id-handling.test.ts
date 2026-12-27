// Proves by reading the source that one module calls the server and that the ID of
// a profile goes no further than the modules that need it (ADR 0004 §3.8).
//
// Not seen by this check, so a review looks for it: a name that is put together at
// run time, and a call through an object that was renamed.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

// The text of each file by its path below src/.
type Sources = ReadonlyMap<string, string>;

interface Rule {
  readonly name: string;
  readonly pattern: RegExp;
  // The files that must hold it. No other file may.
  readonly only: readonly string[];
  // Whether the pattern may not be in a comment either.
  readonly inComments?: true;
}

const client = "api/client.ts";
const profiles = "storage/profiles.ts";
const guards = "storage/guards.ts";
const fakes: readonly string[] = ["app/fakes.ts", "storage/fakes.ts"];

const rules: readonly Rule[] = [
  { name: "fetch", pattern: /\bfetch\b/, only: [client] },
  {
    name: "another way to send",
    pattern: /\b(?:XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon)\b/,
    only: [],
  },
  { name: "idOfHandle", pattern: /\bidOfHandle\b/, only: [client, profiles] },
  { name: "handleOfId", pattern: /\bhandleOfId\b/, only: [client, profiles] },
  { name: "putBack", pattern: /\bputBack\b/, only: [guards, profiles] },
  { name: "the credential", pattern: /\bauthorization\b|\bbearer\b/i, only: [client] },
  { name: "the console", pattern: /\bconsole\b/, only: [] },
  { name: "a cookie", pattern: /\bcookie(?:Store)?\b/, only: [] },
  { name: "the environment", pattern: /\bimport\s*\.\s*meta\s*\.\s*env\b/, only: [] },
  { name: "a file for tests", pattern: /["'`][^"'`\n]*(?:\/fakes|\.test)\.ts["'`]/, only: [] },
  { name: "one level", pattern: /\/levels\//, only: [client], inComments: true },
  { name: "a run", pattern: /\/runs\b/, only: [client], inComments: true },
  { name: "a solution", pattern: /solution/i, only: [], inComments: true },
];

// Every program file of the app. Tests and their helpers are not part of it.
function readSources(): Sources {
  const root = new URL("../../src/", import.meta.url);
  const paths = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path))
    .filter((path) => !path.endsWith(".test.ts") && !fakes.includes(path));
  return new Map(paths.sort().map((path) => [path, readFileSync(new URL(path, root), "utf8")]));
}

// Takes out the comments. A text in quotes stays as it is, so that an address in it
// does not look like the beginning of a comment. Neither does a slash after a
// backslash, as in a regular expression.
function codeOf(source: string): string {
  return source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(?<!\\)\/\/.*|(?<!\\)\/\*[\s\S]*?\*\//g,
    (_, quoted: string | undefined) => quoted ?? " ",
  );
}

function check(sources: Sources): string[] {
  const findings: string[] = [];
  for (const { name, pattern, only, inComments } of rules) {
    for (const [path, source] of sources) {
      if (!only.includes(path) && pattern.test(inComments ? source : codeOf(source))) {
        findings.push(`${path}: ${name}`);
      }
    }
    // A rule that no longer finds what it allows would prove nothing.
    for (const path of only) {
      if (!pattern.test(codeOf(sources.get(path) ?? ""))) {
        findings.push(`${path}: no longer has ${name}`);
      }
    }
  }
  return findings;
}

const countOf = (pattern: RegExp, source: string) => [...codeOf(source).matchAll(pattern)].length;

const sources = readSources();

// The sources with a line at the end of one file, which can be a new one.
function withLine(path: string, line: string): Sources {
  return new Map([...sources, [path, `${sources.get(path) ?? ""}\n${line}\n`]]);
}

test("only the modules that need it can call the server or reach an ID", (t) => {
  assert.ok(sources.size >= 13, `only ${sources.size} files`);
  for (const path of [client, profiles, guards, "main.tsx"]) {
    assert.ok(sources.has(path), path);
  }
  assert.ok(![...sources.keys()].some((path) => path.includes(".test.") || fakes.includes(path)));
  assert.deepEqual(check(sources), []);
  t.diagnostic(`files read: ${sources.size}, rules: ${rules.length}`);
});

test("the client has one place that sends and one that writes the ID", () => {
  const source = sources.get(client) ?? "";
  for (const pattern of [/\bfetch\b/g, /\bsend\(/g, /\bauthorization\b/gi, /\bidOfHandle\(/g]) {
    assert.equal(countOf(pattern, source), 1, String(pattern));
  }
});

test("a second fetch is found, in another file and in the client", () => {
  for (const line of [
    'void fetch("/healthz");',
    'void window.fetch("/healthz");',
    'void globalThis["fetch"]("/healthz");',
    "const send = fetch;",
    "/* once */ fetch(address);",
  ]) {
    assert.deepEqual(check(withLine("main.tsx", line)), ["main.tsx: fetch"], line);
    assert.deepEqual(check(withLine("app/made-up.ts", line)), ["app/made-up.ts: fetch"], line);
    assert.equal(countOf(/\bfetch\b/g, withLine(client, line).get(client) ?? ""), 2, line);
  }
  assert.deepEqual(check(withLine(profiles, 'navigator.sendBeacon("/healthz");')), [
    `${profiles}: another way to send`,
  ]);
});

test("a planted header is found", () => {
  for (const line of [
    'const headers = { Authorization: "" };',
    'headers.set("authorization", value);',
    "headers.Authorization = value;",
    'const value = "Bearer ".concat(text);',
  ]) {
    assert.deepEqual(check(withLine("app/made-up.ts", line)), ["app/made-up.ts: the credential"]);
  }
});

test("a planted use of an ID function is found", () => {
  for (const [line, name] of [
    ['import { idOfHandle } from "../storage/profiles.ts";', "idOfHandle"],
    ['import { idOfHandle as give } from "../storage/profiles.ts";', "idOfHandle"],
    ['export { handleOfId } from "../storage/profiles.ts";', "handleOfId"],
    ["const handle = all.handleOfId(text);", "handleOfId"],
    ["void list.putBack(handle);", "putBack"],
  ] as const) {
    assert.deepEqual(check(withLine("app/made-up.ts", line)), [`app/made-up.ts: ${name}`], line);
  }
  assert.deepEqual(check(withLine(client, "void list.putBack(handle);")), [`${client}: putBack`]);
});

test("a planted console line, cookie, setting, test file or forbidden address is found", () => {
  for (const [line, name] of [
    ["console.log(1);", "the console"],
    ['window["console"].error(1);', "the console"],
    ['document.cookie = "a=b";', "a cookie"],
    ["const mode = import.meta.env.MODE;", "the environment"],
    ['import { FakeClock } from "../storage/fakes.ts";', "a file for tests"],
    ['import "../storage/profiles.test.ts";', "a file for tests"],
    ['const address = "/api/v1/levels/".concat(level);', "one level"],
    ["// Reads /api/v1/levels/ for one level.", "one level"],
    ['const address = "/api/v1/runs";', "a run"],
    ["// Sends to /api/v1/runs.", "a run"],
    ["const { solution } = level;", "a solution"],
    ["// Shows the solution.", "a solution"],
  ] as const) {
    assert.deepEqual(check(withLine("app/made-up.ts", line)), [`app/made-up.ts: ${name}`], line);
  }
});

test("a comment is no code, and a text with two slashes hides nothing", () => {
  for (const line of [
    "// Here fetch and console and the Authorization header are only named.",
    "/* idOfHandle\n   handleOfId */",
    "const one = 1; // fetch",
  ]) {
    assert.deepEqual(check(withLine("app/made-up.ts", line)), [], line);
  }
  for (const line of [
    'const at = "//"; void fetch(at);',
    "const at = '/*'; void fetch(at); /* */",
    "const at = `//`; void fetch(at);",
    'const at = "\\"//"; void fetch(at);',
    "const at = /^\\/\\//; void fetch(at);",
  ]) {
    assert.deepEqual(check(withLine("app/made-up.ts", line)), ["app/made-up.ts: fetch"], line);
  }
});

test("a moved or an emptied module is found", () => {
  const without = new Map([...sources].filter(([path]) => path !== client));
  assert.deepEqual(check(without), [
    `${client}: no longer has fetch`,
    `${client}: no longer has idOfHandle`,
    `${client}: no longer has handleOfId`,
    `${client}: no longer has the credential`,
    `${client}: no longer has one level`,
    `${client}: no longer has a run`,
  ]);
  const commented = new Map([...sources, [guards, "// putBack"]]);
  assert.deepEqual(check(commented), [`${guards}: no longer has putBack`]);
});
