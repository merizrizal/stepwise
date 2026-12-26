import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardState, Looks } from "../app/cards.ts";
import { type OtherScreen, type ProfileScreen, screenNavigation } from "../app/navigation.ts";
import type { RemovingEnd, RemovingResult } from "../app/removing.ts";
import type { AppState, Message } from "../app/state.ts";
import { avatarPictures, neutralPicture, pictures, signs } from "../art/index.ts";
import { languages } from "../keys.ts";
import { handleOfId } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import {
  cardFace,
  cardName,
  confirmRemoval,
  isRemoving,
  removalQuestion,
  removeAgain,
  removeAgainName,
  tapCard,
} from "./picker.ts";

const profile = handleOfId("a".repeat(32));
const sunnyFox: Looks = { nickname: "sunny", avatar: "fox" };
const { cards: words } = translations;

const states = {
  first: { kind: "reading" },
  again: { kind: "reading", looks: sunnyFox },
  known: { kind: "known", looks: sunnyFox },
  "not-readable": { kind: "not-readable" },
  unknown: { kind: "unknown" },
  "not-removed": { kind: "not-removed" },
} as const satisfies Record<string, CardState>;
type StateName = keyof typeof states;
const names = Object.keys(states) as StateName[];

test("picker: each state of a card has its picture, its words and its name, always with the cue", () => {
  const cases: [StateName, Looks | undefined, string, string, string][] = [
    ["first", undefined, pictures.waiting, "Gambar, Pemain, Tanda 3", "Picture, Player, Sign 3"],
    ["again", sunnyFox, avatarPictures.fox, "Rubah, Cerah, Tanda 3", "Fox, Sunny, Sign 3"],
    ["known", sunnyFox, avatarPictures.fox, "Rubah, Cerah, Tanda 3", "Fox, Sunny, Sign 3"],
    // Neutral, although the looks are known from an earlier reading (WR-P4).
    [
      "not-readable",
      sunnyFox,
      neutralPicture,
      "Gambar, Pemain, Tanda 3, Belum bisa ditampilkan, Coba lagi",
      "Picture, Player, Sign 3, Cannot be shown right now, Try again",
    ],
    [
      "unknown",
      sunnyFox,
      avatarPictures.fox,
      "Rubah, Cerah, Tanda 3, Pemain tidak ditemukan, Singkirkan kartu",
      "Fox, Sunny, Sign 3, Player not found, Take the card away",
    ],
    [
      "unknown",
      undefined,
      neutralPicture,
      "Gambar, Pemain, Tanda 3, Pemain tidak ditemukan, Singkirkan kartu",
      "Picture, Player, Sign 3, Player not found, Take the card away",
    ],
    [
      "not-removed",
      undefined,
      neutralPicture,
      "Gambar, Pemain, Tanda 3, Pemain sudah dihapus, tetapi kartunya masih di sini, Singkirkan kartu",
      "Picture, Player, Sign 3, The player is deleted, but the card is still here, Take the card away",
    ],
  ];
  for (const [state, lastLooks, picture, id, en] of cases) {
    const face = cardFace(states[state], lastLooks);
    assert.equal(face.picture, picture, state);
    assert.equal(cardName(face, 3, "id"), id);
    assert.equal(cardName(face, 3, "en"), en);
    assert.equal(face.isReadAgain, state === "again", state);
    assert.equal(face.canRemoveAgain, state === "not-removed", state);
  }
  assert.deepEqual([...new Set(cases.map(([state]) => state))], names);
});

test("picker: what is the matter with a card has signs of its own, and the last one says what a tap does", () => {
  const signsOf = (state: StateName) => {
    const { note } = cardFace(states[state], undefined);
    return note && [note.sign, note.action];
  };
  assert.deepEqual(names.map(signsOf), [
    undefined,
    undefined,
    undefined,
    [undefined, signs.tryAgain],
    [signs.notFound, signs.removeCard],
    [signs.notRemoved, signs.removeCard],
  ]);
});

test("picker: a key that this app does not know gives the neutral word and picture", () => {
  const looks = { nickname: "zebra", avatar: "constructor" };
  const face = cardFace({ kind: "known", looks }, looks);
  assert.equal(face.picture, neutralPicture);
  assert.equal(cardName(face, 1, "id"), "Gambar, Pemain, Tanda 1");
});

test("picker: the other try beside a card says whose card it is", () => {
  const face = cardFace(states["not-removed"], sunnyFox);
  assert.equal(removeAgainName(face, 2, "id"), "Coba lagi, Rubah, Cerah, Tanda 2");
  assert.equal(removeAgainName(face, 2, "en"), "Try again, Fox, Sunny, Sign 2");
});

test("picker: a tap on a card opens it, reads it again or only asks, and never takes it away", () => {
  const wanted: Record<StateName, string> = {
    first: "open",
    again: "open",
    known: "open",
    "not-readable": "readAgain",
    unknown: "question",
    "not-removed": "question",
  };
  for (const name of names) {
    const done: string[] = [];
    const screens = screenNavigation();
    const note = (what: string) => (given: unknown) => {
      assert.equal(given, profile);
      done.push(what);
    };
    // The rest of the cards, and all of the removing, would be an error here.
    const cards = {
      stateOf: () => states[name],
      open: async (given: unknown) => note("open")(given),
      readAgain: note("readAgain"),
    } as Pick<AppState["cards"], "stateOf" | "open" | "readAgain"> as AppState["cards"];
    tapCard({ cards, screens }, profile);
    const { screen, profile: asked } = screens.shown();
    if (screen === "card-removal") {
      assert.equal(asked, profile);
      done.push("question");
    }
    assert.deepEqual(done, [wanted[name]], name);
  }
});

