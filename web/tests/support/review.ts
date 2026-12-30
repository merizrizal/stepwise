// The command for the checks that a person does (task 04, V-18 and V-19): the built app with a
// real Stepwise server and a temporary database, 15 levels in each pathway, some of them with
// "repeat", and three players with progress. "npm run build" comes first, then "npm run review",
// and Ctrl+C ends it. Test tooling only: nothing here is part of the build.
//
// It prints the recovery codes of its own players, which are good for nothing once it has ended.
// It prints no player ID.

import { once } from "node:events";
import { existsSync, rmSync } from "node:fs";
import { cp, readFile, writeFile } from "node:fs/promises";
import { createServer, request as forward } from "node:http";
import { type AddressInfo, isIP } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Language, Pathway } from "../../src/keys.ts";
import { avatarName, nicknameWord, pathwayName } from "../../src/text.ts";
import buildCommands, { commandFolder } from "./build-commands.ts";
import { replaceCode } from "./codes.ts";
import { numberedLevels, solveLevel, type TreeLevel, testLevels, writeTree } from "./levels.ts";
import { startPreview } from "./preview.ts";
import { type MadeProfile, makeProfiles } from "./profiles.ts";
import { openPlace, type StepwiseServer, startServer } from "./server.ts";

const usage = `usage: npm run review -- [--address <ip>] [--port <number>] [--no-words]
  --address   listen on this address of the computer, so that another device of the same
              network can open the app. Without it only this computer can (127.0.0.1).
  --port      listen on this port. Without it the system chooses a free one.
  --no-words  hide every word on the screen, for the check of the use without reading.`;

const warning = `
WARNING: everyone in the network of this address can reach this server. Run it only for the
time of the check, and end it with Ctrl+C.
All devices that open it share one set of limits at the server: 60 new players at once, then
1 a minute, and 30 tries of a code at once, then 3 a minute.
A device that opens it by plain HTTP has no secure connection, and so no Web Locks.`;

const help = `
Type a letter and press Enter:
  c  new codes for these players
  e  refuse every call to the server, or let the calls through again
Each call that changes something on the server is printed as "sent: ...".
End with Ctrl+C. Everything is then removed.`;

const build = fileURLToPath(new URL("../../dist", import.meta.url));
const levelsOfEachPathway = 15;

// The levels of each pathway in their order: straight ones, and some written by hand that show more
// of the editor, each at a position where the import allows it. Explorer: walls and turns, a
// palette of two blocks, and "repeat" at position 9. Builder: "repeat" at position 4, and a repeat
// in a repeat at position 9.
const levelsOf: Readonly<Record<Pathway, readonly TreeLevel[]>> = {
  explorer: [
    testLevels.wallsAndTurns,
    testLevels.fewBlocks,
    ...numberedLevels("explorer", 8).slice(2),
    testLevels.explorerRepeat,
    ...numberedLevels("explorer", levelsOfEachPathway).slice(9),
  ],
  builder: [
    ...numberedLevels("builder", 3),
    testLevels.builderRepeat,
    ...numberedLevels("builder", 8).slice(4),
    testLevels.builderNested,
    ...numberedLevels("builder", levelsOfEachPathway).slice(9),
  ],
};

// Hides the words and leaves what is no word (WR-A1): the characters of a code and of the keys,
// the numbers of the levels, the ages and the numerals of the cues. It hides only the paint of
// the letters, so every control keeps its name, its size and its place. The selectors follow the
// structure of the screens, because the class names of a build change.
// The name has no hash, so that the checks of a build refuse a build that holds the file.
const styleName = "review.css";
const noWords = `
* {
  -webkit-text-fill-color: transparent !important;
  text-shadow: none !important;
}
/* The characters of a code, on the keys and on the screen that shows one, and the number of
   the level on its own screen. */
[translate="no"],
[translate="no"] *,
/* The numeral of a cue. */
[aria-hidden="true"],
/* The number of a level on the map. */
main ol button > span > img + span,
/* The ages on the two pathways. */
button[aria-pressed] > span > img + span + span {
  -webkit-text-fill-color: currentcolor !important;
}
/* The code preview is marked as not to be translated, as the numbers are, but it is made of
   words. So it is hidden again. */
pre[translate="no"] {
  -webkit-text-fill-color: transparent !important;
}
`;

const say = (line: string) => {
  process.stdout.write(`${line}\n`);
};

interface Options {
  readonly host: string;
  // 0 for one that the system chooses.
  readonly port: number;
  readonly hidesWords: boolean;
}

