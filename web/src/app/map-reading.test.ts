import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { LevelList, ListedLevel } from "../api/outcome.ts";
import type { Pathway } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { FakeClient } from "./fakes.ts";
import type { MapState } from "./map-reading.ts";
import { type AppState, appState, type PageWindow } from "./state.ts";

const listKey = "stepwise.profiles";
const ids = ["a", "b"].map((one) => one.repeat(32)) as [string, string];
const [a, b] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle];
const stored = `{"version":1,"profiles":[{"id":"${ids[0]}","mark":1,"pathway":"explorer"},{"id":"${ids[1]}","mark":2}]}`;

const level = (position: number, more: Partial<ListedLevel> = {}): ListedLevel => ({
  ...{ id: `level-${position}`, version: 1, position, state: "current", star: false },
  ...{ bestBlocks: null, ...more },
});
const listOf = (pathway: Pathway, ...levels: ListedLevel[]): LevelList => ({ pathway, levels });
const success = (data: LevelList) => ({ kind: "success", data }) as const;
const notKnown = { kind: "not-known" } as const;
const lost = { kind: "lost" } as const;
const reading: MapState = { kind: "reading" };

interface Opened {
  readonly app: AppState;
  readonly fake: FakeClient;
  readonly storage: FakeStorage;
  readonly clock: FakeClock;
  readonly page: EventTarget;
  readonly stop: () => void;
  // Opens the choice of a profile and then the map.
  openMap(profile: ProfileHandle, pathway: Pathway): void;
  // For whom and for which pathway the lists were asked for, in this order.
  asked(): unknown[];
  // Answers the list that was asked for at this place, whatever came before it.
  answer(at: number, outcome: Parameters<FakeClient["answer"]>[1]): Promise<void>;
  // The screen that is shown, and whose it is.
  place(): unknown[];
}

