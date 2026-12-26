// The npm packages that ADR 0004 §3.2 approves, copied from the ADR by hand.
// The lockfile is compared with this table. Never change the table to match
// the lockfile: another package, version or licence needs the owner's approval.

export type Reach = "runtime" | "development";

export interface ApprovedPackage {
  name: string;
  version: string;
  licence: string;
  reach: Reach;
}

export interface PlatformFamily {
  parent: string;
  prefix: string;
}

export const directPackages: readonly ApprovedPackage[] = [
  { name: "react", version: "19.3.1", licence: "MIT", reach: "runtime" },
  { name: "react-dom", version: "19.3.1", licence: "MIT", reach: "runtime" },
  { name: "typescript", version: "7.1.2", licence: "Apache-2.0", reach: "development" },
  { name: "vite", version: "7.3.8", licence: "MIT", reach: "development" },
  { name: "@biomejs/biome", version: "2.6.12", licence: "MIT OR Apache-2.0", reach: "development" },
  { name: "@playwright/test", version: "1.66.1", licence: "Apache-2.0", reach: "development" },
  { name: "@types/react", version: "19.3.4", licence: "MIT", reach: "development" },
  { name: "@types/react-dom", version: "19.3.0", licence: "MIT", reach: "development" },
  { name: "@types/node", version: "26.6.12", licence: "MIT", reach: "development" },
];

export const broughtInPackages: readonly ApprovedPackage[] = [
  { name: "scheduler", version: "0.28.0", licence: "MIT", reach: "runtime" },
  { name: "esbuild", version: "0.28.2", licence: "MIT", reach: "development" },
  { name: "rollup", version: "4.71.1", licence: "MIT", reach: "development" },
  { name: "@types/estree", version: "1.0.11", licence: "MIT", reach: "development" },
  { name: "postcss", version: "8.5.35", licence: "MIT", reach: "development" },
  { name: "nanoid", version: "3.3.20", licence: "MIT", reach: "development" },
  { name: "picomatch", version: "4.0.7", licence: "MIT", reach: "development" },
  { name: "tinyglobby", version: "0.2.17", licence: "MIT", reach: "development" },
  { name: "fdir", version: "6.5.0", licence: "MIT", reach: "development" },
  { name: "picocolors", version: "1.1.1", licence: "ISC", reach: "development" },
  { name: "source-map-js", version: "1.3.0", licence: "BSD-3-Clause", reach: "development" },
  { name: "playwright", version: "1.66.1", licence: "Apache-2.0", reach: "development" },
  { name: "playwright-core", version: "1.66.1", licence: "Apache-2.0", reach: "development" },
  { name: "csstype", version: "3.2.4", licence: "MIT", reach: "development" },
  { name: "undici-types", version: "8.9.0", licence: "MIT", reach: "development" },
];

// Native programs, one optional package for each platform. Each has the exact
// version that its parent requires.
export const platformFamilies: readonly PlatformFamily[] = [
  { parent: "typescript", prefix: "@typescript/typescript-" },
  { parent: "rollup", prefix: "@rollup/rollup-" },
  { parent: "esbuild", prefix: "@esbuild/" },
  { parent: "@biomejs/biome", prefix: "@biomejs/cli-" },
];

// The one platform package outside the families (macOS only).
export const fsevents = { name: "fsevents", version: "2.3.3" } as const;

// ADR 0004 §3.1: one of these, or a choice that includes one of them.
export const allowedLicences: readonly string[] = [
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
];

// ADR 0004 §3.2: platform packages are MIT or Apache-2.0, alone or as a choice.
export const platformLicences: readonly string[] = ["MIT", "Apache-2.0"];

export const packagesWithInstallScript: readonly string[] = ["esbuild", "fsevents"];

export const approvedCounts = { direct: 9, required: 24, platform: 84 } as const;
