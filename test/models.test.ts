import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { clearModelCache, COPILOT_MODELS, listModels, parseCodexCatalog, testModel } from "../src/core/agent/models.js";
import { DEFAULT_SETTINGS, Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";
import type { Settings } from "../src/core/types.js";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "ct-models-")));
process.env.COGNITUNE_HOME = join(dir, "home");

/** A fake CLI: a shell script that runs `body`. */
function script(name: string, body: string): string {
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\n${body}\n`);
  chmodSync(p, 0o755);
  return p;
}

const CATALOG = JSON.stringify({
  models: [
    { slug: "hidden-one", display_name: "Hidden", visibility: "hide", priority: 1 },
    { slug: "second", display_name: "Second", visibility: "list", priority: 3 },
    { slug: "first", display_name: "First", visibility: "list", priority: 2 },
  ],
});

const settings = (over: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...over });

beforeEach(() => clearModelCache());

describe("parseCodexCatalog", () => {
  it("keeps the models Codex lists, in its priority order", () => {
    expect(parseCodexCatalog(CATALOG)).toEqual([{ id: "first", label: "First" }, { id: "second", label: "Second" }]);
  });
  it("throws on a shape it does not know", () => {
    expect(() => parseCodexCatalog("{}")).toThrow();
    expect(() => parseCodexCatalog("not json")).toThrow();
  });
});

describe("listModels", () => {
  it("codex: from `debug models`, cached until a refresh", async () => {
    const count = join(dir, "count");
    writeFileSync(count, "");
    const cmd = script("codex-ok", `[ "$1 $2" = "debug models" ] || exit 2\necho x >> ${count}\ncat <<'J'\n${CATALOG}\nJ`);
    const s = settings({ "agent.codexCommand": cmd });
    const a = await listModels("codex", s);
    expect(a).toMatchObject({ source: "cli", models: [{ id: "first" }, { id: "second" }] });
    expect(a.error).toBeUndefined();
    await listModels("codex", s);
    expect(readFileSync(count, "utf8").trim().split("\n")).toHaveLength(1);
    await listModels("codex", s, { refresh: true });
    expect(readFileSync(count, "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("codex: a failing command gives an empty list with the error, not a throw", async () => {
    const s = settings({ "agent.codexCommand": script("codex-bad", "echo 'unknown command' >&2\nexit 1") });
    const l = await listModels("codex", s);
    expect(l.models).toEqual([]);
    expect(l.error).toMatch(/unknown command/);
  });

  it("claude and copilot: fixed lists; sdk without a key: an error", async () => {
    expect((await listModels("claude", settings({}))).models.map((m) => m.id)).toContain("opus");
    expect((await listModels("copilot", settings({}))).models).toEqual(COPILOT_MODELS);
    const key = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const l = await listModels("sdk", settings({}));
      expect(l.models).toEqual([]);
      expect(l.error).toMatch(/ANTHROPIC_API_KEY/);
    } finally {
      if (key) process.env.ANTHROPIC_API_KEY = key;
    }
  });
});

describe("testModel", () => {
  it("copilot: the CLI's own error when the model is refused, ok when it answers", async () => {
    const bad = settings({ "agent.copilotCommand": script("copilot-bad", `echo 'Execution failed: Model "x" is not available.'\nexit 1`) });
    const r = await testModel("copilot", bad, "x");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/is not available/);
    const good = settings({ "agent.copilotCommand": script("copilot-ok", "echo OK") });
    expect(await testModel("copilot", good, "auto")).toEqual({ ok: true });
  });
});

describe("routes", () => {
  it("reject an unknown provider and an empty model", async () => {
    const api = createApi(new Store(join(dir, "home")));
    expect((await api.request("/agent/models?provider=nope")).status).toBe(400);
    const res = await api.request("/agent/models/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "copilot", model: " " }) });
    expect(res.status).toBe(400);
    const ok = await api.request("/agent/models?provider=claude");
    expect((await ok.json()).source).toBe("aliases");
  });
});
