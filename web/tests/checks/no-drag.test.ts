// The app has no handling of a drag of its own (GR-E4, ADR 0005 §3.1): web/src holds no handler of
// a drag event and none that follows a pointer or a finger while it moves. draggable={false} on a
// picture is right, because it stops the drag that a browser would begin by itself.
//
// Not seen here: a name that is put together while the app runs. So the browser tests also drag
// with a mouse and with a finger.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const source = new URL("../../src/", import.meta.url);

function readSources(): Map<string, string> {
  const paths = readdirSync(source, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && /\.tsx?$/.test(entry.name))
    .map((entry) => relative(fileURLToPath(source), `${entry.parentPath}/${entry.name}`));
  return new Map(paths.sort().map((path) => [path, readFileSync(new URL(path, source), "utf8")]));
}

const forbidden: readonly RegExp[] = [
  // A handler as a component names it, also the one of the capture phase.
  /\bon(?:Drag[A-Za-z]*|(?:Drop|PointerMove|MouseMove|TouchMove)(?:Capture)?)\b/g,
  // The same as a property of an element or of the window.
  /\bon(?:drag[a-z]*|drop|pointermove|mousemove|touchmove)\b/g,
  // The name of such an event, as addEventListener takes it.
  /(["'`])(?:drag(?:start|end|enter|leave|over)?|drop|pointermove|mousemove|touchmove)\1/g,
  // An element that can be dragged.
  /\bdraggable\b(?!=\{false\})/g,
];

const draggingIn = (text: string): string[] =>
  forbidden.flatMap((rule) => [...text.matchAll(rule)].map(([found]) => found));

const sources = readSources();

test("no drag: web/src holds no handler of a drag and none that follows a pointer, and a picture that cannot be dragged passes", (t) => {
  for (const [path, text] of sources) {
    assert.deepEqual(draggingIn(text), [], path);
  }
  // The parts of the app are among the files that were read, and two of them say that a
  // picture cannot be dragged.
  for (const path of ["app/controls.tsx", "screens/Board.tsx"]) {
    assert.match(sources.get(path) ?? "", /draggable=\{false\}/, path);
  }
  assert.ok(sources.has("screens/ProgramEditor.tsx") && sources.has("screens/play-view.ts"));
  t.diagnostic(`files read: ${sources.size}`);
});

test("no drag: a planted line of each kind of handler is found", () => {
  const file = sources.get("app/controls.tsx") ?? "";
  for (const [line, found] of [
    ["<li onDragStart={begin} />", "onDragStart"],
    ["<li onDragOverCapture={over} />", "onDragOverCapture"],
    ["<li onDrag={move} />", "onDrag"],
    ["<ol onDrop={put} />", "onDrop"],
    ["<ol onPointerMove={follow} />", "onPointerMove"],
    ["<ol onPointerMoveCapture={follow} />", "onPointerMoveCapture"],
    ["<ol onMouseMove={follow} />", "onMouseMove"],
    ["<ol onTouchMove={follow} />", "onTouchMove"],
    ["element.ondragstart = begin;", "ondragstart"],
    ["window.onpointermove = follow;", "onpointermove"],
    ['element.addEventListener("dragstart", begin);', '"dragstart"'],
    ['element.addEventListener("drop", put);', '"drop"'],
    ["window.addEventListener('pointermove', follow);", "'pointermove'"],
    ['window.addEventListener("mousemove", follow);', '"mousemove"'],
    ["window.addEventListener(`touchmove`, follow);", "`touchmove`"],
    ["<li draggable />", "draggable"],
    ["<li draggable={true} />", "draggable"],
    ['<li draggable="true" />', "draggable"],
  ] as const) {
    assert.deepEqual(draggingIn(`${file}\n${line}`), [found], line);
  }
  // What is right, and words that only look alike.
  for (const line of [
    "<img draggable={false} />",
    "<button onClick={tap} />",
    "const dropped = read.dropped;",
    "// A drag moves no block.",
  ]) {
    assert.deepEqual(draggingIn(`${file}\n${line}`), [], line);
  }
});
