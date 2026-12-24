// Compares package.json and package-lock.json with the approved packages of
// ADR 0004 §3.2, and proves on changed copies that a difference is found.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  allowedLicences,
  approvedCounts,
  broughtInPackages,
  directPackages,
  fsevents,
  packagesWithInstallScript,
  platformFamilies,
  platformLicences,
  type Reach,
} from "./approved-packages.ts";

interface Manifest {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [member: string]: unknown;
}

interface LockEntry {
  version?: string;
  resolved?: string;
  integrity?: string | undefined;
  license?: string;
  dev?: boolean;
  optional?: boolean;
  hasInstallScript?: boolean;
  optionalDependencies?: Record<string, string>;
}

interface Lockfile {
  packages: Record<string, LockEntry>;
}

type Check =
  | "set"
  | "count"
  | "licence"
  | "integrity"
  | "address"
  | "platform"
  | "install-script"
  | "manifest"
  | "range"
  | "script-name";

interface Finding {
  check: Check;
  subject: string;
  detail: string;
}

const modulesPrefix = "node_modules/";
const exactVersion = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const sha512 = /^sha512-[A-Za-z0-9+/]{86}==$/;
const licenceChoice = /^[A-Za-z0-9.+-]+( OR [A-Za-z0-9.+-]+)*$/;

// Members of package.json that would add packages or change what npm installs.
const unwantedMembers = [
  "optionalDependencies",
  "peerDependencies",
  "peerDependenciesMeta",
  "bundleDependencies",
  "bundledDependencies",
  "overrides",
  "allowScripts",
  "packageManager",
  "devEngines",
  "workspaces",
];

// Steps that npm runs by itself around an install or a pack.
const installSteps = [
  "preinstall",
  "install",
  "postinstall",
  "prepare",
  "prepublish",
  "prepublishOnly",
  "prepack",
  "postpack",
  "dependencies",
];

function isPermissive(licence: string, allowed: readonly string[]): boolean {
  return licenceChoice.test(licence) && licence.split(" OR ").some((one) => allowed.includes(one));
}

function registryAddress(name: string, version: string): string {
  const file = name.slice(name.lastIndexOf("/") + 1);
  return `https://registry.npmjs.org/${name}/-/${file}-${version}.tgz`;
}

function checkLockfile(lockfile: Lockfile): Finding[] {
  const findings: Finding[] = [];
  const add = (check: Check, subject: string, detail: string): void => {
    findings.push({ check, subject, detail });
  };

  const required = [...directPackages, ...broughtInPackages];
  const requiredByName = new Map(required.map((one) => [one.name, one]));
  const familyOf = (name: string) => platformFamilies.find((one) => name.startsWith(one.prefix));

  const entries = new Map<string, LockEntry>();
  let platformCount = 0;

  for (const [path, entry] of Object.entries(lockfile.packages)) {
    if (path === "") {
      continue;
    }
    const at = path.lastIndexOf(modulesPrefix);
    const name = at < 0 ? path : path.slice(at + modulesPrefix.length);
    if (entries.has(name)) {
      add("set", name, `occurs a second time, at ${path}`);
    }
    entries.set(name, entry);

    const version = entry.version ?? "(none)";
    const licence = entry.license ?? "(none)";
    const approved = requiredByName.get(name);
    const family = familyOf(name);

    if (approved) {
      if (version !== approved.version) {
        add("set", name, `version ${version}, approved is ${approved.version}`);
      }
      if (licence !== approved.licence) {
        add("licence", name, `licence ${licence}, approved is ${approved.licence}`);
      }
      if ((entry.dev === true) !== (approved.reach === "development")) {
        add("set", name, `is not marked as a ${approved.reach} package`);
      }
      if (entry.optional === true) {
        add("set", name, "is required, but marked optional");
      }
    } else if (family || name === fsevents.name) {
      platformCount += 1;
      const wanted = family
        ? lockfile.packages[modulesPrefix + family.parent]?.optionalDependencies?.[name]
        : fsevents.version;
      if (version !== wanted) {
        add("platform", name, `version ${version}, required is ${wanted ?? "(none)"}`);
      }
      if (entry.optional !== true) {
        add("platform", name, "is not marked optional");
      }
    } else {
      add("set", name, `version ${version} is not an approved package`);
    }

    if (!isPermissive(licence, approved ? allowedLicences : platformLicences)) {
      add("licence", name, `licence ${licence} is outside the rule`);
    }
    if (!sha512.test(entry.integrity ?? "")) {
      add("integrity", name, `integrity hash ${entry.integrity ?? "(none)"}`);
    }
    if (entry.resolved !== registryAddress(name, version)) {
      add("address", name, `address ${entry.resolved ?? "(none)"}`);
    }
    const mayHaveScript = packagesWithInstallScript.includes(name);
    if ((entry.hasInstallScript === true) !== mayHaveScript) {
      add(
        "install-script",
        name,
        mayHaveScript ? "has no install script" : "has an install script",
      );
    }
  }

  for (const { name, version } of required) {
    const entry = entries.get(name);
    if (!entry) {
      add("set", name, `approved version ${version} is missing`);
    }
    for (const wanted of Object.keys(entry?.optionalDependencies ?? {})) {
      if (!familyOf(wanted) && wanted !== fsevents.name) {
        add("platform", wanted, `is named by ${name}, but belongs to no approved family`);
      }
      if (!entries.has(wanted)) {
        add("platform", wanted, `is named by ${name}, but missing`);
      }
    }
  }

  const found = {
    direct: directPackages.filter((one) => entries.has(one.name)).length,
    required: entries.size - platformCount,
    platform: platformCount,
  };
  for (const kind of ["direct", "required", "platform"] as const) {
    if (found[kind] !== approvedCounts[kind]) {
      add("count", kind, `${found[kind]} packages, approved are ${approvedCounts[kind]}`);
    }
  }
  return findings;
}

