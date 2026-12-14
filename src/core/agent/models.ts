import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { ModelList, ModelOption, ModelProvider, Settings } from "../types.js";
import { agentHome, runCli } from "./cli.js";
import { adapterFor } from "./index.js";

/**
 * Copilot has no command that lists its models (only the interactive /model), so cognitune asks it (below). This is
 * the fallback when that fails: its picker's models, in its order, `auto` first. Every id here was accepted by
 * `copilot --model <id>` on 2026-12-13 (Copilot CLI 1.0.125). Fusion's High and Max tiers have no id of their own:
 * they are picked inside Copilot.
 */
export const COPILOT_MODELS: ModelOption[] = [
  { id: "auto", label: "Let Copilot pick" },
  { id: "fusion", label: "Copilot Fusion (picks or combines models)" },
  { id: "mai-code-2", label: "MAI Code 2" },
  { id: "mai-code-2-flash", label: "MAI Code 2 Flash" },
  { id: "claude-sonnet-5.5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5.5", label: "Claude Haiku 5.5" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
  { id: "gpt-6-luna", label: "GPT-6 Luna" },
  { id: "grok-4.7", label: "Grok 4.7" },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
  { id: "gpt-5.3-codex", label: "GPT-5.3-Codex" },
  { id: "gpt-5.6-luna", label: "GPT-5.6 Luna" },
  { id: "claude-haiku-4.5", label: "Claude Haiku 4.5 (retiring)" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash (retiring)" },
  { id: "grok-4.6", label: "Grok 4.6 (retiring)" },
  { id: "kimi-k3", label: "Kimi K3 (retiring)" },
  { id: "mai-code-1.1-flash", label: "MAI-Code-1.1-Flash (retiring)" },
];

/** Claude Code takes these aliases for the latest of each model, or a full model name. */
export const CLAUDE_ALIASES: ModelOption[] = [
  { id: "fable", label: "Fable (latest)" },
  { id: "opus", label: "Opus (latest)" },
  { id: "sonnet", label: "Sonnet (latest)" },
  { id: "haiku", label: "Haiku (latest)" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
];

/**
 * The models in `codex debug models` output, the ones Codex shows in its own picker, in its order.
 * A debug command's JSON may change between releases: any shape not expected throws.
 */
export function parseCodexCatalog(text: string): ModelOption[] {
  const data = JSON.parse(text) as { models?: unknown };
  if (!Array.isArray(data.models)) throw new Error("no models array in `codex debug models` output");
  type Raw = { slug?: unknown; display_name?: unknown; visibility?: unknown; priority?: unknown };
  return (data.models as Raw[])
    .filter((m) => typeof m.slug === "string" && m.visibility === "list")
    .sort((a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0))
    .map((m) => ({ id: m.slug as string, ...(typeof m.display_name === "string" ? { label: m.display_name } : {}) }));
}

/**
 * What Copilot is asked. Checked on 2026-12-14: three runs gave the same 30 ids, and `copilot --model` took every
 * one; it leaves out \`auto\` and \`fusion\`, which are added.
 */
export const COPILOT_LIST_PROMPT =
  'List every model id you (the GitHub Copilot CLI) can be run with via --model, grouped by provider. Reply with only JSON, no prose, no code fence, in exactly this shape: {"providers":[{"provider":"Anthropic","models":[{"id":"claude-sonnet-4.5","name":"Claude Sonnet 4.5"}]}]}';
const COPILOT_TRIES = 3;
/** Copilot's own choices, which it does not list. */
const COPILOT_EXTRAS: ModelOption[] = [
  { id: "auto", label: "Let Copilot pick", group: "Copilot" },
  { id: "fusion", label: "Copilot Fusion (picks or combines models)", group: "Copilot" },
];

/** Copilot's answer to COPILOT_LIST_PROMPT as options, grouped by provider, auto and fusion first. Throws on any other shape. */
export function parseCopilotModels(text: string): ModelOption[] {
  // A fence or a sentence around the JSON is tolerated: take the outermost object.
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("no JSON object in Copilot's answer");
  const data = JSON.parse(text.slice(a, b + 1)) as { providers?: unknown };
  if (!Array.isArray(data.providers)) throw new Error("no providers array in Copilot's answer");
  const seen = new Set(COPILOT_EXTRAS.map((m) => m.id));
  const models: ModelOption[] = [];
  for (const p of data.providers as { provider?: unknown; models?: unknown }[]) {
    if (!p || !Array.isArray(p.models)) continue;
    const group = typeof p.provider === "string" && p.provider.trim() ? p.provider.trim().slice(0, 40) : "Other";
    for (const m of p.models as { id?: unknown; name?: unknown }[]) {
      // An id is a word Copilot's --model takes: anything else is not a model id.
      if (typeof m?.id !== "string" || !/^[A-Za-z0-9][\w.:-]{0,79}$/.test(m.id) || seen.has(m.id)) continue;
      seen.add(m.id);
      models.push({ id: m.id, ...(typeof m.name === "string" && m.name.trim() ? { label: m.name.trim().slice(0, 80) } : {}), group });
    }
  }
  if (!models.length) throw new Error("Copilot's answer named no models");
  return [...COPILOT_EXTRAS, ...models];
}

/** Asks Copilot for its models, up to COPILOT_TRIES times until the answer has the shape. */
async function askCopilot(s: Settings): Promise<ModelOption[]> {
  let last: unknown;
  for (let i = 0; i < COPILOT_TRIES; i++) {
    try {
      const out = await runCli(s["agent.copilotCommand"], ["-p", COPILOT_LIST_PROMPT, "-s", "--no-ask-user", "--deny-tool=shell", "--deny-tool=write"], { cwd: agentHome(), timeoutMs: 90_000 });
      return parseCopilotModels(out);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/**
 * A fetched list is kept until Refresh: in memory, and in \`cacheFile\` (when given) so a restart does not fetch it
 * again (asking Copilot takes a few seconds). A failed fetch is kept only in memory, so the next start tries again.
 * Keyed by provider and command.
 */
const cache = new Map<string, ModelList>();

export function clearModelCache(): void {
  cache.clear();
}

function readCacheFile(file: string): Record<string, ModelList> {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, ModelList>) : {};
  } catch {
    return {};
  }
}

function writeCacheFile(file: string, key: string, list: ModelList): void {
  try {
    const all = readCacheFile(file);
    all[key] = list;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(all, null, 2));
  } catch {
    /* a cache that cannot be written only costs a fetch next start */
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).trim().slice(0, 300);

async function fetchList(provider: ModelProvider, s: Settings): Promise<ModelList> {
  switch (provider) {
    case "claude":
      return { provider, source: "aliases", models: CLAUDE_ALIASES };
    case "copilot":
      try {
        return { provider, source: "asked", models: await askCopilot(s) };
      } catch (e) {
        return { provider, source: "suggested", models: COPILOT_MODELS, error: `Copilot did not list its models (${message(e)}); showing the built-in list` };
      }
    case "codex":
      try {
        const out = await runCli(s["agent.codexCommand"], ["debug", "models"], { cwd: agentHome(), timeoutMs: 30_000 });
        return { provider, source: "cli", models: parseCodexCatalog(out) };
      } catch (e) {
        return { provider, source: "cli", models: [], error: `could not list Codex models: ${message(e)}` };
      }
    case "sdk":
      if (!process.env.ANTHROPIC_API_KEY) return { provider, source: "api", models: [], error: "Set ANTHROPIC_API_KEY to list the API's models." };
      try {
        const models: ModelOption[] = [];
        for await (const m of new Anthropic({ timeout: 30_000 }).models.list({ limit: 100 })) models.push({ id: m.id, label: m.display_name });
        return { provider, source: "api", models };
      } catch (e) {
        return { provider, source: "api", models: [], error: `could not list the API's models: ${message(e)}` };
      }
  }
}

/** The models a backend accepts. Never throws: a failed fetch comes back with `error` and Settings falls back to typing. */
export async function listModels(provider: ModelProvider, s: Settings, o: { refresh?: boolean; cacheFile?: string } = {}): Promise<ModelList> {
  const command = provider === "codex" ? s["agent.codexCommand"] : provider === "copilot" ? s["agent.copilotCommand"] : "";
  const key = `${provider}:${command}`;
  if (!o.refresh) {
    const hit = cache.get(key) ?? (o.cacheFile ? readCacheFile(o.cacheFile)[key] : undefined);
    if (hit && Array.isArray(hit.models)) {
      cache.set(key, hit);
      return hit;
    }
  }
  const list: ModelList = { ...(await fetchList(provider, s)), fetchedAt: new Date().toISOString() };
  cache.set(key, list);
  // Claude's aliases are built in: nothing to keep. A failed fetch is not kept on disk.
  if (o.cacheFile && !list.error && list.source !== "aliases") writeCacheFile(o.cacheFile, key, list);
  return list;
}

/** One tiny call through the backend with `model`, to see whether it is accepted. The error is the backend's own text. */
export async function testModel(provider: ModelProvider, s: Settings, model: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await adapterFor(provider, s, model, 60_000).complete({ task: "test-model", system: "Reply with the word OK and nothing else.", prompt: "OK?", cwd: agentHome() });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: message(e) };
  }
}
