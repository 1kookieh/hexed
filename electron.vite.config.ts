import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";

/** Only the built page: the development server needs scripts inside the page. */
const policy: Plugin = {
  name: "content-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: [
          "default-src 'none'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "font-src 'self' data:",
          "img-src 'self' data: https://assets-bucket.deadlock-api.com https://avatars.steamstatic.com",
          "base-uri 'none'",
          "form-action 'none'",
        ].join("; "),
      },
      injectTo: "head-prepend",
    },
  ],
};

const from = (path: string): string => resolve(import.meta.dirname, path);

export default defineConfig({
  main: { build: { externalizeDeps: false, rollupOptions: { input: { index: from("src/main/index.ts") } } } },
  // A sandboxed renderer only loads a CommonJS preload.
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        input: { preload: from("src/main/preload.ts") },
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
  },
  renderer: {
    root: from("src/renderer"),
    plugins: [react(), policy],
    build: {
      rollupOptions: { input: from("src/renderer/index.html") },
    },
  },
});