function checkManifest(manifest: Manifest): Finding[] {
  const findings: Finding[] = [];
  const add = (check: Check, subject: string, detail: string): void => {
    findings.push({ check, subject, detail });
  };

  const lists: { member: string; reach: Reach; listed: Record<string, string> }[] = [
    { member: "dependencies", reach: "runtime", listed: manifest.dependencies ?? {} },
    { member: "devDependencies", reach: "development", listed: manifest.devDependencies ?? {} },
  ];
  for (const { member, reach, listed } of lists) {
    const approved = new Map(
      directPackages.filter((one) => one.reach === reach).map((one) => [one.name, one.version]),
    );
    for (const [name, version] of Object.entries(listed)) {
      if (!exactVersion.test(version)) {
        add("range", name, `${version} in ${member} is not an exact version`);
      }
      if (approved.get(name) !== version) {
        add(
          "manifest",
          name,
          `${version} in ${member}, approved is ${approved.get(name) ?? "(none)"}`,
        );
      }
    }
    for (const name of approved.keys()) {
      if (!Object.hasOwn(listed, name)) {
        add("manifest", name, `is missing in ${member}`);
      }
    }
  }
  for (const member of unwantedMembers) {
    if (Object.hasOwn(manifest, member)) {
      add("manifest", member, "changes what npm installs");
    }
  }

  const scripts: Record<string, string> = manifest.scripts ?? {};
  for (const name of Object.keys(scripts)) {
    const around = /^(?:pre|post)(.+)$/.exec(name)?.[1];
    if (installSteps.includes(name)) {
      add("script-name", name, "is run by npm during an install or a pack");
    } else if (around !== undefined && Object.hasOwn(scripts, around)) {
      add("script-name", name, `is run by npm around ${around}`);
    }
  }
  return findings;
}

function comparePackages(manifest: Manifest, lockfile: Lockfile): Finding[] {
  return [...checkManifest(manifest), ...checkLockfile(lockfile)];
}

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), "utf8"));
}

const realManifest = readJson("../../package.json") as Manifest;
const realLockfile = readJson("../../package-lock.json") as Lockfile;
const realFindings = comparePackages(realManifest, realLockfile);

function assertNone(...checks: Check[]): void {
  assert.deepEqual(
    realFindings.filter((one) => checks.includes(one.check)),
    [],
  );
}

test("the lockfile holds exactly the approved names and versions", () => {
  assertNone("set");
});

test("the lockfile holds 9 direct, 24 required and 84 platform packages", () => {
  assertNone("count");
  assert.deepEqual(approvedCounts, { direct: 9, required: 24, platform: 84 });
  assert.equal(directPackages.length, 9);
  assert.equal(directPackages.length + broughtInPackages.length, 24);
  assert.equal(Object.keys(realLockfile.packages).length, 1 + 24 + 84);
});

