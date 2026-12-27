import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FakeClient } from "../app/fakes.ts";
import { screenNavigation } from "../app/navigation.ts";
import { appState, type OpenLevel, type PageWindow } from "../app/state.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { type KeptPrograms, keptPrograms, type Opening, type ReadLevel } from "./kept-programs.ts";
import { type Block, blockTypes, type Program } from "./program.ts";

// Two players. Handles are compared by identity: for a deep comparison all of them are equal.
const [a, b] = ["a", "b"].map((one) => handleOfId(one.repeat(32))) as [
  ProfileHandle,
  ProfileHandle,
];

const move: Block = { type: "move" };
const left: Block = { type: "turn_left" };
const right: Block = { type: "turn_right" };
const repeat = (count: number, ...body: Block[]): Block => ({ type: "repeat", count, body });
const program = (...blocks: Block[]): Program => ({ blocks });

// A level as it was read, which allows everything unless a test says otherwise.
const level = (changes: Partial<ReadLevel> = {}): ReadLevel => ({
  ...{ id: "level-1", version: 1, allowedBlocks: blockTypes, nestingAllowed: true, maxBlocks: 20 },
  ...changes,
});
const second = level({ id: "level-2" });

// The three answers of an opening.
const empty: Opening = { program: program(), dropped: false };
const given = (kept: Program): Opening => ({ program: kept, dropped: false });
const changedLevel: Opening = { program: program(), dropped: true };

// The module beside the screens of a page, with a player on a level.
function onLevel() {
  const screens = screenNavigation();
  const kept = keptPrograms(screens);
  screens.open("level", a);
  return { screens, kept };
}

const levelOne: OpenLevel = { id: "level-1", version: 1, position: 1, pathway: "explorer" };

// The module beside the screens of the whole app, with a replaced browser. The player a stands
// on a level, reached as a child reaches it.
function onLevelOfApp() {
  const clock = new FakeClock();
  const page = Object.assign(new EventTarget(), {
    localStorage: new FakeStorage(),
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const app = appState(page as unknown as PageWindow, new FakeClient().client);
  app.listen((change) => change());
  const kept = keptPrograms(app.screens);
  const openLevel = () => {
    app.screens.open("pathway", a);
    app.place.openMap("explorer");
    app.place.openLevel(levelOne);
    assert.equal(app.screens.shown().screen, "level");
  };
  openLevel();
  return { app, page, kept, openLevel };
}

test("kept programs: a program is there again when the same player opens the same level again", () => {
  const { screens, kept } = onLevel();
  assert.deepEqual(kept.opening(a, level()), empty);
  kept.keep(a, "level-1", program(move));
  kept.keep(a, "level-1", program(move, repeat(3, left)));
  screens.goBack("map");
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), given(program(move, repeat(3, left))));
  // The question takes nothing away from an unfinished program.
  assert.deepEqual(kept.opening(a, level()), given(program(move, repeat(3, left))));
});

test("kept programs: each level that was opened has a program of its own", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.keep(a, "level-2", program(left));
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
  assert.deepEqual(kept.opening(a, second), given(program(left)));
  kept.keep(a, "level-2", program(right));
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
  assert.deepEqual(kept.opening(a, second), given(program(right)));
});

test("kept programs: a level for which nothing was kept opens empty, and nothing is said", () => {
  const { kept } = onLevel();
  const strict = { allowedBlocks: ["move"], nestingAllowed: false, maxBlocks: 1 } as const;
  assert.deepEqual(kept.opening(a, level(strict)), empty);
  kept.keep(a, "level-2", program(left, left));
  assert.deepEqual(kept.opening(a, level({ version: 2, ...strict })), empty);
});

