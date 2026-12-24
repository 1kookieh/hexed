/** The screens as a web page with sample data: "npx vite -c scripts/web.config.ts", and "build" for the prototype. */
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const from = (path: string): string => resolve(import.meta.dirname, "..", path);

export default defineConfig(({ command }) => ({
  root: from("src/renderer"),
  base: "./",
  mode: command === "build" ? "sample" : "development",
  plugins: [react()],
  server: { port: 5199, strictPort: true },
  build: { outDir: from(".cache/web"), emptyOutDir: true, target: "es2024" },
}));
