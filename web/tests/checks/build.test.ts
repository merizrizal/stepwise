// Reads the build output in web/dist and compares it with the build guarantees
// of ADR 0004 §3.9. The build script runs this file directly after the build;
// it is not part of "npm test", which runs without a build.
//
// Not seen here: an address or a style that a script puts together while it
// runs, and a wrong hash. Only a browser shows the real requests.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The files of a build: path below the output directory, and content.
type Build = Map<string, string>;

type Check =
  | "markup"
  | "inline-script"
  | "inline-style"
  | "data-asset"
  | "address"
  | "file-name"
  | "source-map";

interface Finding {
  check: Check;
  subject: string;
  detail: string;
}

interface Tag {
  name: string;
  attributes: Map<string, string>;
  content: string;
}

const page = "index.html";
const hashedName = /^assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

const attributePattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const openingTag =
  /^<([a-z][a-z0-9-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/i;
const rawTextElements = ["script", "style", "title"];

const addressAttributes = [
  "action",
  "background",
  "cite",
  "data",
  "formaction",
  "href",
  "imagesrcset",
  "manifest",
  "ping",
  "poster",
  "src",
  "srcdoc",
  "srcset",
  "xlink:href",
];

// Addresses that React holds as program text: the names of XML namespaces and
// the beginning of an error message. None of them is requested.
const programText = [
  "http://www.w3.org/1998/Math/MathML",
  "http://www.w3.org/1999/xlink",
  "http://www.w3.org/2000/svg",
  "http://www.w3.org/XML/1998/namespace",
  "https://react.dev/errors/",
];

function readBuild(address: URL): Build {
  const directory = fileURLToPath(address);
  const build: Build = new Map();
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isDirectory()) {
      const path = join(entry.parentPath, entry.name);
      build.set(relative(directory, path), readFileSync(path, "utf8"));
    }
  }
  assert.ok(build.has(page), `the build has no ${page}`);
  return build;
}

// Splits the page into its tags. Anything it cannot read is a finding, so that
// a fault cannot hide in unusual markup.
function readTags(html: string, unreadable: (detail: string) => void): Tag[] {
  const tags: Tag[] = [];
  let rest = html.replace(/^\s*<!doctype html>/i, "");
  while (rest !== "") {
    const text = /^[^<]+/.exec(rest)?.[0];
    if (text !== undefined) {
      if (text.trim() !== "") {
        unreadable(`text "${text.trim()}"`);
      }
      rest = rest.slice(text.length);
      continue;
    }
    const closing = /^<\/[a-z][a-z0-9-]*\s*>/i.exec(rest)?.[0];
    if (closing !== undefined) {
      rest = rest.slice(closing.length);
      continue;
    }
    const opening = openingTag.exec(rest);
    if (opening === null) {
      unreadable(`markup "${rest.slice(0, 40)}"`);
      return tags;
    }
    const name = (opening[1] ?? "").toLowerCase();
    const attributes = new Map<string, string>();
    for (const [, key = "", double, single, bare] of (opening[2] ?? "").matchAll(
      attributePattern,
    )) {
      attributes.set(key.toLowerCase(), double ?? single ?? bare ?? "");
    }
    rest = rest.slice(opening[0].length);
    let content = "";
    if (rawTextElements.includes(name)) {
      const end = rest.search(new RegExp(`</${name}\\s*>`, "i"));
      if (end < 0) {
        unreadable(`<${name}> without an end`);
        return tags;
      }
      content = rest.slice(0, end).trim();
      rest = rest.slice(end);
    }
    tags.push({ name, attributes, content });
  }
  return tags;
}

