import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// The web app's own aliases (see vite.config.ts), so its files load in tests as they are.
export default defineConfig({
  resolve: { alias: { "@core": at("./src/core"), "@": at("./web/src") } },
  test: { root: ".", include: ["test/**/*.test.ts"] },
});
