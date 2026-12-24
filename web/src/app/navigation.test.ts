import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { FakeClock, FakeLocks } from "../storage/fakes.ts";
import { addLockName, underAddLock } from "../storage/locks.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import {
  listenerSet,
  type ProfileScreen,
  type ScreenName,
  type ScreenNavigation,
  type ScreenRules,
  screenNames,
  screenNavigation,
  screens,
  type Visit,
  waysBack,
} from "./navigation.ts";

const a = handleOfId("a".repeat(32));
const b = handleOfId("b".repeat(32));

type Place = Pick<Visit, "screen" | "profile">;

const isOfProfile = (screen: ScreenName): screen is ProfileScreen =>
  screens[screen].profile === "needed";

// Every screen in every state in which it can be shown.
const places: readonly Place[] = screenNames.flatMap((screen) => {
  const rule: ScreenRules["profile"] = screens[screen].profile;
  return [
    ...(rule === "none" ? [] : [{ screen, profile: a }]),
    ...(rule === "needed" ? [] : [{ screen, profile: undefined }]),
  ];
});

// Brings the app to a place as the child would get there.
function visitTo({ screen, profile }: Place): ScreenNavigation {
  const app = screenNavigation();
  if (profile !== undefined) {
    app.open("settings", profile);
  }
  if (!isOfProfile(screen)) {
    app.open(screen);
  } else if (profile !== undefined) {
    app.open(screen, profile);
  }
  assert.equal(app.shown().screen, screen);
  assert.equal(app.shown().profile, profile);
  return app;
}

type Ways = (place: Place) => readonly ScreenName[];

// The highest number of steps to the start screen, whichever ways back are taken.
function stepsToStart(place: Place, ways: Ways, passed: readonly ScreenName[] = []): number {
  const { screen, profile } = place;
  if (screen === "start") {
    return 0;
  }
  const back = ways(place);
  assert.ok(back.length > 0, `${screen} has no way back`);
  assert.ok(!passed.includes(screen), `${screen} is in a circle`);
  const steps = back.map((next) =>
    stepsToStart({ screen: next, profile }, ways, [...passed, screen]),
  );
  return 1 + Math.max(...steps);
}

test("all 16 screens of the shell are listed once, each with its rules", () => {
  const listed = [
    "card-removal",
    "code",
    "code-entry",
    "damaged-data",
    "deletion",
    "full-browser",
    "general-error",
    "level",
    "map",
    "newer-data",
    "no-storage",
    "not-saved",
    "pathway",
    "settings",
    "show-code",
    "start",
  ];
  assert.deepEqual([...screenNames].sort(), listed);
  assert.deepEqual(Object.keys(screens).sort(), listed);
});

test("a screen name without an entry is a type error", () => {
  const { map: _, ...others } = screens;
  // @ts-expect-error The map is missing.
  const incomplete: Record<ScreenName, ScreenRules> = others;
  assert.ok(!("map" in incomplete));
});

test("every screen leads back to the start screen in a few steps, on every way", (t) => {
  for (const place of places) {
    const steps = stepsToStart(place, waysBack);
    assert.ok(steps <= 4, `${place.screen}: ${steps} steps`);
  }
  t.diagnostic(`screens: ${screenNames.length}, with and without a profile: ${places.length}`);
});

test("a screen without a way back and a circle are found", () => {
  const without: Ways = (place) => (place.screen === "level" ? [] : waysBack(place));
  assert.throws(() => stepsToStart({ screen: "level", profile: a }, without), /no way back/);
  const circle: Ways = (place) => (place.screen === "map" ? ["settings"] : waysBack(place));
  assert.throws(() => stepsToStart({ screen: "deletion", profile: a }, circle), /in a circle/);
});

test("the pathway choice, the map and settings lead to the start screen in one step", () => {
  for (const screen of ["pathway", "map", "settings"] as const) {
    const app = visitTo({ screen, profile: a });
    app.goBack("start");
    assert.equal(app.shown().screen, "start", screen);
    assert.equal(app.shown().profile, undefined, screen);
  }
});

