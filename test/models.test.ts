import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { clearModelCache, COPILOT_MODELS, listModels, parseCodexCatalog, parseCopilotModels, testModel } from "../src/core/agent/models.js";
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

const COPILOT_ANSWER = '```json\n{"providers":[{"provider":"Anthropic","models":[{"id":"claude-opus-5.5","name":"Claude Opus 5.5"},{"id":"auto"}]},{"provider":"OpenAI","models":[{"id":"gpt-6-sol","name":"GPT-6 Sol"},{"id":"rm -rf /","name":"bad"},{"id":"claude-opus-5.5"}]}]}\n```';

describe("parseCopilotModels", () => {
  it("takes the list from a fenced answer: auto and fusion first, no repeats, nothing that is not an id", () => {
    expect(parseCopilotModels(COPILOT_ANSWER)).toEqual([
      { id: "auto", label: "Let Copilot pick", group: "Copilot" },
      { id: "fusion", label: "Copilot Fusion (picks or combines models)", group: "Copilot" },
      { id: "claude-opus-5.5", label: "Claude Opus 5.5", group: "Anthropic" },
      { id: "gpt-6-sol", label: "GPT-6 Sol", group: "OpenAI" },
    ]);
  });
  it("throws on prose, another shape or no models", () => {
    expect(() => parseCopilotModels("I cannot do that.")).toThrow();
    expect(() => parseCopilotModels('{"models":[]}')).toThrow();
    expect(() => parseCopilotModels('{"providers":[{"provider":"X","models":[]}]}')).toThrow(/no models/);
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

  it("copilot: asks Copilot, again when an answer has no list (3 tries), grouped by provider", async () => {
    const count = join(dir, "count-cp");
    writeFileSync(count, "");
    // The first two answers are prose; the third is the list.
    const cmd = script("copilot-third", `echo x >> ${count}
[ $(wc -l < ${count}) -lt 3 ] && { echo "I cannot list models."; exit 0; }
cat <<'J'
${COPILOT_ANSWER}
J`);
    const l = await listModels("copilot", settings({ "agent.copilotCommand": cmd }));
    expect(readFileSync(count, "utf8").trim().split("\n")).toHaveLength(3);
    expect(l.source).toBe("asked");
    expect(l.error).toBeUndefined();
    expect(l.models.map((m) => `${m.group}/${m.id}`)).toEqual(["Copilot/auto", "Copilot/fusion", "Anthropic/claude-opus-5.5", "OpenAI/gpt-6-sol"]);
  });

  it("copilot: three failed answers fall back to the built-in list, with why", async () => {
    const count = join(dir, "count-cp2");
    writeFileSync(count, "");
    const l = await listModels("copilot", settings({ "agent.copilotCommand": script("copilot-no", `echo x >> ${count}
echo 'not logged in' >&2
exit 1`) }));
    expect(readFileSync(count, "utf8").trim().split("\n")).toHaveLength(3);
    expect(l).toMatchObject({ source: "suggested", models: COPILOT_MODELS });
    expect(l.error).toMatch(/not logged in/);
  });

  it("a fetched list is kept on disk until Refresh, across restarts; a failed one is not", async () => {
    const file = join(dir, "cache", "models.json");
    const count = join(dir, "count-disk");
    writeFileSync(count, "");
    const s = settings({ "agent.codexCommand": script("codex-disk", `echo x >> ${count}
cat <<'J'
${CATALOG}
J`) });
    const runs = () => readFileSync(count, "utf8").trim().split("\n").filter(Boolean).length;
    const a = await listModels("codex", s, { cacheFile: file });
    expect(a.fetchedAt).toBeTruthy();
    clearModelCache(); // a restart
    const b = await listModels("codex", s, { cacheFile: file });
    expect(runs()).toBe(1);
    expect(b).toEqual(a);
    await listModels("codex", s, { cacheFile: file, refresh: true });
    expect(runs()).toBe(2);
    await listModels("codex", settings({ "agent.codexCommand": script("codex-fail", "exit 1") }), { cacheFile: file });
    expect(Object.keys(JSON.parse(readFileSync(file, "utf8")))).toEqual([`codex:${s["agent.codexCommand"]}`]);
  });

  it("claude: its aliases; sdk without a key: an error", async () => {
    expect((await listModels("claude", settings({}))).models.map((m) => m.id)).toContain("opus");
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
