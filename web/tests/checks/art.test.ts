// Compares the pictures with the index, the key lists and the names, and reads what each
// SVG file holds (ADR 0004 §3.3, §3.9). The tables at the end say what each picture is for.
//
// Not seen here, so a person looks at the pictures: whether a drawing says what it is for,
// and whether two drawings can be told apart when they are small or grey.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { LevelState } from "../../src/api/outcome.ts";
import type { NotSentReason } from "../../src/app/adding.ts";
import type { CardState } from "../../src/app/cards.ts";
import { type ScreenName, screenNames, screens } from "../../src/app/navigation.ts";
import type { CodeNotice } from "../../src/app/recovery-code.ts";
import type { RemovingResult } from "../../src/app/removing.ts";
import {
  avatarPicture,
  avatarPictures,
  characterPictures,
  cueOf,
  groundPictures,
  levelRefusalPictures,
  levelRefusalSigns,
  neutralPicture,
  pathwayPictures,
  pictures,
} from "../../src/art/index.ts";
import { type AvatarKey, avatarKeys, languages, type Pathway, pathways } from "../../src/keys.ts";
import {
  type ErrorText,
  type LevelRefusalPictureName,
  type LevelRefusalText,
  type PictureName,
  translations,
} from "../../src/translations.ts";

const art = new URL("../../src/art/", import.meta.url);
// The page icon belongs to index.html and is not in the index.
const pageIcon = "icon.svg";
const indexFile = "index.ts";

// Every file below src/art/ but the index and the page icon.
function readFiles(): Map<string, string> {
  const paths = readdirSync(art, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(fileURLToPath(art), `${entry.parentPath}/${entry.name}`))
    .filter((path) => path !== indexFile && path !== pageIcon);
  return new Map(paths.sort().map((path) => [path, readFileSync(new URL(path, art), "utf8")]));
}

const files = readFiles();
const pathOf = (address: string) => relative(fileURLToPath(art), fileURLToPath(address));
const fileName = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const dottedCues = [1, 2, 3, 4, 5, 6];

// The file that belongs to each picture, and the address that the index gives for it.
const wanted: [path: string, address: string][] = [
  ...Object.entries(avatarPictures).map(([key, address]): [string, string] => [
    `avatars/${key}.svg`,
    address,
  ]),
  ...Object.entries(pathwayPictures).map(([key, address]): [string, string] => [
    `pathways/${key}.svg`,
    address,
  ]),
  ...Object.entries({ ...pictures, ...levelRefusalPictures }).map(
    ([name, address]): [string, string] => [`pictures/${fileName(name)}.svg`, address],
  ),
  ...dottedCues.map((mark): [string, string] => [`cues/${mark}.svg`, cueOf(mark).picture]),
  ...Object.entries(groundPictures).map(([ground, address]): [string, string] => [
    `board/${ground}.svg`,
    address,
  ]),
  ...Object.entries(characterPictures).map(([direction, address]): [string, string] => [
    `board/character-${direction}.svg`,
    address,
  ]),
  ["neutral.svg", neutralPicture],
];

function compareFiles(existing: Iterable<string>, index: typeof wanted): string[] {
  const there = new Set(existing);
  const used = new Set(index.map(([, address]) => pathOf(address)));
  return [
    ...index
      .filter(([path, address]) => pathOf(address) !== path)
      .map(([path, address]) => `${path}: the index names ${pathOf(address)}`),
    ...[...used].filter((path) => !there.has(path)).map((path) => `no file: ${path}`),
    ...[...there].filter((path) => !used.has(path)).map((path) => `not in the index: ${path}`),
  ];
}