test("each screen has its ways back, the usual one first", () => {
  const expected: Record<ScreenName, readonly ScreenName[]> = {
    start: [],
    "card-removal": ["start"],
    "full-browser": ["start"],
    "no-storage": ["start"],
    "newer-data": ["start"],
    "damaged-data": ["start"],
    "not-saved": ["start"],
    pathway: ["start"],
    map: ["pathway", "start"],
    level: ["map"],
    settings: ["map", "start"],
    "show-code": ["settings"],
    code: ["settings"],
    deletion: ["settings"],
    "code-entry": ["settings", "start"],
    "general-error": ["start"],
  };
  for (const screen of screenNames) {
    const profile = screen === "start" ? undefined : a;
    assert.deepEqual(waysBack({ screen, profile }), expected[screen], screen);
  }
});

test("each way back is taken in one step and keeps the profile of its screen", () => {
  for (const place of places) {
    for (const to of waysBack(place)) {
      const app = visitTo(place);
      app.goBack(to);
      assert.equal(app.shown().screen, to);
      assert.equal(app.shown().profile, to === "start" ? undefined : place.profile);
    }
  }
});

test("code entry leads back to where it was opened, also after an explanation", () => {
  const fromStart = screenNavigation();
  fromStart.open("code-entry");
  assert.deepEqual(waysBack(fromStart.shown()), ["start"]);

  const fromSettings = visitTo({ screen: "settings", profile: b });
  fromSettings.open("code-entry");
  assert.equal(waysBack(fromSettings.shown())[0], "settings");

  for (const [app, back] of [
    [fromStart, "start"],
    [fromSettings, "settings"],
  ] as const) {
    app.open("newer-data");
    app.open("code-entry");
    const [first] = waysBack(app.shown());
    assert.equal(first, back);
    app.goBack(back);
    assert.equal(app.shown().screen, back);
  }
  assert.equal(fromSettings.shown().profile, b);
});

test("a way back is only the name of a screen, so no action can hang on it", () => {
  for (const rules of Object.values(screens)) {
    assert.deepEqual(Object.keys(rules).sort(), ["back", "profile"]);
    for (const name of rules.back) {
      assert.ok(screenNames.includes(name));
    }
  }
  const imports = readFileSync(new URL("navigation.ts", import.meta.url), "utf8").match(
    /^import .*/gm,
  );
  assert.deepEqual(imports, ['import type { ProfileHandle } from "../storage/profiles.ts";']);
});

test("a name that is no way back changes nothing", () => {
  const app = visitTo({ screen: "deletion", profile: a });
  app.goBack("settings");
  const visit = app.shown();
  app.goBack("settings");
  app.goBack("level");
  assert.equal(app.shown(), visit);
  const entry = visitTo({ screen: "code-entry", profile: undefined });
  entry.goBack("settings");
  assert.equal(entry.shown().screen, "code-entry");
});

test("the app begins with the start screen and no profile", () => {
  const { number, screen, profile, leaving } = screenNavigation().shown();
  assert.deepEqual({ number, screen, profile }, { number: 1, screen: "start", profile: undefined });
  assert.equal(leaving.aborted, false);
});

test("a screen of a profile cannot be opened without one", () => {
  // Not called: the types are the proof.
  const wrong = (app: ScreenNavigation, handle: ProfileHandle) => {
    // @ts-expect-error The map belongs to a profile.
    app.open("map");
    // @ts-expect-error No profile is open on the start screen.
    app.open("start", handle);
    // @ts-expect-error Another screen than the listed ones.
    app.open("somewhere");
  };
  assert.equal(typeof wrong, "function");
  const visit = visitTo({ screen: "map", profile: a }).shown();
  if (visit.screen !== "map") {
    assert.fail();
  }
  // By type there is a profile here.
  const open: ProfileHandle = visit.profile;
  assert.equal(open, a);
});

test("the start screen ends that a profile is open, and an explanation does not", () => {
  const app = visitTo({ screen: "settings", profile: a });
  for (const screen of ["full-browser", "no-storage", "newer-data", "general-error"] as const) {
    app.open(screen);
    assert.equal(app.shown().profile, a, screen);
  }
  app.open("start");
  assert.equal(app.shown().profile, undefined);
  app.open("full-browser");
  assert.equal(app.shown().profile, undefined);
});

