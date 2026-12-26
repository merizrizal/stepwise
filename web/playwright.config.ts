import { defineConfig } from "@playwright/test";

// The browser tests run the production build in the installed Google Chrome.
// No browser is downloaded. They do not build: "npm run build" comes first.
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  // Once for each run, before the workers start and outside the time limit of a test.
  globalSetup: "./tests/support/build-commands.ts",
  outputDir: "test-results",
  // Tests of one file run side by side too, so none can rely on another.
  fullyParallel: true,
  forbidOnly: true,
  // A second try would hide a race.
  retries: 0,
  // Writes to the terminal only.
  reporter: "list",
  use: {
    channel: "chrome",
    trace: "off",
    video: "off",
    screenshot: "off",
    launchOptions: {
      // Playwright starts Chrome without its sandbox unless this is set.
      chromiumSandbox: true,
      // Every host but the loopback address is unknown to this Chrome, so that
      // neither a page nor Chrome itself reaches another one by name.
      args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"],
    },
  },
});