test("kept programs: the last change counts, also the removal of every block", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move, move));
  kept.keep(a, "level-1", program());
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: every way that leaves the player open keeps everything", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.keep(a, "level-2", program(left));
  kept.noteSuccess(a, "level-2", 1, program(left));
  // A new visit of the same screen, then every screen on which the player stays open.
  screens.open("level", a);
  for (const screen of ["map", "pathway", "settings", "show-code", "code", "deletion"] as const) {
    screens.open(screen, a);
  }
  for (const screen of [
    "general-error",
    "full-browser",
    "no-storage",
    "newer-data",
    "damaged-data",
    "code-entry",
  ] as const) {
    screens.open(screen);
    assert.equal(screens.shown().profile, a, screen);
  }
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
  assert.deepEqual(kept.opening(a, second), empty);
});

test("kept programs: with the screens of the app, a return from the page cache keeps everything", () => {
  const { app, page, kept } = onLevelOfApp();
  kept.keep(a, "level-1", program(move));
  kept.keep(a, "level-2", program(left));
  kept.noteSuccess(a, "level-2", 1, program(left));
  const before = app.screens.shown();
  page.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  // It is a new visit of the same screen.
  assert.notEqual(app.screens.shown().number, before.number);
  assert.equal(app.screens.shown().screen, "level");
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
  assert.deepEqual(kept.opening(a, second), empty);
});

test("kept programs: with the screens of the app, the map and the settings keep the program", () => {
  const { app, kept, openLevel } = onLevelOfApp();
  kept.keep(a, "level-1", program(move));
  app.screens.goBack("map");
  app.screens.open("settings", a);
  app.screens.goBack("map");
  openLevel();
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
});

test("kept programs: with the screens of the app, the way over the start screen drops everything", () => {
  const { app, kept, openLevel } = onLevelOfApp();
  kept.keep(a, "level-1", program(move));
  app.screens.goBack("map");
  app.screens.goBack("start");
  assert.equal(app.screens.shown().screen, "start");
  openLevel();
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: the start screen drops everything, also when nothing is asked before the player is back", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.keep(a, "level-2", program(left));
  kept.noteSuccess(a, "level-1", 1, program(right));
  screens.open("start");
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), empty);
  assert.deepEqual(kept.opening(a, second), empty);
  // The success went with them: the same program, built again, is unfinished.
  kept.keep(a, "level-1", program(right));
  assert.deepEqual(kept.opening(a, level()), given(program(right)));
});

test("kept programs: another player drops everything, also when nothing is asked before the first is back", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.noteSuccess(a, "level-2", 1, program(right));
  screens.open("pathway", b);
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), empty);
  kept.keep(a, "level-2", program(right));
  assert.deepEqual(kept.opening(a, second), given(program(right)));
});

test("kept programs: a player gets nothing of another one on the same level", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  screens.open("level", b);
  assert.deepEqual(kept.opening(b, level()), empty);
  kept.keep(b, "level-1", program(left));
  assert.deepEqual(kept.opening(b, level()), given(program(left)));
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: for a player who is not open nothing is given, kept, noted or dropped", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.keep(b, "level-1", program(left));
  kept.keep(b, "level-2", program(left));
  kept.noteSuccess(b, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(b, level()), empty);
  // A level that the program of the open player does not fit: neither said nor dropped.
  assert.deepEqual(kept.opening(b, level({ allowedBlocks: ["turn_left"] })), empty);
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
  assert.deepEqual(kept.opening(a, second), empty);
});

test("kept programs: while no player is open, nothing is given, kept or noted", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  screens.open("start");
  assert.deepEqual(kept.opening(a, level()), empty);
  kept.keep(a, "level-1", program(left));
  kept.noteSuccess(a, "level-2", 1, program(right));
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), empty);
  kept.keep(a, "level-2", program(right));
  assert.deepEqual(kept.opening(a, second), given(program(right)));
});

test("kept programs: a player who is no longer open gets nothing, also from a listener that is told first", () => {
  const screens = screenNavigation();
  let kept: KeptPrograms | undefined;
  const asked: Opening[] = [];
  // Added before the module is made, so it is told before the module is.
  screens.onChange(() => {
    if (kept !== undefined) {
      asked.push(kept.opening(a, level()));
    }
  });
  kept = keptPrograms(screens);
  for (const leave of [() => screens.open("level", b), () => screens.open("start")]) {
    screens.open("level", a);
    kept.keep(a, "level-1", program(move));
    asked.length = 0;
    leave();
    assert.deepEqual(asked, [empty]);
  }
});

