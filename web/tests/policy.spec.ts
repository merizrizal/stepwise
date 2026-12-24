// The production build in Chrome, under the content policy of ADR 0004 §3.9,
// and the proof that the recorder of the shared test base finds what it must.

import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  contentPolicy,
  type Preview,
  type PreviewOptions,
  startPreview,
} from "./support/preview.ts";
import { test as base, expect, type Recorder, record } from "./support/test.ts";

interface StandIn {
  origin: string;
  // Method and path of each request it was asked for.
  asked: string[];
}

interface Bench {
  // Serves the build, or a changed copy of it.
  serve(
    options: Omit<PreviewOptions, "directory">,
    change?: (directory: string) => Promise<void>,
  ): Promise<Preview>;
  // Opens an origin in a browser context of its own. Its recorder only records:
  // the automatic check looks at the context of the test.
  open(origin: string): Promise<{ page: Page; recorder: Recorder }>;
  // Starts a small server that answers everything with a picture.
  startStandIn(): Promise<StandIn>;
}

// What a test starts or writes with the bench is gone after it, also when the
// test fails.
const test = base.extend<{ bench: Bench }>({
  bench: async ({ browser, servedDirectory }, use) => {
    const cleanups: (() => Promise<void>)[] = [];
    await use({
      async serve(options, change) {
        let directory = servedDirectory;
        if (change) {
          directory = await mkdtemp(join(tmpdir(), "stepwise-build-"));
          cleanups.push(() => rm(directory, { recursive: true, force: true }));
          await cp(servedDirectory, directory, { recursive: true });
          await change(directory);
        }
        const preview = await startPreview({ ...options, directory });
        cleanups.push(() => preview.close());
        return preview;
      },
      async open(origin) {
        const context = await browser.newContext();
        cleanups.push(() => context.close());
        const recorder = await record(context, origin);
        const page = await context.newPage();
        await page.goto(origin);
        return { page, recorder };
      },
      async startStandIn() {
        const asked: string[] = [];
        const server = createServer((request, response) => {
          asked.push(`${request.method} ${request.url}`);
          response.setHeader("Content-Type", "image/svg+xml");
          response.end('<svg xmlns="http://www.w3.org/2000/svg"/>');
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        cleanups.push(async () => {
          server.closeAllConnections();
          await new Promise((resolve) => server.close(resolve));
        });
        const { port } = server.address() as AddressInfo;
        return { origin: `http://127.0.0.1:${port}`, asked };
      },
    });
    for (const cleanup of cleanups.reverse()) {
      await cleanup();
    }
  },
});

async function addToPage(directory: string, markup: string): Promise<void> {
  const path = join(directory, "index.html");
  const html = await readFile(path, "utf8");
  expect(html).toContain("</body>");
  await writeFile(
    path,
    html.replace("</body>", () => `${markup}</body>`),
  );
}

// React marks the element it was given. An empty page looks the same with and
// without a script, so this is how a test knows that the app has started.
async function appHasStarted(page: Page): Promise<boolean> {
  return page
    .locator("#root")
    .evaluate((root) => Object.keys(root).some((key) => key.startsWith("__reactContainer")));
}

test("the page runs under the content policy", async ({ page, recorder }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  expect(await response?.headerValue("content-security-policy")).toBe(contentPolicy);
  await expect(page).toHaveTitle("Stepwise");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  expect(await appHasStarted(page)).toBe(true);
  expect(await recorder.findings()).toEqual([]);
  expect(recorder.consoleLines).toEqual([]);
});

test("the page asks its own origin for itself and for assets only", async ({
  page,
  preview,
  recorder,
}) => {
  await page.goto("/");
  const [first, ...others] = recorder.requests;
  expect(first).toEqual({ method: "GET", url: `${preview.origin}/` });
  expect(others.length).toBeGreaterThan(0);
  for (const { method, url } of others) {
    expect(method).toBe("GET");
    expect(url.startsWith(`${preview.origin}/assets/`), url).toBe(true);
  }
});

test("an unknown path is not answered with the page", async ({ preview }) => {
  const ask = (path: string) =>
    fetch(`${preview.origin}${path}`, {
      headers: { Accept: "text/html", Origin: "http://localhost" },
    });
  const page = await ask("/");
  expect(page.status).toBe(200);
  expect(page.headers.get("access-control-allow-origin")).toBeNull();
  for (const path of ["/unknown", "/map/", "/assets/missing-AAAAAAAA.js", "/api/v1/players/me"]) {
    const answer = await ask(path);
    expect(answer.status, path).toBe(404);
    expect(await answer.text(), path).toBe("");
  }
});

test("an inline script is blocked and reported", async ({ bench }) => {
  const addScript = (directory: string) =>
    addToPage(directory, '<script>document.documentElement.dataset.trace = "left";</script>');
  const trace = (page: Page) => page.locator("html").getAttribute("data-trace");

  const { origin } = await bench.serve({}, addScript);
  const { page, recorder } = await bench.open(origin);
  expect(await appHasStarted(page)).toBe(true);
  expect(await trace(page)).toBeNull();
  expect(await recorder.findings()).toEqual(["policy violation: script-src-elem blocked inline"]);

  // The same page without the policy: the script would have left its trace.
  const open = await bench.serve({ withoutPolicy: true }, addScript);
  const control = await bench.open(open.origin);
  expect(await trace(control.page)).toBe("left");
  expect(await control.recorder.findings()).toEqual([]);
});

test("a request to another origin is reported", async ({ bench }) => {
  const other = await bench.startStandIn();
  const addPicture = (directory: string) =>
    addToPage(directory, `<img src="${other.origin}/picture.svg">`);

  // Without the policy, which would block the request first.
  const { origin } = await bench.serve({ withoutPolicy: true }, addPicture);
  const { recorder } = await bench.open(origin);
  expect(await recorder.findings()).toEqual([`another origin: GET ${other.origin}/picture.svg`]);
  expect(other.asked).toEqual(["GET /picture.svg"]);
});

test("an uncaught error is reported", async ({ bench }) => {
  const { origin } = await bench.serve({}, async (directory) => {
    const fault = 'Promise.reject(new Error("second"));\nthrow new Error("first");\n';
    await writeFile(join(directory, "assets", "fault.js"), fault);
    await addToPage(directory, '<script src="/assets/fault.js"></script>');
  });
  const { recorder } = await bench.open(origin);
  expect(await recorder.findings()).toEqual([
    "uncaught error: Error: first",
    "uncaught error: Error: second",
  ]);
});

test("only the paths of the API reach the given server", async ({ bench }) => {
  const api = await bench.startStandIn();
  const { origin } = await bench.serve({ api: api.origin });
  const ask = async (method: string, path: string) =>
    (await fetch(`${origin}${path}`, { method })).status;

  expect(await ask("GET", "/healthz")).toBe(200);
  expect(await ask("POST", "/api/v1/players")).toBe(200);
  expect(await ask("GET", "/")).toBe(200);
  expect(await ask("GET", "/unknown")).toBe(404);
  expect(await ask("GET", "/api/v2/players")).toBe(404);
  expect(api.asked).toEqual(["GET /healthz", "POST /api/v1/players"]);
});