// Undefined when the arguments cannot be used.
function readOptions(): Options | undefined {
  let values: { address?: string; port?: string; "no-words"?: boolean };
  try {
    ({ values } = parseArgs({
      options: {
        address: { type: "string" },
        port: { type: "string" },
        "no-words": { type: "boolean" },
      },
    }));
  } catch {
    return undefined;
  }
  const host = values.address ?? "127.0.0.1";
  const port = values.port === undefined ? 0 : Number(values.port);
  // One address of this computer, never all of them at once, which "0.0.0.0" and "::" are.
  const isOneAddress = isIP(host) !== 0 && !/^[0:.]+$|:0\.0\.0\.0$/.test(host);
  const isPort = values.port === undefined || (/^[1-9]\d{0,4}$/.test(values.port) && port < 65536);
  return isOneAddress && isPort
    ? { host, port, hidesWords: values["no-words"] === true }
    : undefined;
}

// A copy of the build with one more style file. The build itself is not touched, and the copy is
// served under the same policy, which allows a style from a file only.
async function copyWithoutWords(directory: string): Promise<void> {
  await cp(build, directory, { recursive: true });
  const page = join(directory, "index.html");
  const html = await readFile(page, "utf8");
  if (!html.includes("</head>")) {
    throw new Error("The page of the build has no head.");
  }
  await writeFile(join(directory, "assets", styleName), noWords);
  const link = `<link rel="stylesheet" href="/assets/${styleName}">`;
  await writeFile(
    page,
    html.replace("</head>", () => `${link}</head>`),
  );
}

interface Wanted {
  readonly language: Language;
  // How many levels of each pathway are solved, from the first one on.
  readonly solved: Readonly<Partial<Record<Pathway, number>>>;
}

// The second level of a pathway is solved without a star. The second and the third player stand at
// position 9, of Explorer and of Builder.
const wanted: readonly Wanted[] = [
  { language: "id", solved: { explorer: levelsOfEachPathway, builder: 1 } },
  { language: "id", solved: { explorer: 8 } },
  { language: "en", solved: { builder: 8 } },
];

interface Player {
  readonly profile: MadeProfile;
  readonly label: string;
}

async function preparePlayers(server: StepwiseServer): Promise<Player[]> {
  const made = await makeProfiles(server, ...wanted.map(({ language }) => language));
  const players: Player[] = [];
  for (const [at, profile] of made.entries()) {
    const { language, solved } = wanted[at] as Wanted;
    const progress: string[] = [];
    for (const [pathway, count] of Object.entries(solved) as [Pathway, number][]) {
      for (const [position, { id, contents }] of levelsOf[pathway].slice(0, count).entries()) {
        const content = contents?.[0];
        await solveLevel(server, profile.id(), {
          pathway,
          id,
          star: position !== 1,
          // Without contents of its own the level is a straight one.
          ...(content === undefined ? {} : { content }),
        });
      }
      progress.push(`${pathwayName(pathway, "en")} ${count}`);
    }
    const { nickname, avatar } = profile;
    const names = (["id", "en"] as const)
      .map((one) => `${nicknameWord(nickname, one)} ${avatarName(avatar, one)}`)
      .join(" / ");
    const spoken = language === "id" ? "Indonesian" : "English";
    players.push({
      profile,
      label: `${names}; language ${spoken}; levels solved: ${progress.join(", ")}`,
    });
  }
  return players;
}

async function printNewCodes(server: StepwiseServer, players: readonly Player[]): Promise<void> {
  say("New codes. The ones before them are good for nothing now.");
  for (const { profile, label } of players) {
    try {
      const code = await replaceCode(server, profile);
      say(`  ${code()}  ${label}`);
    } catch {
      say(`  ------  ${label}: no new code. The player was deleted.`);
    }
  }
}