test("kept programs: after a success an unchanged program is gone at the next opening, and nothing is said", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move, repeat(2, left)));
  kept.noteSuccess(a, "level-1", 1, program(move, repeat(2, left)));
  screens.goBack("map");
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: after a success a changed program is there again", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.noteSuccess(a, "level-1", 1, program(move));
  kept.keep(a, "level-1", program(move, left));
  assert.deepEqual(kept.opening(a, level()), given(program(move, left)));
  assert.deepEqual(kept.opening(a, level()), given(program(move, left)));
});

test("kept programs: a change that is taken back after a success counts as no change", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(repeat(3, move)));
  kept.noteSuccess(a, "level-1", 1, program(repeat(3, move)));
  kept.keep(a, "level-1", program(repeat(4, move)));
  kept.keep(a, "level-1", program(repeat(3, move)));
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: a success is that of the program that was sent, not of the one at the answer", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  // The child leaves while the run waits, comes back and changes the program. Then the answer
  // comes.
  screens.goBack("map");
  screens.open("level", a);
  kept.keep(a, "level-1", program(move, left));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(a, level()), given(program(move, left)));
  // And the change is taken back: now it is the program that reached the goal.
  kept.keep(a, "level-1", program(move));
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: a success that is noted after the child has left the level counts", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  screens.goBack("map");
  screens.open("settings", a);
  kept.noteSuccess(a, "level-1", 1, program(move));
  screens.open("level", a);
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: a success that comes after the way over the start screen counts for what was sent", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  screens.open("start");
  screens.open("level", a);
  // Everything is gone, and the child builds again before the old run is answered.
  kept.keep(a, "level-1", program(left));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(a, level()), given(program(left)));
  // The program that was sent is unfinished on a later version of the level, and not on its own.
  kept.keep(a, "level-1", program(move));
  assert.deepEqual(kept.opening(a, level({ version: 2 })), given(program(move)));
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: a success of a player who is not open is not noted for anybody", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  screens.open("level", b);
  kept.keep(b, "level-1", program(move));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(b, level()), given(program(move)));
  screens.open("level", a);
  kept.keep(a, "level-1", program(move));
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
});

test("kept programs: a success on an older version does not empty the level", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(a, level({ version: 2 })), given(program(move)));
  assert.deepEqual(kept.opening(a, level({ version: 2 })), given(program(move)));
});

test("kept programs: a success counts for its own level only", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.keep(a, "level-2", program(move));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(a, second), given(program(move)));
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: of several successes on a level the last one counts", () => {
  const { kept } = onLevel();
  kept.noteSuccess(a, "level-1", 1, program(move));
  kept.noteSuccess(a, "level-1", 1, program(left));
  kept.keep(a, "level-1", program(move));
  assert.deepEqual(kept.opening(a, level()), given(program(move)));
  kept.keep(a, "level-1", program(left));
  assert.deepEqual(kept.opening(a, level()), empty);
  // A success on a later version counts on that one.
  kept.noteSuccess(a, "level-1", 2, program(left));
  kept.keep(a, "level-1", program(left));
  assert.deepEqual(kept.opening(a, level({ version: 2 })), empty);
});

test("kept programs: a program that was dropped at an empty opening does not come back", () => {
  const { screens, kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(a, level()), empty);
  screens.goBack("map");
  screens.open("level", a);
  // Not with a new version either, on which the success does not count.
  assert.deepEqual(kept.opening(a, level({ version: 2 })), empty);
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: the solved program, built again after the empty opening, is still unchanged", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move));
  kept.noteSuccess(a, "level-1", 1, program(move));
  assert.deepEqual(kept.opening(a, level()), empty);
  kept.keep(a, "level-1", program(move));
  assert.deepEqual(kept.opening(a, level()), empty);
});

