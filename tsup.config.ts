import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;

export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  outDir: "dist",
  clean: false, // vite writes dist/web first; keep it
  banner: { js: "#!/usr/bin/env node" },
  // /api/health reports it, so the VS Code extension can tell an older server on the port from its own.
  define: { __COGNITUNE_VERSION__: JSON.stringify(version) },
});
