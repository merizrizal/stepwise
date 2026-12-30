import assert from "node:assert/strict";
import { test } from "node:test";
import type { LevelState, ListedLevel } from "../api/outcome.ts";
import { FakeClient } from "../app/fakes.ts";
import type { Visit } from "../app/navigation.ts";
import { type AppState, appState, type PageWindow } from "../app/state.ts";
import { pictures, signs } from "../art/index.ts";
import type { Pathway } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import { levelFace, mapView, openSettings, readMapAgain, tapLevel } from "./level-map.ts";

const ids = ["a", "b"].map((one) => one.repeat(32)) as [string, string];
const [a, b] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle];
const level = (state: LevelState, more: Partial<ListedLevel> = {}): ListedLevel => ({
  ...{ id: "some-level", version: 3, position: 7, state, star: false, bestBlocks: null },
  ...more,
});

type MapVisit = Visit & { readonly profile: ProfileHandle };

// The whole app with a replaced browser and the map of a player open.
function openMap(pathway: Pathway = "builder") {
  const clock = new FakeClock();
  const browser = Object.assign(new EventTarget(), {
    localStorage: new FakeStorage({
      "stepwise.profiles": `{"version":1,"profiles":[{"id":"${ids[0]}","mark":1},{"id":"${ids[1]}","mark":2}]}`,
    }),
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  const app: AppState = appState(browser as unknown as PageWindow, fake.client);
  app.listen((change) => change());
  app.screens.open("pathway", a);
  app.place.openMap(pathway);
  return {
    app,
    visit: app.screens.shown() as MapVisit,
    lists: () => fake.names().filter((name) => name === "readLevels").length,
    others: () => fake.names().filter((name) => !["readLevels", "readProfile"].includes(name)),
    // The player and the level ID of each reading of one level.
    levelReads: () =>
      fake.calls.filter(({ name }) => name === "readLevel").map(({ given }) => given.slice(0, 2)),
  };
}

test("level map: each state of the reading shows the levels, a picture with its words, or that it waits", () => {
  const nothing = { isWaiting: false, levels: [], canReadAgain: false };
  assert.deepEqual(mapView({ kind: "reading" }), { ...nothing, isWaiting: true });
  assert.deepEqual(mapView({ kind: "failed" }), {
    ...nothing,
    note: { sign: signs.generalError, text: translations.errors.general },
    canReadAgain: true,
  });
  assert.deepEqual(mapView({ kind: "read", list: { pathway: "explorer", levels: [] } }), {
    ...nothing,
    note: { sign: signs.noLevels, text: translations.pictures.noLevels },
  });
  // Claims nothing.
  assert.deepEqual(mapView({ kind: "nothing" }), { ...nothing, note: { sign: signs.neutral } });

  // The very list of the server, whatever is in it.
  const levels = [level("locked", { position: 4 }), level("solved", { id: "x", position: 1 })];
  const view = mapView({ kind: "read", list: { pathway: "explorer", levels } });
  assert.deepEqual(view, { ...nothing, levels });
  assert.equal(view.levels, levels);
});

test("level map: a level has the picture of its own state, its own place as the number, and a star only when it has one", () => {
  const wanted = {
    solved: [pictures.levelSolved, "Level selesai", "Solved level"],
    current: [pictures.levelCurrent, "Level terbuka", "Open level"],
    locked: [pictures.levelLocked, "Level terkunci", "Locked level"],
  } as const;
  assert.equal(new Set(Object.values(wanted).map(([picture]) => picture)).size, 3);
  for (const state of ["solved", "current", "locked"] as const) {
    const [picture, id, en] = wanted[state];
    for (const position of [1, 7, 15]) {
      const plain = level(state, { position });
      assert.deepEqual(levelFace(plain, "id"), {
        picture,
        star: undefined,
        name: `${id}, ${position}`,
      });
      assert.deepEqual(levelFace({ ...plain, star: true }, "en"), {
        picture,
        star: pictures.star,
        name: `${en}, ${position}, Star`,
      });
    }
  }
  assert.equal(
    levelFace(level("solved", { star: true, bestBlocks: 4 }), "id").name,
    "Level selesai, 7, Bintang",
  );
});

test("level map: a tap on a solved or an open level goes to the play screen with its ID, version, place and pathway", () => {
  for (const state of ["solved", "current"] as const) {
    for (const pathway of ["explorer", "builder"] as const) {
      const { app, visit, lists, others, levelReads } = openMap(pathway);
      tapLevel(app, visit, level(state, { star: true, bestBlocks: 5 }));
      assert.equal(app.screens.shown().screen, "level");
      assert.equal(app.screens.shown().profile, a);
      assert.deepEqual(app.place.level(), { id: "some-level", version: 3, position: 7, pathway });
      assert.equal(app.messages.shown(), undefined);
      assert.equal(lists(), 1);
      // The play screen reads that level, once and for the open player, and nothing else is sent.
      assert.deepEqual(others(), ["readLevel"]);
      assert.deepEqual(levelReads(), [[a, "some-level"]]);
      assert.equal(levelReads()[0]?.[0], a);
    }
  }
});

test("level map: a tap on a locked level opens nothing and is answered with a picture and words, each time", () => {
  const { app, visit, lists, others } = openMap();
  for (const _ of [1, 2]) {
    tapLevel(app, visit, level("locked", { star: true }));
    assert.equal(app.screens.shown(), visit);
    assert.equal(app.place.level(), undefined);
    assert.deepEqual(app.messages.shown(), {
      sign: signs.levelLocked,
      text: translations.map.locked,
    });
  }
  assert.equal(lists(), 1);
  assert.deepEqual(others(), []);
  app.screens.goBack("pathway");
  assert.equal(app.messages.shown(), undefined);
});

test("level map: another try opens the same map anew, once for two taps in one moment", () => {
  const { app, visit, lists } = openMap();
  readMapAgain(app, visit);
  const next = app.screens.shown();
  assert.notEqual(next, visit);
  readMapAgain(app, visit);
  assert.equal(app.screens.shown(), next);
  assert.deepEqual([next.screen, next.profile, app.place.pathway()], ["map", a, "builder"]);
  assert.equal(lists(), 2);
});

test("level map: the settings open for this player and lead back to the same pathway", () => {
  const { app, visit, lists, others } = openMap();
  openSettings(app, visit);
  assert.deepEqual([app.screens.shown().screen, app.screens.shown().profile], ["settings", a]);
  app.screens.goBack("map");
  assert.equal(app.place.pathway(), "builder");
  assert.equal(lists(), 2);
  assert.deepEqual(others(), []);
});

test("level map: a tap that was meant for a map that is gone does nothing", () => {
  const { app, visit, lists } = openMap();
  // Another child has a map now.
  app.screens.open("pathway", b);
  app.place.openMap("explorer");
  const shown = app.screens.shown();
  for (const tap of [
    () => tapLevel(app, visit, level("current")),
    () => tapLevel(app, visit, level("locked")),
    () => readMapAgain(app, visit),
    () => openSettings(app, visit),
  ]) {
    tap();
    assert.equal(app.screens.shown(), shown);
    assert.equal(app.messages.shown(), undefined);
  }
  assert.equal(lists(), 2);
});