function checkBuild(build: Build): Finding[] {
  const findings: Finding[] = [];
  const add = (check: Check, subject: string, detail: string): void => {
    findings.push({ check, subject, detail });
  };

  // An address must name a file of this build, below /assets/.
  const checkAddress = (subject: string, address: string): void => {
    if (/^\s*data:/i.test(address)) {
      add("data-asset", subject, address.slice(0, 40));
    } else if (!address.startsWith("/assets/") || !build.has(address.slice(1))) {
      add("address", subject, address);
    }
  };

  const checkPage = (html: string): void => {
    for (const { name, attributes, content } of readTags(html, (detail) => {
      add("markup", page, detail);
    })) {
      if (name === "script" && (content !== "" || !attributes.has("src"))) {
        add("inline-script", page, content.slice(0, 40));
      }
      if (name === "style") {
        add("inline-style", page, content.slice(0, 40));
      }
      if (name === "base" || attributes.has("http-equiv")) {
        add("markup", page, `<${name}> changes how the page is read`);
      }
      for (const [key, value] of attributes) {
        if (key === "style") {
          add("inline-style", page, `${key}="${value}"`);
        } else if (key.startsWith("on")) {
          add("inline-script", page, `${key}="${value}"`);
        } else if (addressAttributes.includes(key)) {
          checkAddress(page, value);
        }
      }
    }
  };

  const checkStyles = (path: string, css: string): void => {
    for (const [, double, single, bare] of css.matchAll(
      /(?:url\(\s*|@import\s+)(?:"([^"]*)"|'([^']*)'|([^\s"')]+))/gi,
    )) {
      checkAddress(path, double ?? single ?? bare ?? "");
    }
  };

  const checkScript = (path: string, script: string): void => {
    for (const [found] of script.matchAll(/["'`(]\s*data:[a-z]+\/[a-z0-9.+-]+[;,]/gi)) {
      add("data-asset", path, found.slice(1));
    }
    for (const [found] of script.matchAll(/(?:https?|wss?):\/\/[^\s"'`\\)]*/gi)) {
      if (!programText.includes(found)) {
        add("address", path, found);
      }
    }
    for (const [, found = ""] of script.matchAll(/["'`](\/\/[a-z0-9-]+\.[^\s"'`\\]*)/gi)) {
      add("address", path, found);
    }
  };

  for (const [path, content] of build) {
    if (path !== page && !hashedName.test(path)) {
      add("file-name", path, "is not an asset with a hash in its name");
    }
    if (path.endsWith(".map") || content.includes("sourceMappingURL")) {
      add("source-map", path, "is a source map, or names one");
    }
    if (path === page) {
      checkPage(content);
    } else if (path.endsWith(".css")) {
      checkStyles(path, content);
    } else if (path.endsWith(".js")) {
      checkScript(path, content);
    }
  }
  return findings;
}

const output = new URL("../../dist/", import.meta.url);

function assertNone(...checks: Check[]): void {
  assert.deepEqual(
    checkBuild(readBuild(output)).filter((one) => checks.includes(one.check)),
    [],
  );
}

test("the page has a module script, a bundled icon and one root element", () => {
  const html = readBuild(output).get(page) ?? "";
  const tags = readTags(html, (detail) => {
    assert.fail(detail);
  });
  const shown = (name: string) =>
    tags.filter((one) => one.name === name).map((one) => Object.fromEntries(one.attributes));

  const [script, ...moreScripts] = shown("script");
  assert.equal(script?.type, "module");
  assert.match(script?.src ?? "", /^\/assets\/.+\.js$/);
  assert.deepEqual(moreScripts, []);

  const icon = shown("link").find((one) => one.rel === "icon");
  assert.match(icon?.href ?? "", /^\/assets\/.+\.svg$/);

  assert.deepEqual(shown("div"), [{ id: "root" }]);
  assert.equal(shown("html")[0]?.lang, "id");
  assert.equal(tags.find((one) => one.name === "title")?.content, "Stepwise");
});

test("the page has no inline script, no inline style and no text but its title", () => {
  assertNone("markup", "inline-script", "inline-style");
});

test("no asset is a data: address", () => {
  assertNone("data-asset");
});

test("every address names a file below /assets/", () => {
  assertNone("address");
});

test("the build holds only the page and assets with a hash in their name", () => {
  assertNone("file-name");
});

test("there is no source map", () => {
  assertNone("source-map");
});

// Changes a copy of the real build and returns what the check finds.
function findingsAfter(change: (build: Build) => void): string[] {
  const build = new Map(readBuild(output));
  change(build);
  return checkBuild(build).map((one) => `${one.check}: ${one.subject}`);
}

function addToPage(build: Build, markup: string): void {
  const html = build.get(page) ?? "";
  assert.ok(html.includes("</body>"));
  build.set(
    page,
    html.replace("</body>", () => `${markup}</body>`),
  );
}

test("an inline script is found", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, "<script>start();</script>");
    }),
    ["inline-script: index.html"],
  );
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, '<p onclick="start()"></p>');
    }),
    ["inline-script: index.html"],
  );
});

test("an inline style is found", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, '<style>p { color: red }</style><p style="color: red"></p>');
    }),
    ["inline-style: index.html", "inline-style: index.html"],
  );
});

test("a data: asset is found in the page, a style file and a script file", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, '<img src="data:image/png;base64,AAAA">');
      build.set("assets/index-AAAAAAAA.css", 'p{background:url("data:image/png;base64,AAAA")}');
      build.set("assets/index-AAAAAAAA.js", 'const a="data:image/svg+xml,%3csvg/%3e";');
    }),
    [
      "data-asset: index.html",
      "data-asset: assets/index-AAAAAAAA.css",
      "data-asset: assets/index-AAAAAAAA.js",
    ],
  );
});

test("an address of another origin is found in the page, a style file and a script file", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, '<img src="https://example.org/a.png"><img src="//example.org/a.png">');
      build.set("assets/index-AAAAAAAA.css", "@import 'https://example.org/a.css';");
      build.set(
        "assets/index-AAAAAAAA.js",
        'fetch("https://example.org/a");fetch("//example.org")',
      );
    }),
    [
      "address: index.html",
      "address: index.html",
      "address: assets/index-AAAAAAAA.css",
      "address: assets/index-AAAAAAAA.js",
      "address: assets/index-AAAAAAAA.js",
    ],
  );
});

test("an address without a file, or outside /assets/, is found", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, '<img src="/assets/missing-AAAAAAAA.svg"><img src="favicon.ico">');
    }),
    ["address: index.html", "address: index.html"],
  );
});

test("a source map is found as a file and as a reference", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      build.set("assets/index-AAAAAAAA.js", "start();\n//# sourceMappingURL=index.js.map");
      build.set("assets/index-AAAAAAAA.js.map", "{}");
    }),
    [
      "source-map: assets/index-AAAAAAAA.js",
      "file-name: assets/index-AAAAAAAA.js.map",
      "source-map: assets/index-AAAAAAAA.js.map",
    ],
  );
});

test("a file without a hash, or outside the assets, is found", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      build.set("assets/icon.svg", "");
      build.set("robots.txt", "");
    }),
    ["file-name: assets/icon.svg", "file-name: robots.txt"],
  );
});

test("text and markup that cannot be read are found", () => {
  assert.deepEqual(
    findingsAfter((build) => {
      addToPage(build, "<p>Text</p><!-- a note -->");
    }),
    ["markup: index.html", "markup: index.html"],
  );
});

test("a missing build is an error", () => {
  assert.throws(() => readBuild(new URL("no-such-directory/", output)), { code: "ENOENT" });
});