test("another profile takes the place of the one that was open", () => {
  const app = visitTo({ screen: "code-entry", profile: a });
  app.open("pathway", b);
  assert.equal(app.shown().profile, b);
});

test("every change gives a new visit number, also to the same screen", () => {
  const app = screenNavigation();
  const numbers = [app.shown().number];
  const steps: (() => void)[] = [
    () => app.open("start"),
    () => app.open("map", a),
    () => app.open("map", a),
    () => app.open("map", b),
    () => app.goBack("start"),
    () => app.open("map", a),
  ];
  for (const step of steps) {
    step();
    numbers.push(app.shown().number);
  }
  assert.equal(new Set(numbers).size, steps.length + 1);
});

test("the shown visit stays the same object until the next change", () => {
  const app = screenNavigation();
  const visit = app.shown();
  assert.equal(app.shown(), visit);
  app.open("start");
  assert.notEqual(app.shown(), visit);
});

test("a visit ends with every change, and the new one has begun by then", () => {
  const app = screenNavigation();
  for (const step of [
    () => app.open("start"),
    () => app.open("map", a),
    () => app.goBack("pathway"),
  ]) {
    const { leaving, number } = app.shown();
    let shownAtTheEnd = number;
    leaving.addEventListener("abort", () => {
      shownAtTheEnd = app.shown().number;
    });
    assert.equal(leaving.aborted, false);
    step();
    assert.equal(leaving.aborted, true);
    assert.equal(shownAtTheEnd, app.shown().number);
    assert.notEqual(shownAtTheEnd, number);
    assert.equal(app.shown().leaving.aborted, false);
  }
});

test("a wait for the add lock ends when the child leaves, and its work never runs", async () => {
  const locks = new FakeLocks();
  const release = locks.hold(addLockName);
  const app = screenNavigation();
  const { leaving } = app.shown();
  let begun = 0;
  const wait = underAddLock({ locks, clock: new FakeClock() }, leaving, async () => {
    begun += 1;
  });
  app.open("code-entry");
  assert.deepEqual(await wait, { ran: false, reason: "left" });
  assert.equal(getEventListeners(leaving, "abort").length, 0);
  release();
  const next = await underAddLock(
    { locks, clock: new FakeClock() },
    app.shown().leaving,
    async () => "next",
  );
  assert.deepEqual(next, { ran: true, value: "next" });
  assert.equal(begun, 0);
});

test("whoever listens to the screen is told after each change and never without one", () => {
  const app = screenNavigation();
  const told: ScreenName[] = [];
  const stop = app.onChange(() => told.push(app.shown().screen));
  app.open("code-entry");
  app.goBack("map");
  app.goBack("start");
  stop();
  app.open("no-storage");
  assert.deepEqual(told, ["code-entry", "start"]);
});

test("a listener that throws or goes stops no other one", () => {
  const listeners = listenerSet();
  const told: string[] = [];
  const twice = () => told.push("twice");
  listeners.add(() => {
    throw new Error();
  });
  listeners.add(() => stopLast());
  const stopFirst = listeners.add(twice);
  listeners.add(twice);
  const stopLast = listeners.add(() => told.push("last"));
  listeners.tell();
  assert.deepEqual(told, ["twice", "twice"]);
  stopFirst();
  listeners.tell();
  assert.deepEqual(told, ["twice", "twice", "twice"]);
});

// The browser's own list of pages and its address, by every name that changes them.
const pageAddress =
  /\b(?:history|location|pushState|replaceState|popstate|hashchange)\b|\bnavigation\.(?!ts\b)/;

test("the screens change neither the address nor the browser's list of pages", (t) => {
  const folder = new URL("./", import.meta.url);
  const files = readdirSync(folder).filter(
    (name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"),
  );
  assert.ok(files.includes("navigation.ts") && files.includes("ownership.ts"));
  for (const name of files) {
    assert.doesNotMatch(readFileSync(new URL(name, folder), "utf8"), pageAddress, name);
  }
  for (const line of [
    'history.pushState(null, "", "/map")',
    'window.location.hash = "map"',
    'window.navigation.navigate("/map")',
  ]) {
    assert.match(line, pageAddress);
  }
  t.diagnostic(`files read: ${files.length}`);
});
