// The base of every browser test. It serves the build under the content policy,
// and it fails a test on a policy violation, an uncaught error or a request to
// another origin, without being named in the test.

import { fileURLToPath } from "node:url";
import { type BrowserContext, test as base, expect } from "@playwright/test";
import { type Preview, startPreview } from "./preview.ts";

export { expect };

const buildDirectory = fileURLToPath(new URL("../../dist", import.meta.url));

export interface Recorder {
  // A request for /favicon.ico is not among them: Playwright hides it.
  requests: { method: string; url: string }[];
  consoleLines: string[];
  errors: string[];
  violations: { directive: string; blocked: string }[];
  // What must not happen in any test, one line for each case.
  findings(): Promise<string[]>;
}

// Records everything that the pages of a context do from now on. Call it before
// the first page is opened.
export async function record(context: BrowserContext, origin: string): Promise<Recorder> {
  const requests: Recorder["requests"] = [];
  const consoleLines: Recorder["consoleLines"] = [];
  const errors: Recorder["errors"] = [];
  const violations: Recorder["violations"] = [];

  context.on("request", (request) => {
    requests.push({ method: request.method(), url: request.url() });
  });
  context.on("console", (line) => {
    consoleLines.push(`${line.type()}: ${line.text()}`);
  });
  context.on("weberror", (webError) => {
    const error = webError.error();
    errors.push(`${error.name}: ${error.message}`);
  });

  // Only the page itself is told about a violation. The listener is there
  // before the first script or element of the page.
  const reportName = "reportPolicyViolation";
  await context.exposeBinding(reportName, (_source, directive: string, blocked: string) => {
    violations.push({ directive, blocked });
  });
  await context.addInitScript((name) => {
    window.addEventListener(
      "securitypolicyviolation",
      (event) => {
        Reflect.get(window, name)(event.effectiveDirective, event.blockedURI);
      },
      true,
    );
  }, reportName);

  return {
    requests,
    consoleLines,
    errors,
    violations,
    async findings() {
      // A page reports in turn. After an answer to a task that was started now,
      // everything that happened before has arrived here.
      for (const page of context.pages()) {
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
      }
      return [
        ...violations.map((one) => `policy violation: ${one.directive} blocked ${one.blocked}`),
        ...errors.map((one) => `uncaught error: ${one}`),
        ...requests
          .filter((one) => new URL(one.url).origin !== origin)
          .map((one) => `another origin: ${one.method} ${one.url}`),
      ];
    },
  };
}

interface TestFixtures {
  recorder: Recorder;
}

interface WorkerFixtures {
  servedDirectory: string;
  preview: Preview;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  servedDirectory: [buildDirectory, { option: true, scope: "worker" }],
  preview: [
    async ({ servedDirectory }, use) => {
      const preview = await startPreview({ directory: servedDirectory });
      await use(preview);
      await preview.close();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ preview }, use) => {
    await use(preview.origin);
  },
  recorder: [
    async ({ context, preview }, use) => {
      const recorder = await record(context, preview.origin);
      await use(recorder);
      expect(await recorder.findings(), "what no page may do").toEqual([]);
    },
    { auto: true },
  ],
});