test("picker: only a marked card has a question, and a profile that exists has none", () => {
  assert.deepEqual(
    names.map((name) => removalQuestion(states[name])),
    [
      undefined,
      undefined,
      undefined,
      undefined,
      { sign: signs.notFound, text: words.removeUnknown },
      { sign: signs.notRemoved, text: words.removeDeleted },
    ],
  );
});

test("picker: no text about a card sounds like a lock, names the device or gives a technical reason", () => {
  const forbidden =
    /kunci|sandi|rahasia|izin|perangkat|peramban|server|\bdata\b|lock|password|secret|allow|device|browser|\bID\b/i;
  const texts = [...Object.values(words), signs.notFound.name, signs.removeCard.name];
  for (const text of texts) {
    for (const language of languages) {
      assert.doesNotMatch(text[language], forbidden);
    }
  }
  assert.match("Pemain terkunci", forbidden);
  assert.match("Remove from this device", forbidden);
});

interface Opened {
  readonly app: Pick<AppState, "messages" | "removing" | "screens">;
  readonly told: (Message | "none")[];
  readonly begun: string[];
  end(end: RemovingEnd): void;
}

// The screens are the real ones. The removal ends when the test says so.
function open(): Opened {
  const screens = screenNavigation();
  const told: Opened["told"] = [];
  const begun: string[] = [];
  const ends: ((end: RemovingEnd) => void)[] = [];
  const never = () => assert.fail("not a part of the picker");
  const begin = (what: string) => {
    begun.push(what);
    return new Promise<RemovingEnd>((resolve) => ends.push(resolve));
  };
  return {
    app: {
      screens,
      messages: {
        show(visit, message) {
          assert.equal(visit, screens.shown());
          told.push(message);
        },
        hide: () => void told.push("none"),
        shown: never,
        onChange: never,
      },
      removing: {
        confirmDeletion: never,
        confirmCardRemoval: () => begin("the question"),
        removeAgain(given) {
          assert.equal(given, profile);
          return begin("another try");
        },
      },
    },
    told,
    begun,
    end: (end) => ends.shift()?.(end),
  };
}

const stillThere: Message = { sign: signs.notRemoved, text: words.notRemoved };

test("picker: each end of a removal says something, opens a screen or needs nothing", async () => {
  type Shown = { message?: Message; screen?: OtherScreen };
  const wanted: [RemovingResult, question: Shown, again: Shown][] = [
    [{ kind: "removed" }, {}, {}],
    [{ kind: "not-begun", reason: "running" }, {}, {}],
    [{ kind: "not-begun", reason: "no-question" }, {}, {}],
    // The question has no sense any more, so the child does not stay on it.
    [{ kind: "not-begun", reason: "not-marked" }, { screen: "start" }, {}],
    [
      { kind: "not-begun", reason: "newer-data" },
      { screen: "newer-data" },
      { screen: "newer-data" },
    ],
    [{ kind: "not-removed", reason: "failed" }, { message: stillThere }, { message: stillThere }],
    [
      { kind: "not-removed", reason: "newer-data" },
      { screen: "newer-data" },
      { screen: "newer-data" },
    ],
  ];
  for (const [result, onQuestion, onStart] of wanted) {
    for (const from of ["card-removal", "start"] as const) {
      const name = `${from}: ${JSON.stringify(result)}`;
      const one = open();
      if (from !== "start") {
        one.app.screens.open(from satisfies ProfileScreen, profile);
      }
      const before = one.app.screens.shown();
      const done = from === "start" ? removeAgain(one.app, profile) : confirmRemoval(one.app);
      one.end({ result, here: true });
      await done;
      const { message, screen } = from === "start" ? onStart : onQuestion;
      assert.deepEqual(one.told, message === undefined ? ["none"] : ["none", message], name);
      const visit = one.app.screens.shown();
      assert.equal(visit.screen, screen ?? from, name);
      assert.equal(visit === before, screen === undefined, name);
      assert.deepEqual(one.begun, [from === "start" ? "another try" : "the question"], name);
    }
  }
});

test("picker: the end of a removal that the child has left shows and opens nothing", async () => {
  for (const result of [
    { kind: "not-begun", reason: "newer-data" },
    { kind: "not-begun", reason: "not-marked" },
    { kind: "not-removed", reason: "failed" },
  ] as const) {
    const one = open();
    one.app.screens.open("card-removal", profile);
    const done = confirmRemoval(one.app);
    one.app.screens.open("code-entry");
    one.end({ result, here: false });
    await done;
    assert.deepEqual(one.told, ["none"]);
    assert.equal(one.app.screens.shown().screen, "code-entry");
  }
});

test("picker: a card and its question rest while its own removal runs", () => {
  const asked: unknown[] = [];
  const actions = {
    isRunning: (...given: unknown[]) => asked.push(given) === 1,
  } as Pick<AppState["actions"], "isRunning"> as AppState["actions"];
  assert.equal(isRemoving({ actions }, profile), true);
  assert.equal(isRemoving({ actions }, profile), false);
  assert.deepEqual(asked, [
    ["removing", profile],
    ["removing", profile],
  ]);
});
