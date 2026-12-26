import assert from "node:assert/strict";
import { test } from "node:test";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { type ProfileScreen, screenNavigation } from "./navigation.ts";
import { type Asker, type ForWhom, ownership, runningActions } from "./ownership.ts";

const a = handleOfId("a".repeat(32));
const b = handleOfId("b".repeat(32));

// The app with one profile open, and what an action remembers that begins there.
function begin(screen: ProfileScreen, profile: ProfileHandle) {
  const app = screenNavigation();
  app.open(screen, profile);
  return { app, asker: { visit: app.shown().number, whom: profile } satisfies Asker };
}

// Work that ends when the test says so.
function controlledWork<T>() {
  const { promise, resolve, reject } = deferred<T>();
  let begun = 0;
  const work = () => {
    begun += 1;
    return promise;
  };
  return { work, resolve, reject, begun: () => begun };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test("an answer belongs to the screen as long as the child has not left it", () => {
  const { app, asker } = begin("settings", a);
  assert.equal(ownership(asker, app.shown()), "same-screen");
});

test("on another screen of the same profile only the profile is the same", () => {
  const { app, asker } = begin("settings", a);
  app.goBack("map");
  assert.equal(ownership(asker, app.shown()), "same-profile");
  app.open("settings", a);
  assert.equal(ownership(asker, app.shown()), "same-profile");
  app.open("code-entry");
  assert.equal(ownership(asker, app.shown()), "same-profile");
});

test("a profile that was left and opened again has not kept the screen", () => {
  const { app, asker } = begin("map", a);
  app.goBack("start");
  app.open("map", a);
  assert.equal(ownership(asker, app.shown()), "same-profile");
});

test("the same screen with another profile is elsewhere", () => {
  const { app, asker } = begin("map", a);
  app.goBack("start");
  assert.equal(ownership(asker, app.shown()), "elsewhere");
  app.open("map", b);
  assert.equal(ownership(asker, app.shown()), "elsewhere");
});

test("the reading of a card belongs to the start screen, then to its open profile", () => {
  const app = screenNavigation();
  const visit = app.shown().number;
  const cards = [a, b].map((whom): Asker => ({ visit, whom }));
  const answers = () => cards.map((asker) => ownership(asker, app.shown()));
  assert.deepEqual(answers(), ["same-screen", "same-screen"]);
  app.open("pathway", b);
  assert.deepEqual(answers(), ["elsewhere", "same-profile"]);
  app.goBack("start");
  assert.deepEqual(answers(), ["elsewhere", "elsewhere"]);
});

test("a creation or a recovery that was left is elsewhere, also without an open profile", () => {
  const app = screenNavigation();
  const creation: Asker = { visit: app.shown().number, whom: "new-profile" };
  assert.equal(ownership(creation, app.shown()), "same-screen");
  app.open("code-entry");
  assert.equal(ownership(creation, app.shown()), "elsewhere");
  app.goBack("start");
  assert.equal(ownership(creation, app.shown()), "elsewhere");

  const settings = begin("settings", a).app;
  settings.open("code-entry");
  const recovery: Asker = { visit: settings.shown().number, whom: "new-profile" };
  assert.equal(ownership(recovery, settings.shown()), "same-screen");
  settings.goBack("settings");
  assert.equal(ownership(recovery, settings.shown()), "elsewhere");
});

test("an action for nobody cannot be described", () => {
  // @ts-expect-error No profile would be equal to the start screen.
  const nobody: Asker = { visit: 1, whom: undefined };
  assert.equal(nobody.whom, undefined);
});

test("an action that runs does not start again, however often it is asked for", async () => {
  const actions = runningActions<"creation">();
  const one = controlledWork<string>();
  const results = Array.from({ length: 5 }, () => actions.run("creation", "new-profile", one.work));
  assert.equal(one.begun(), 1);
  one.resolve("made");
  const refused = { ran: false };
  assert.deepEqual(await Promise.all(results), [
    { ran: true, value: "made" },
    refused,
    refused,
    refused,
    refused,
  ]);
});

test("a running action stops no other profile and no other action", async () => {
  const actions = runningActions<"save" | "deletion">();
  const one = controlledWork<string>();
  const first = actions.run("save", a, one.work);
  const others: ["save" | "deletion", ForWhom][] = [
    ["save", b],
    ["save", "new-profile"],
    ["deletion", a],
  ];
  for (const [action, whom] of others) {
    assert.equal(actions.isRunning(action, whom), false);
    assert.deepEqual(await actions.run(action, whom, async () => "done"), {
      ran: true,
      value: "done",
    });
  }
  // The end of the others has not ended this one.
  assert.equal(actions.isRunning("save", a), true);
  assert.deepEqual(await actions.run("save", a, one.work), { ran: false });
  one.resolve("late");
  assert.deepEqual(await first, { ran: true, value: "late" });
  assert.equal(one.begun(), 1);
});

test("an action runs from its start to its end, and can then start again", async () => {
  const actions = runningActions<"save">();
  const one = controlledWork<number>();
  assert.equal(actions.isRunning("save", a), false);
  const first = actions.run("save", a, one.work);
  assert.equal(actions.isRunning("save", a), true);
  one.resolve(1);
  // At once after the result, as a choice that waited for the end needs it.
  const again = first.then(() => actions.run("save", a, async () => 2));
  assert.deepEqual(await first, { ran: true, value: 1 });
  assert.deepEqual(await again, { ran: true, value: 2 });
  assert.equal(actions.isRunning("save", a), false);
});

test("an error ends an action and reaches its caller", async () => {
  const actions = runningActions<"save">();
  const one = controlledWork<never>();
  const first = actions.run("save", a, one.work);
  const fault = new Error("made up");
  one.reject(fault);
  await assert.rejects(first, fault);
  assert.equal(actions.isRunning("save", a), false);

  const atOnce = actions.run("save", a, () => {
    throw fault;
  });
  await assert.rejects(atOnce, fault);
  assert.equal(actions.isRunning("save", a), false);
  assert.deepEqual(await actions.run("save", a, async () => 1), { ran: true, value: 1 });
});

test("an action goes on when the child leaves its screen, and still cannot start twice", async () => {
  const { app, asker } = begin("settings", a);
  const actions = runningActions<"save">();
  const one = controlledWork<string>();
  const first = actions.run("save", a, one.work);
  app.goBack("start");
  app.open("settings", a);
  assert.equal(actions.isRunning("save", a), true);
  assert.deepEqual(await actions.run("save", a, one.work), { ran: false });
  one.resolve("late");
  assert.deepEqual(await first, { ran: true, value: "late" });
  assert.equal(ownership(asker, app.shown()), "same-profile");
});

test("whoever listens to the actions is told at the start and at the end, and not of a refusal", async () => {
  const actions = runningActions<"save">();
  const told: boolean[] = [];
  const stop = actions.onChange(() => told.push(actions.isRunning("save", a)));
  actions.onChange(() => {
    throw new Error();
  });
  const one = controlledWork<string>();
  const first = actions.run("save", a, one.work);
  assert.deepEqual(told, [true]);
  await actions.run("save", a, one.work);
  assert.deepEqual(told, [true]);
  one.resolve("done");
  assert.deepEqual(await first, { ran: true, value: "done" });
  assert.deepEqual(told, [true, false]);
  stop();
  await actions.run("save", a, async () => "again");
  assert.deepEqual(told, [true, false]);
});