test("art: every picture of the index has its file, and there is none too many", (t) => {
  assert.deepEqual(compareFiles(files.keys(), wanted), []);
  assert.equal(files.size, wanted.length);
  const count = (directory: string) =>
    [...files.keys()].filter((path) => path.startsWith(directory)).length;
  assert.equal(count("avatars/"), 16);
  assert.equal(count("pathways/"), 2);
  assert.equal(count("cues/"), 6);
  assert.equal(count("board/"), 8);
  const size = [...files.values()].reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  t.diagnostic(
    `pictures: ${files.size}; avatars 16, pathways 2, dotted cues 6, neutral 1, board 8, others ${count("pictures/")}; ${size} bytes`,
  );
});

test("art: a missing file, one too many and a wrong address are found", () => {
  const paths = [...files.keys()];
  const fox = "avatars/fox.svg";
  assert.deepEqual(
    compareFiles(
      paths.filter((path) => path !== fox),
      wanted,
    ),
    [`no file: ${fox}`],
  );
  for (const more of ["avatars/zebra.svg", "pictures/play.png", "old/fox.svg"]) {
    assert.deepEqual(compareFiles([...paths, more], wanted), [`not in the index: ${more}`]);
  }
  const withFox = (address: string) =>
    wanted.map((one): [string, string] =>
      one[0] === fox ? [fox, new URL(address, art).href] : one,
    );
  assert.deepEqual(compareFiles(paths, withFox("avatars/fix.svg")), [
    `${fox}: the index names avatars/fix.svg`,
    "no file: avatars/fix.svg",
    `not in the index: ${fox}`,
  ]);
  assert.deepEqual(compareFiles(paths, withFox("avatars/owl.svg")), [
    `${fox}: the index names avatars/owl.svg`,
    `not in the index: ${fox}`,
  ]);
});

// The build replaces an address only when it stands there in full.
function addressesNotInFull(source: string): number {
  const all = source.match(/\bURL\b|import\.meta/g)?.length ?? 0;
  const inFull = source.match(/new URL\("\.\/[a-z0-9/-]+\.svg", import\.meta\.url\)\.href/g);
  return all - 2 * (inFull?.length ?? 0);
}

test("art: every address of the index is written out in full", () => {
  const source = readFileSync(new URL(indexFile, art), "utf8");
  assert.equal(addressesNotInFull(source), 0);
  assert.equal(source.match(/new URL\(/g)?.length, wanted.length);
  for (const line of [
    'new URL("./avatars/" + key, import.meta.url).href;',
    "new URL(`./avatars/$" + "{key}.svg`, import.meta.url).href;",
    "const base = import.meta.url;",
  ]) {
    assert.notEqual(addressesNotInFull(`${source}\n${line}`), 0, line);
  }
});

test("art: every avatar key of the server has a file", () => {
  const source = readFileSync(new URL("../../../internal/store/keys.go", import.meta.url), "utf8");
  const list = /^var avatarKeys = \[\]string\{([^}]*)\}/m.exec(source)?.[1] ?? "";
  const keys = [...list.replace(/\/\/.*$/gm, "").matchAll(/"([a-z]+)"/g)].map(([, key]) => key);
  assert.equal(keys.length, 16);
  assert.deepEqual(
    keys.map((key) => `avatars/${key}.svg`).sort(),
    [...files.keys()].filter((path) => path.startsWith("avatars/")),
  );
});

test("art: a key without a picture is a type error", () => {
  // Each whole list is complete by its own type.
  const complete: [
    Record<AvatarKey, string>,
    Record<Pathway, string>,
    Record<PictureName, string>,
    Record<LevelRefusalPictureName, string>,
  ] = [avatarPictures, pathwayPictures, pictures, levelRefusalPictures];
  assert.equal(complete.length, 4);

  const { fox: _, ...otherAvatars } = avatarPictures;
  // @ts-expect-error The fox is missing.
  const avatars: Record<AvatarKey, string> = otherAvatars;
  const { builder: __, ...otherPathways } = pathwayPictures;
  // @ts-expect-error The builder is missing.
  const bothPathways: Record<Pathway, string> = otherPathways;
  const { play: ___, ...otherPictures } = pictures;
  // @ts-expect-error The picture for playing is missing.
  const all: Record<PictureName, string> = otherPictures;
  const { levelGone: ____, ...otherRefusals } = levelRefusalPictures;
  // @ts-expect-error The picture for a level that is gone is missing.
  const refusals: Record<LevelRefusalPictureName, string> = otherRefusals;
  assert.ok(!("fox" in avatars || "builder" in bothPathways || "play" in all));
  assert.ok(!("levelGone" in refusals));
});