// The whole app with a replaced browser. Only the cards of the start screen are read, and
// they get no answer.
function openApp(): Opened {
  const storage = new FakeStorage({ [listKey]: stored });
  const clock = new FakeClock();
  const page = Object.assign(new EventTarget(), {
    localStorage: storage,
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  const app = appState(page as unknown as PageWindow, fake.client);
  const stop = app.listen((change) => change());
  const readings = () => fake.calls.filter(({ name }) => name === "readLevels");
  return {
    ...{ app, fake, storage, clock, page, stop },
    openMap(profile, pathway) {
      app.screens.open("pathway", profile);
      app.place.openMap(pathway);
    },
    asked: () => readings().map(({ given: [whom, pathway] }) => [whom === a ? "a" : "b", pathway]),
    async answer(at, outcome) {
      readings()[at]?.answer(outcome);
      await nextTurn();
    },
    place() {
      const { screen, profile } = app.screens.shown();
      return [screen, profile && (profile === a ? "a" : "b")];
    },
  };
}

test("map reading: opening the map asks once for the list of that player and pathway, and gives it as it came", async () => {
  const one = openApp();
  one.app.screens.open("pathway", b);
  assert.deepEqual(one.asked(), []);
  // Whoever is told of the new screen finds that it is being read.
  const seen: MapState[] = [];
  one.app.screens.onChange(() => seen.push(one.app.map.state()));
  one.app.place.openMap("builder");
  assert.deepEqual(one.asked(), [["b", "builder"]]);
  assert.deepEqual(seen, [reading]);

  // An order, places, states and stars that no rule of the app could give.
  const list = listOf(
    "builder",
    level(9, { state: "locked", star: true }),
    level(2, { state: "solved", version: 4 }),
    level(5),
  );
  let told = 0;
  one.app.map.onChange(() => {
    told += 1;
  });
  await one.answer(0, success(list));
  const state = one.app.map.state();
  assert.equal(state.kind === "read" && state.list, list);
  assert.equal(one.app.map.state(), state);
  assert.equal(told, 1);
  assert.deepEqual(one.place(), ["map", "b"]);
});

test("map reading: nothing but a new visit of the map asks again, whatever happens and however long it takes", async () => {
  for (const outcome of [success(listOf("explorer", level(1))), lost]) {
    const one = openApp();
    one.openMap(a, "explorer");
    const disturb = async () => {
      one.page.dispatchEvent(Object.assign(new Event("storage"), { key: null }));
      await one.app.actions.run("language", a, async () => {});
      one.app.map.readMap();
      one.clock.pass(3_600_000);
      await nextTurn();
    };
    await disturb();
    await one.answer(0, outcome);
    const state = one.app.map.state();
    assert.equal(state.kind, outcome === lost ? "failed" : "read");
    await disturb();
    assert.equal(one.app.map.state(), state);
    assert.deepEqual(one.asked(), [["a", "explorer"]]);
    assert.deepEqual(
      one.fake.names().filter((name) => name !== "readLevels" && name !== "readProfile"),
      [],
    );
  }
});

test("map reading: every way back to the map reads anew, and begins without the list that was there", async () => {
  const one = openApp();
  one.openMap(a, "explorer");
  await one.answer(0, success(listOf("explorer", level(1))));
  const ways: Record<string, () => void> = {
    "from a level": () => {
      one.app.place.openLevel({ id: "level-1", version: 1, position: 1, pathway: "explorer" });
      one.app.screens.goBack("map");
    },
    "from the settings": () => {
      one.app.screens.open("settings", a);
      one.app.screens.goBack("map");
    },
    "from the choice": () => {
      one.app.screens.goBack("pathway");
      one.app.place.openMap("explorer");
    },
    "out of the page cache": () => {
      one.page.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
      one.page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    },
  };
  let count = 1;
  for (const [name, comeBack] of Object.entries(ways)) {
    const kinds: string[] = [];
    const stop = one.app.screens.onChange(() => kinds.push(one.app.map.state().kind));
    comeBack();
    stop();
    assert.ok(!kinds.includes("read"), name);
    assert.deepEqual(one.app.map.state(), reading, name);
    count += 1;
    assert.equal(one.asked().length, count, name);
    const next = listOf("explorer", level(1, { state: "solved" }), level(count));
    await one.answer(count - 1, success(next));
    const state = one.app.map.state();
    assert.equal(state.kind === "read" && state.list, next, name);
  }
  assert.ok(one.asked().every((asked) => String(asked) === "a,explorer"));
});

test("map reading: the list of another visit is dropped, whether it comes before or after the own one", async () => {
  const own = listOf("builder", level(1));
  const others: Record<string, [ProfileHandle, Pathway]> = {
    "the other pathway": [b, "explorer"],
    "another player": [a, "builder"],
    "the same map before": [b, "builder"],
  };
  for (const [name, [profile, pathway]] of Object.entries(others)) {
    for (const isFirst of [true, false]) {
      for (const outcome of [success(listOf(pathway, level(1), level(2))), lost]) {
        const one = openApp();
        one.openMap(profile, pathway);
        one.openMap(b, "builder");
        if (isFirst) {
          await one.answer(0, outcome);
          assert.deepEqual(one.app.map.state(), reading, name);
        }
        await one.answer(1, success(own));
        const state = one.app.map.state();
        if (!isFirst) {
          await one.answer(0, outcome);
        }
        assert.equal(one.app.map.state(), state, name);
        assert.equal(state.kind === "read" && state.list, own, name);
        assert.deepEqual(one.place(), ["map", "b"], name);
      }
    }
  }
});

test("map reading: a refusal and a lost answer are a failure, and opening the map again is another try", async () => {
  const one = openApp();
  one.openMap(a, "explorer");
  const refusals = [
    lost,
    { kind: "refused", code: "unknown_pathway" },
    { kind: "refused", code: "rate_limited", waitSeconds: 60 },
    { kind: "refused", code: "unknown" },
  ] as const;
  for (const [at, outcome] of refusals.entries()) {
    await one.answer(at, outcome);
    assert.deepEqual(one.app.map.state(), { kind: "failed" });
    assert.deepEqual(one.place(), ["map", "a"]);
    assert.equal(one.app.cards.stateOf(a).kind, "reading");
    one.app.place.openMap("explorer");
    assert.deepEqual(one.app.map.state(), reading);
    assert.equal(one.asked().length, at + 2);
  }
});

test("map reading: a player that the server does not know has a marked card, moves only a child that has it open, and stays stored", async () => {
  const later: Record<string, [(one: Opened) => void, unknown[]]> = {
    "still on the map": [() => {}, ["start", undefined]],
    "on another screen of this player": [
      (one) => one.app.screens.open("settings", a),
      ["start", undefined],
    ],
    "on a newer visit of the map": [(one) => one.openMap(a, "builder"), ["start", undefined]],
    "on the start screen": [(one) => one.app.screens.open("start"), ["start", undefined]],
    "with the map of another player": [(one) => one.openMap(b, "explorer"), ["map", "b"]],
  };
  for (const [name, [move, wanted]] of Object.entries(later)) {
    const one = openApp();
    one.openMap(a, "explorer");
    move(one);
    const { number } = one.app.screens.shown();
    await one.answer(0, notKnown);
    assert.equal(one.app.cards.stateOf(a).kind, "unknown", name);
    assert.notEqual(one.app.cards.stateOf(b).kind, "unknown", name);
    assert.deepEqual(one.place(), wanted, name);
    if (name === "on the start screen" || wanted[1] === "b") {
      assert.equal(one.app.screens.shown().number, number, name);
    }
    if (wanted[1] === "b") {
      assert.deepEqual(one.app.map.state(), reading, name);
    }
    assert.deepEqual(one.storage.content(), { [listKey]: stored }, name);
    assert.deepEqual(one.storage.written, [], name);
  }
});

test("map reading: the pathway is the one that was chosen, also when the stored one is another", async () => {
  const one = openApp();
  one.storage.refusedKeys.add(listKey);
  one.openMap(a, "builder");
  await one.app.list.savePathway(a, "builder");
  assert.deepEqual(one.storage.content(), { [listKey]: stored });
  one.app.screens.open("settings", a);
  one.app.screens.goBack("map");
  assert.deepEqual(one.asked(), [
    ["a", "builder"],
    ["a", "builder"],
  ]);
});

test("map reading: without a pathway, on every other screen and when nobody listens nothing is read", async () => {
  const one = openApp();
  one.app.screens.open("map", a);
  assert.deepEqual(one.app.map.state(), { kind: "nothing" });
  one.app.place.openMap("explorer");
  await one.answer(0, success(listOf("explorer", level(1))));
  for (const screen of ["level", "settings", "deletion", "pathway"] as const) {
    one.app.screens.open(screen, a);
    assert.deepEqual(one.app.map.state(), { kind: "nothing" }, screen);
  }
  one.stop();
  one.app.place.openMap("explorer");
  await nextTurn();
  assert.equal(one.asked().length, 1);
});