// Each way in which a program can stop fitting (GR-K5).
for (const [way, built, changes] of [
  ["blocks", program(move, repeat(2, left)), { allowedBlocks: ["move", "repeat"] }],
  ["nesting", program(repeat(2, repeat(3, move))), { nestingAllowed: false }],
  ["length", program(move, move, move), { maxBlocks: 2 }],
] as const) {
  test(`kept programs: a program that no longer fits by ${way} is dropped, and that is said once`, () => {
    const { kept } = onLevel();
    kept.keep(a, "level-1", built);
    assert.deepEqual(kept.opening(a, level({ version: 2, ...changes })), changedLevel);
    assert.deepEqual(kept.opening(a, level({ version: 2, ...changes })), empty);
    // It does not come back when the level allows it again.
    assert.deepEqual(kept.opening(a, level({ version: 3 })), empty);
  });
}

test("kept programs: a program that still fits a changed level is kept, and nothing is said", () => {
  const { kept } = onLevel();
  const built = program(move, repeat(9, move));
  kept.keep(a, "level-1", built);
  const tighter = level({
    ...{ version: 2, allowedBlocks: ["move", "repeat"], nestingAllowed: false, maxBlocks: 3 },
  });
  assert.deepEqual(kept.opening(a, tighter), given(built));
});

test("kept programs: an empty program fits every level, and nothing is said", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program());
  const strict = level({ version: 2, allowedBlocks: [], nestingAllowed: false, maxBlocks: 1 });
  assert.deepEqual(kept.opening(a, strict), empty);
});

// The server gives the same limits for the same version, so only a replaced level shows that a
// success is asked before the fit.
test("kept programs: after a success nothing is said, also when the level does not allow the program", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move, move));
  kept.noteSuccess(a, "level-1", 1, program(move, move));
  assert.deepEqual(kept.opening(a, level({ maxBlocks: 1 })), empty);
  assert.deepEqual(kept.opening(a, level()), empty);
});

test("kept programs: a solved program of an older version that no longer fits is dropped, and that is said", () => {
  const { kept } = onLevel();
  kept.keep(a, "level-1", program(move, move));
  kept.noteSuccess(a, "level-1", 1, program(move, move));
  assert.deepEqual(kept.opening(a, level({ version: 2, maxBlocks: 1 })), changedLevel);
});

const source = readFileSync(new URL("./kept-programs.ts", import.meta.url), "utf8");

// What the module may import. Of what lies outside its folder it takes types only.
const imports = ["../app/navigation.ts", "../storage/profiles.ts", "./program.ts"];

// The names by which a browser keeps something, or holds its address and the pages before.
const browserNames =
  /\b(?:localStorage|sessionStorage|indexedDB|caches|cookie|cookieStore|history|location|pushState|replaceState|window|document|navigator|BroadcastChannel|postMessage)\b/g;

function faultsOfSource(text: string): string[] {
  return [
    ...[...text.matchAll(/(?:from|import) *\(?"([^"]+)"/g)]
      .map((found) => String(found[1]))
      .filter((path) => !imports.includes(path))
      .map((path) => `imports ${path}`),
    ...[...text.matchAll(/^import (?!type ).*from "(\.\.\/[^"]+)"/gm)].map(
      (found) => `imports more than types from ${found[1]}`,
    ),
    ...[...text.matchAll(browserNames)].map((found) => `names ${found[0]}`),
  ];
}

test("kept programs: the module names no storage, address or history of the browser", () => {
  assert.deepEqual(faultsOfSource(source), []);
  // The search finds what it looks for.
  for (const line of [
    'localStorage.setItem("kept", text);',
    "sessionStorage.clear();",
    "const opened = indexedDB.open(name);",
    'history.replaceState(kept, "");',
    "location.hash = levelId;",
    "document.cookie = text;",
    'window.addEventListener("storage", follow);',
    'import { profileList } from "../storage/profiles.ts";',
    'import type { Backup } from "../storage/backup.ts";',
    'const guards = await import("../storage/guards.ts");',
  ]) {
    assert.notDeepEqual(faultsOfSource(`${source}\n${line}`), [], line);
  }
});