test("every package has an approved licence, an integrity hash and a registry address", () => {
  assertNone("licence", "integrity", "address");
});

test("the platform packages are those that their parents require, all optional", () => {
  assertNone("platform");
});

test("only esbuild and fsevents have an install script", () => {
  assertNone("install-script");
});

test("package.json lists only the approved exact versions", () => {
  assertNone("manifest", "range");
});

test("no script is one that npm runs around another command", () => {
  assertNone("script-name");
});

// Changes a copy of the real files and returns what the comparison finds.
function findingsAfter(change: (manifest: Manifest, lockfile: Lockfile) => void): string[] {
  const manifest = structuredClone(realManifest);
  const lockfile = structuredClone(realLockfile);
  change(manifest, lockfile);
  return comparePackages(manifest, lockfile).map((one) => `${one.check}: ${one.subject}`);
}

function entryOf(lockfile: Lockfile, name: string): LockEntry {
  const entry = lockfile.packages[modulesPrefix + name];
  assert.ok(entry, `${name} is not in the lockfile`);
  return entry;
}

test("an extra package is found", () => {
  const found = findingsAfter((_, lockfile) => {
    lockfile.packages["node_modules/made-up-package"] = {
      version: "1.0.0",
      resolved: registryAddress("made-up-package", "1.0.0"),
      integrity: entryOf(lockfile, "react").integrity,
      dev: true,
      license: "MIT",
    };
  });
  assert.deepEqual(found, ["set: made-up-package", "count: required"]);
});

test("another version is found", () => {
  const found = findingsAfter((_, lockfile) => {
    const entry = entryOf(lockfile, "scheduler");
    entry.version = "0.28.1";
    entry.resolved = registryAddress("scheduler", "0.28.1");
  });
  assert.deepEqual(found, ["set: scheduler"]);
});

test("a version range in package.json is found", () => {
  const found = findingsAfter((manifest) => {
    manifest.dependencies = { ...manifest.dependencies, react: "^19.3.1" };
  });
  assert.deepEqual(found, ["range: react", "manifest: react"]);
});

test("a licence outside the rule is found", () => {
  const found = findingsAfter((_, lockfile) => {
    entryOf(lockfile, "@esbuild/linux-x64").license = "MPL-2.0";
  });
  assert.deepEqual(found, ["licence: @esbuild/linux-x64"]);
});

test("a missing licence, integrity hash or address is found", () => {
  const found = findingsAfter((_, lockfile) => {
    const entry = entryOf(lockfile, "fsevents");
    delete entry.license;
    delete entry.integrity;
    delete entry.resolved;
  });
  assert.deepEqual(found, ["licence: fsevents", "integrity: fsevents", "address: fsevents"]);
});

test("another registry is found", () => {
  const found = findingsAfter((_, lockfile) => {
    entryOf(lockfile, "vite").resolved = "https://registry.example/vite/-/vite-7.3.8.tgz";
  });
  assert.deepEqual(found, ["address: vite"]);
});

test("a missing platform package is found", () => {
  const found = findingsAfter((_, lockfile) => {
    delete lockfile.packages["node_modules/@rollup/rollup-linux-x64-gnu"];
  });
  assert.deepEqual(found, ["platform: @rollup/rollup-linux-x64-gnu", "count: platform"]);
});

test("a platform package of another version than its parent requires is found", () => {
  const found = findingsAfter((_, lockfile) => {
    const name = "@typescript/typescript-linux-x64";
    const entry = entryOf(lockfile, name);
    entry.version = "7.1.1";
    entry.resolved = registryAddress(name, "7.1.1");
  });
  assert.deepEqual(found, ["platform: @typescript/typescript-linux-x64"]);
});

test("an unexpected install script is found", () => {
  const found = findingsAfter((_, lockfile) => {
    entryOf(lockfile, "nanoid").hasInstallScript = true;
  });
  assert.deepEqual(found, ["install-script: nanoid"]);
});

test("a script that npm runs by itself is found", () => {
  const found = findingsAfter((manifest) => {
    manifest.scripts = { ...manifest.scripts, pretest: "true", prepare: "true", preview: "true" };
  });
  assert.deepEqual(found, ["script-name: pretest", "script-name: prepare"]);
});
