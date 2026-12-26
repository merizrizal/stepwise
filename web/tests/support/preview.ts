// Serves a production build to the browser tests, with the content policy that
// the app must work under. Test tooling only; it is not part of the build.

import { existsSync } from "node:fs";
import { isIPv6 } from "node:net";
import { join } from "node:path";
import { preview } from "vite";

// The policy of ADR 0004 §3.9, word for word. Never loosen it for a test.
export const contentPolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
  "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; " +
  "frame-ancestors 'none'";

export interface PreviewOptions {
  // The build output to serve, as an absolute path.
  directory: string;
  // The origin that answers /api/v1 and /healthz. Without it they are unknown
  // paths, so that no test reaches a server that it did not start.
  api?: string;
  // Only for a test that needs a page to do what the policy forbids.
  withoutPolicy?: boolean;
  // Where to listen. Only the review command gives one. Without it the address is
  // 127.0.0.1 and the system chooses a free port.
  listen?: { host: string; port?: number };
}

export interface Preview {
  origin: string;
  close(): Promise<void>;
}

export async function startPreview(options: PreviewOptions): Promise<Preview> {
  if (!existsSync(join(options.directory, "index.html"))) {
    throw new Error(`There is no build in ${options.directory}. Run "npm run build" first.`);
  }
  const host = options.listen?.host ?? "127.0.0.1";
  const server = await preview({
    // Nothing comes from vite.config.ts: Vite would take over the proxy of the
    // development server.
    configFile: false,
    envDir: false,
    logLevel: "error",
    root: options.directory,
    build: { outDir: options.directory },
    // Without this an unknown path is answered with the page.
    appType: "mpa",
    preview: {
      host,
      // With 0 the system chooses a free port, which nobody can take in between.
      port: options.listen?.port ?? 0,
      strictPort: true,
      cors: false,
      headers: options.withoutPolicy ? {} : { "Content-Security-Policy": contentPolicy },
      proxy: options.api === undefined ? {} : { "/api/v1": options.api, "/healthz": options.api },
    },
  });
  const address = server.httpServer.address();
  if (address === null || typeof address === "string") {
    await server.close();
    throw new Error("The preview server has no port.");
  }
  const name = isIPv6(host) ? `[${host}]` : host;
  return { origin: `http://${name}:${address.port}`, close: () => server.close() };
}