// Stands between the page and the server. It can refuse every call, while the page, its pictures
// and the players on the server stay as they are. It prints each call that changes something by
// its method and path, which hold no ID and no code.
async function openRelay(port: number) {
  let isRefusing = false;
  const relay = createServer((request, response) => {
    const { method = "GET", url: path = "/", headers } = request;
    if (method !== "GET" && method !== "HEAD") {
      say(`sent: ${method} ${path}${isRefusing ? " (refused)" : ""}`);
    }
    if (isRefusing) {
      request.resume();
      response.writeHead(503).end();
      return;
    }
    const onward = forward({ host: "127.0.0.1", port, method, path, headers }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    });
    onward.on("error", () => {
      if (!response.headersSent) {
        response.writeHead(502);
      }
      response.end();
    });
    request.pipe(onward);
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  return {
    origin: `http://127.0.0.1:${(relay.address() as AddressInfo).port}`,
    // Tells whether the calls are refused from now on.
    toggle() {
      isRefusing = !isRefusing;
      return isRefusing;
    },
    close() {
      relay.closeAllConnections();
      return new Promise<void>((resolve) => relay.close(() => resolve()));
    },
  };
}

// Vite gives a preview server handlers of its own: at SIGTERM, and when the input ends, it closes
// the server and ends the process at once, before anything else is taken away. They are taken off
// again, so that only this command ends itself.
async function withoutViteHandlers<T>(start: () => Promise<T>): Promise<T> {
  const atSignal = new Set<unknown>(process.listeners("SIGTERM"));
  const atEnd = new Set<unknown>(process.stdin.listeners("end"));
  try {
    return await start();
  } finally {
    for (const added of process.listeners("SIGTERM")) {
      if (!atSignal.has(added)) {
        process.off("SIGTERM", added);
      }
    }
    for (const added of process.stdin.listeners("end")) {
      if (!atEnd.has(added)) {
        process.stdin.off("end", added as () => void);
      }
    }
  }
}

async function review({ host, port, hidesWords }: Options): Promise<void> {
  // A signal only asks for the end. Then the start stops after the step that it is in, and what
  // was made is taken away. Every further signal is ignored: one Ctrl+C can arrive twice, from
  // the terminal and from npm, and a second one must not stop the clearing away.
  let isAsked = false;
  let askForEnd = () => {};
  const asked = new Promise<void>((resolve) => {
    askForEnd = resolve;
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (!isAsked) {
        say("\nEnding...");
      }
      isAsked = true;
      askForEnd();
    });
  }
  const goOn = () => {
    if (isAsked) {
      throw new Error("The end was asked for.");
    }
  };

  // Each step that has made something says here how to take it away again.
  const undo: (() => unknown)[] = [];
  let folder: string | undefined;
  try {
    // Builds the Go commands into a folder of their own, in which everything else of this run
    // lies as well.
    undo.push(await buildCommands());
    const own = commandFolder();
    folder = own;
    // For an end that nothing here foresaw.
    process.on("exit", () => rmSync(own, { recursive: true, force: true, maxRetries: 5 }));
    goOn();

    let directory = build;
    if (hidesWords) {
      directory = join(own, "build-without-words");
      await copyWithoutWords(directory);
    }
    const levels = writeTree(levelsOf);
    const place = await withoutViteHandlers(() => openPlace(directory));
    undo.push(() => place.close());
    const server = await withoutViteHandlers(() => startServer(place, { levels }));
    undo.push(() => server.stop());
    goOn();
    const players = await preparePlayers(server);
    const relay = await openRelay(place.port);
    undo.push(() => relay.close());
    const listen = { host, port };
    const page = await withoutViteHandlers(() =>
      startPreview({ directory, api: relay.origin, listen }),
    );
    undo.push(() => page.close());
    goOn();

    say(`\nThe app is at ${page.origin}${hidesWords ? "  (the words are hidden)" : ""}`);
    if (!host.startsWith("127.") && host !== "::1") {
      say(warning);
    }
    say("\nThree players are on the server, each with a code that works once:");
    for (const { profile, label } of players) {
      say(`  ${profile.code()}  ${label}`);
    }
    say(help);

    const input = createInterface({ input: process.stdin });
    input.on("line", (line) => {
      if (line.trim() === "c") {
        void printNewCodes(server, players);
      } else if (line.trim() === "e") {
        say(
          relay.toggle()
            ? "Every call to the server is refused now. Type e again to end that."
            : "The calls reach the server again.",
        );
      }
    });
    undo.push(() => {
      input.close();
      process.stdin.destroy();
    });
    await asked;
  } catch (error) {
    // After a signal a step can fail because the signal reached its program too.
    if (!isAsked) {
      say(`The review did not start: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
  for (const step of undo.reverse()) {
    try {
      await step();
    } catch (error) {
      // Ctrl+C in a terminal also reaches the server, which has ended by itself then.
      if (!isAsked) {
        say((error as Error).message);
      }
    }
  }
  if (folder !== undefined && existsSync(folder)) {
    say(`Not everything could be removed. Delete the folder ${folder}`);
    process.exitCode = 1;
  } else {
    say("Everything of this review is stopped and removed.");
  }
}

// A terminal that was closed takes no more lines, and that must not stop the clearing away.
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});

const options = readOptions();
if (options === undefined) {
  say(usage);
  process.exitCode = 2;
} else if (!existsSync(join(build, "index.html"))) {
  say('There is no build. Run "npm run build" first.');
  process.exitCode = 1;
} else {
  await review(options);
}
