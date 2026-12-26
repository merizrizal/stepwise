import { defineConfig } from "vite";

// A stepwiseserver started by hand with its default port. Development only.
const localServer = "http://127.0.0.1:8080";

export default defineConfig({
  base: "/",
  // The app reads no environment variable: Vite would write it into the public
  // files. Without a directory, Vite does not look for .env files.
  envDir: false,
  // Files in a public directory would be copied without a hash in their name.
  publicDir: false,
  esbuild: {
    jsx: "automatic",
  },
  build: {
    assetsInlineLimit: 0,
    sourcemap: false,
    // The polyfill would add a request of its own to the page.
    modulePreload: { polyfill: false },
  },
  server: {
    proxy: {
      "/api/v1": localServer,
      "/healthz": localServer,
    },
  },
});