test("art: a known avatar key gives its own picture, and any other the neutral one", () => {
  for (const key of avatarKeys) {
    assert.equal(avatarPicture(key), avatarPictures[key]);
    assert.notEqual(avatarPicture(key), neutralPicture);
  }
  for (const key of ["zebra", "", "Fox", "constructor", "toString", "__proto__"]) {
    assert.equal(avatarPicture(key), neutralPicture, key);
  }
});

// What an SVG file may hold: shapes, each with these attributes and values. All else is a
// finding, so a new kind of content has to be thought about first. An SVG that is shown as
// an image runs no script, but it is also a file of its own at an address of the app.
const shapes = ["path", "rect", "circle", "ellipse"];
const length = /^\d*\.?\d+$/;
const colour = /^(?:none|#[0-9a-f]{6})$/;
const values: Readonly<Record<string, RegExp>> = {
  d: /^[MmLlHhVvCcSsQqTtAaZz0-9 .-]+$/,
  cx: length,
  cy: length,
  r: length,
  rx: length,
  ry: length,
  x: length,
  y: length,
  width: length,
  height: length,
  fill: colour,
  stroke: colour,
  "stroke-width": length,
  "stroke-linecap": /^round$/,
  "stroke-linejoin": /^round$/,
  "stroke-dasharray": /^\d+ \d+$/,
};
const rootValues: Readonly<Record<string, RegExp>> = {
  ...values,
  xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/,
  viewBox: /^0 0 (\d+) \1$/,
};

function checkDrawing(svg: string): string[] {
  const findings: string[] = [];
  const open: string[] = [];
  let drawn = 0;
  let isRoot = true;
  let rest = svg.trim();
  while (rest !== "") {
    const [text] = /^[^<]+/.exec(rest) ?? [""];
    if (text.trim() !== "") {
      findings.push(`text: ${text.trim()}`);
    }
    rest = rest.slice(text.length);
    if (rest === "") {
      break;
    }
    const closing = /^<\/([^\s<>]+)>/.exec(rest);
    if (closing !== null) {
      if (open.pop() !== closing[1]) {
        findings.push(`unexpected end: ${closing[1]}`);
      }
      rest = rest.slice(closing[0].length);
      continue;
    }
    const tag = /^<([A-Za-z][^\s<>/]*)((?:\s+[^\s<>/="']+="[^"<]*")*)\s*(\/?)>/.exec(rest);
    if (tag === null) {
      return [...findings, `unreadable: ${rest.slice(0, 20)}`];
    }
    const [whole, name = "", attributes = "", end] = tag;
    rest = rest.slice(whole.length);
    if (isRoot ? name !== "svg" : !shapes.includes(name)) {
      findings.push(`element: ${name}`);
    }
    const allowed = isRoot ? rootValues : values;
    const seen = new Map<string, string>();
    for (const [, key = "", value = ""] of attributes.matchAll(/([^\s=]+)="([^"]*)"/g)) {
      if (!Object.hasOwn(allowed, key) || seen.has(key)) {
        findings.push(`attribute: ${key}`);
      } else if (!allowed[key]?.test(value)) {
        findings.push(`value: ${key}="${value}"`);
      }
      seen.set(key, value);
    }
    if (isRoot && !(seen.has("xmlns") && seen.has("viewBox"))) {
      findings.push("no namespace or no size");
    }
    drawn += isRoot ? 0 : 1;
    isRoot = false;
    if (end !== "/") {
      open.push(name);
    }
  }
  if (open.length > 0 || drawn === 0) {
    findings.push(drawn === 0 ? "nothing is drawn" : `no end: ${open.join(", ")}`);
  }
  return findings;
}

test("art: no SVG file holds anything but plain shapes, the page icon included", () => {
  const all = [...files, [pageIcon, readFileSync(new URL(pageIcon, art), "utf8")] as const];
  for (const [path, svg] of all) {
    assert.deepEqual(checkDrawing(svg), [], path);
  }
});

const drawing = files.get("pictures/play.svg") ?? "";

test("art: every forbidden content of an SVG is found", () => {
  assert.deepEqual(checkDrawing(drawing), []);
  const inside = (markup: string) => checkDrawing(drawing.replace("</svg>", `${markup}</svg>`));
  for (const [markup, ...findings] of [
    ["<script>start()</script>", "element: script", "text: start()"],
    ['<script href="a.js"/>', "element: script", "attribute: href"],
    ['<path d="M0 0" onclick="start()"/>', "attribute: onclick"],
    ["<text>Play</text>", "element: text", "text: Play"],
    ["<title>Play</title>", "element: title", "text: Play"],
    ["Play", "text: Play"],
    ['<image href="a.png"/>', "element: image", "attribute: href"],
    ['<image href="data:image/png;base64,AAAA"/>', "element: image", "attribute: href"],
    ["<foreignObject/>", "element: foreignObject"],
    ["<style>path{fill:red}</style>", "element: style", "text: path{fill:red}"],
    ['<path d="M0 0" style="fill:red"/>', "attribute: style"],
    ['<path d="M0 0" class="a"/>', "attribute: class"],
    ['<use xlink:href="https://example.org/a.svg#a"/>', "element: use", "attribute: xlink:href"],
    ['<a href="https://example.org"/>', "element: a", "attribute: href"],
    [
      '<path d="M0 0" fill="url(https://example.org/a.svg#a)"/>',
      'value: fill="url(https://example.org/a.svg#a)"',
    ],
    [
      '<path d="M0 0" fill="url(data:image/png;base64,AAAA)"/>',
      'value: fill="url(data:image/png;base64,AAAA)"',
    ],
    ['<path d="M0 0" xmlns="https://example.org"/>', "attribute: xmlns"],
    ['<animate attributeName="d"/>', "element: animate", "attribute: attributeName"],
    ["<!-- a note -->", "unreadable: <!-- a note --></svg"],
    ["<![CDATA[Play]]>", "unreadable: <![CDATA[Play]]></sv"],
    ["<path d='M0 0'/>", "unreadable: <path d='M0 0'/></sv"],
    ["<rect>", "unexpected end: svg", "no end: svg"],
  ] as const) {
    assert.deepEqual(inside(markup), findings, markup);
  }
});

test("art: an SVG that a browser would not show is found", () => {
  const [root = ""] = /^<svg[^>]*>/.exec(drawing) ?? [];
  assert.deepEqual(checkDrawing(""), ["nothing is drawn"]);
  assert.deepEqual(checkDrawing(`${root}</svg>`), ["nothing is drawn"]);
  assert.deepEqual(checkDrawing(drawing.replace("</svg>", "")), ["no end: svg"]);
  assert.deepEqual(checkDrawing(drawing.replace(/ xmlns="[^"]*"/, "")), [
    "no namespace or no size",
  ]);
  assert.deepEqual(checkDrawing(drawing.replace(/ viewBox="[^"]*"/, "")), [
    "no namespace or no size",
  ]);
  assert.deepEqual(checkDrawing(drawing.replace("0 0 48 48", "0 0 48 24")), [
    'value: viewBox="0 0 48 24"',
  ]);
  assert.deepEqual(checkDrawing(`<!DOCTYPE svg>${drawing}`), ["unreadable: <!DOCTYPE svg><svg x"]);
});

// The drawings that are the same when their colours are left out (WR-A4).
function equalDrawings(drawings: ReadonlyMap<string, string>): string[] {
  const seen = new Map<string, string>();
  const findings: string[] = [];
  for (const [path, svg] of drawings) {
    const shape = svg.replace(/ (?:fill|stroke)="[^"]*"/g, "").replace(/\s+/g, " ");
    const other = seen.get(shape);
    if (other !== undefined) {
      findings.push(`${path} is drawn like ${other}`);
    }
    seen.set(shape, path);
  }
  return findings;
}

test("art: no two pictures are the same or differ by colour only", () => {
  assert.deepEqual(equalDrawings(files), []);
  const fox = files.get("avatars/fox.svg") ?? "";
  for (const copy of [fox, fox.replaceAll("#f08a3c", "#1f5fa8"), fox.replaceAll("\n", "\n ")]) {
    assert.deepEqual(equalDrawings(new Map([...files, ["avatars/owl.svg", copy]])), [
      "avatars/owl.svg is drawn like avatars/fox.svg",
    ]);
  }
});

test("art: a cue has as many dots as the mark says, and a higher mark is a number", () => {
  for (const mark of dottedCues) {
    const { picture, numeral } = cueOf(mark);
    assert.equal(numeral, undefined);
    assert.equal(files.get(pathOf(picture))?.match(/<circle /g)?.length, mark);
  }
  for (const [mark, numeral] of [
    [7, "7"],
    [42, "42"],
    [1000, "1000"],
  ] as const) {
    assert.deepEqual(cueOf(mark), { picture: pictures.cue, numeral });
  }
});

test("art: no two marks share a cue, and a huge one ends at once", () => {
  const huge = [2 ** 31, 2 ** 32, 2 ** 32 + 1, Number.MAX_SAFE_INTEGER, 1e21, Number.MAX_VALUE];
  const marks = [...Array.from({ length: 2000 }, (_, at) => at + 1), ...huge];
  const cues = marks.map((mark) => {
    const { picture, numeral = "" } = cueOf(mark);
    // The longest number that such a mark can have.
    assert.ok(numeral.length <= 23, numeral);
    return `${picture} ${numeral}`;
  });
  assert.equal(new Set(cues).size, marks.length);
});

// Whether a name fits a screen reader and a child: short, in words alone, no technical one,
// and nothing that calls a code wrong (WR-R8, WR-C3).
function checkName(name: string): string[] {
  return [
    ...(name.length > 40 ? ["too long"] : []),
    ...(/^\p{Lu}[\p{L} ]*$/u.test(name) ? [] : ["more than words"]),
    ...(name.toLowerCase().match(/\b(?:error|server|data|browser|storage|galat)\b/g) ?? []),
    ...(name.toLowerCase().match(/\b(?:wrong code|invalid|expired|salah|kedaluwarsa)\b/g) ?? []),
  ];
}

// The two groups of picture names. A name has to be its own in both.
const pictureNames = { ...translations.pictures, ...translations.levelRefusalPictures };

test("art: every picture has a short name of its own in both languages", (t) => {
  for (const language of languages) {
    const names = Object.values(pictureNames).map((text) => text[language]);
    for (const name of names) {
      assert.deepEqual(checkName(name), [], name);
    }
    assert.equal(new Set(names).size, names.length);
    for (const key of avatarKeys) {
      assert.notEqual(translations.avatars[key][language], "");
    }
    for (const pathway of pathways) {
      assert.notEqual(translations.pathways[pathway][language], "");
    }
    assert.notEqual(translations.neutral.avatar[language], "");
  }
  assert.deepEqual(Object.keys(pictures).sort(), Object.keys(translations.pictures).sort());
  assert.deepEqual(
    Object.keys(levelRefusalPictures).sort(),
    Object.keys(translations.levelRefusalPictures).sort(),
  );
  // No key is in both lists, so none of the names above hides another one.
  assert.equal(
    Object.keys(pictureNames).length,
    Object.keys(pictures).length + Object.keys(levelRefusalPictures).length,
  );
  t.diagnostic(`names: ${Object.keys(pictureNames).length} in each language`);
});

test("art: a name that is too long, technical or gives a reason is found", () => {
  assert.deepEqual(checkName("Server error"), ["server", "error"]);
  assert.deepEqual(checkName("Kode salah"), ["salah"]);
  assert.deepEqual(checkName("Oops, 404"), ["more than words"]);
  assert.deepEqual(checkName(""), ["more than words"]);
  assert.deepEqual(checkName(`A ${"very ".repeat(8)}long name`), ["too long"]);
});

// The drawings of the board have no names of their own. Its one name must not sound like
// one of the pictures (GR-B4).
test("art: the board has a short name of its own in both languages", () => {
  for (const language of languages) {
    const name = translations.board.name[language];
    assert.deepEqual(checkName(name), [], name);
    const others = Object.values(pictureNames).map((text) => text[language]);
    assert.ok(!others.includes(name), name);
  }
});

// What each picture is for. A new screen, state, reason or notice without a picture is a
// type error here. The keys of the inner tables are words for a reader only.
type Shown = PictureName | LevelRefusalPictureName | "neutral" | Pathway;
type Uses<Key extends string> = Readonly<Record<Key, readonly [Shown, ...Shown[]]>>;

// The state "known" has the avatar of the profile.
const cardStates: Uses<Exclude<CardState["kind"], "known">> = {
  reading: ["waiting"],
  "not-readable": ["neutral", "tryAgain"],
  unknown: ["notFound", "removeCard"],
  "not-removed": ["notRemoved", "tryAgain"],
};

// After "running" and "left" nothing is shown.
const notSent: Uses<Exclude<NotSentReason, "running" | "left">> = {
  waiting: ["later"],
  "no-lock": ["later"],
  full: ["full"],
  "no-storage": ["noStorage"],
  "newer-data": ["reload", "goOn"],
};

const failures: Uses<ErrorText | LevelRefusalText> = {
  general: ["generalError", "tryAgain"],
  recoveryFailed: ["codeNotWorking"],
  rateLimited: ["later"],
  recoveryBlocked: ["later"],
  levelGone: ["levelGone"],
  levelLocked: ["levelLocked"],
  levelChanged: ["levelChanged"],
};

const lostAnswers: Uses<"a creation" | "a recovery" | "a new code" | "a deletion"> = {
  "a creation": ["generalError", "play"],
  "a recovery": ["notKnown"],
  "a new code": ["noCode"],
  "a deletion": ["notKnown"],
};

const codeNotices: Uses<CodeNotice> = { "not-shown": ["noCode"], lost: ["noCode"] };

// After "removed" the card is gone, and "not-begun" is about the question or newer data.
const removals: Uses<Exclude<RemovingResult["kind"], "removed" | "not-begun">> = {
  refused: ["notDeleted"],
  lost: ["notKnown"],
  "not-removed": ["notRemoved"],
};

const levelStates: Uses<LevelState> = {
  solved: ["levelSolved"],
  current: ["levelCurrent"],
  locked: ["levelLocked"],
};

const onScreens: Readonly<Record<ScreenName, Uses<string>>> = {
  start: {
    "the first player": ["play"],
    "another player": ["newPlayer"],
    "code entry": ["enterCode"],
    "the language": ["languages"],
    "the second sign of a card": ["cue"],
    "a running call": ["waiting"],
  },
  "card-removal": { question: ["removeCard"], yes: ["confirm"], no: ["back"] },
  "full-browser": { message: ["full"], advice: ["deletePlayer"], back: ["back"] },
  "no-storage": { message: ["noStorage"], back: ["back"] },
  "newer-data": { message: ["reload"], "to go on": ["goOn"], back: ["back"] },
  "damaged-data": { message: ["damagedData"], back: ["back"] },
  "not-saved": { message: ["notSaved"], "another try": ["tryAgain"], back: ["back"] },
  pathway: { choice: ["explorer", "builder"], back: ["back"] },
  map: {
    settings: ["settings"],
    "a star": ["star"],
    "no level": ["noLevels"],
    "a locked level was tapped": ["levelLocked"],
    back: ["back"],
    start: ["home"],
  },
  level: {
    "a running reading": ["waiting"],
    "a level that could not be read": ["generalError", "tryAgain"],
    "a level that is gone": ["levelGone"],
    back: ["back"],
  },
  settings: {
    language: ["languages"],
    "a language that is not saved": ["notSaved", "tryAgain"],
    "a new code": ["showCode"],
    "code entry": ["enterCode"],
    deletion: ["deletePlayer"],
    back: ["back"],
    start: ["home"],
  },
  "show-code": { warning: ["oldCodeEnds"], yes: ["confirm"], back: ["back"] },
  code: { "write it down": ["writeDown"], "one time": ["worksOnce"], back: ["back"] },
  deletion: { warning: ["progressLost"], yes: ["confirm"], back: ["back"] },
  "code-entry": {
    send: ["send"],
    "one character less": ["erase"],
    back: ["back"],
    start: ["home"],
  },
  "general-error": { message: ["generalError"], back: ["back"] },
};

test("art: each action and message of every screen has a picture", (t) => {
  for (const name of screenNames) {
    const shown = Object.values(onScreens[name]).flat();
    // The first way back has one picture everywhere, a second one to the start its own.
    const [first, ...more] = screens[name].back as readonly ScreenName[];
    assert.equal(shown.includes("back"), first !== undefined, name);
    assert.equal(shown.includes("home"), more.includes("start"), name);
  }
  const tables = [
    ...[cardStates, notSent, failures, lostAnswers, codeNotices, removals, levelStates],
    ...Object.values(onScreens),
  ];
  const used = new Set(tables.flatMap((uses) => Object.values(uses).flat()));
  // A later screen may bring a picture that these tables do not know.
  const others = [...Object.keys(pictureNames), ...pathways, "neutral"].filter(
    (name) => !new Set<string>(used).has(name),
  );
  const count = tables.reduce((sum, uses) => sum + Object.keys(uses).length, 0);
  t.diagnostic(`actions, messages and states: ${count}, pictures used: ${used.size}`);
  t.diagnostic(`pictures that are not in these tables: ${others.join(", ") || "none"}`);
});

test("art: gone, locked and changed each have a picture and a name of their own", () => {
  const signs = Object.entries(levelRefusalSigns);
  assert.deepEqual(
    signs.map(([text]) => text),
    Object.keys(translations.levelRefusals),
  );
  // Each sign is what the table above says for its text, with the name of that very picture.
  for (const [text, sign] of signs) {
    const [picture] = failures[text as LevelRefusalText];
    assert.equal(pathOf(sign.picture), `pictures/${fileName(picture)}.svg`, text);
    assert.equal(sign.name, pictureNames[picture as keyof typeof pictureNames], text);
  }
  assert.equal(new Set(signs.map(([, sign]) => sign.picture)).size, 3);
  for (const language of languages) {
    assert.equal(new Set(signs.map(([, sign]) => sign.name[language])).size, 3);
  }
});

test("art: what must not be taken for something else has a picture of its own", () => {
  const apart = (uses: Uses<string>) => {
    const first = Object.values(uses).map(([picture]) => picture);
    assert.equal(new Set(first).size, first.length, first.join(", "));
  };
  // A card that the server does not know, or that is only left here, offers no reading.
  apart(cardStates);
  apart(levelStates);
  // A code that was not checked does not look like one that did not work.
  apart({ failed: failures.recoveryFailed, limited: failures.rateLimited, lost: ["notKnown"] });
  assert.deepEqual(failures.recoveryBlocked, failures.rateLimited);
});
