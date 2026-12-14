import Anthropic from "@anthropic-ai/sdk";
import type { ModelList, ModelOption, ModelProvider, Settings } from "../types.js";
import { agentHome, runCli } from "./cli.js";
import { adapterFor } from "./index.js";

/**
 * Copilot has no command that lists its models (only the interactive /model): its picker's models, in its order,
 * `auto` first. Every id here was accepted by `copilot --model <id>` on 2026-12-13 (Copilot CLI 1.0.125).
 * Fusion's High and Max tiers have no id of their own: they are picked inside Copilot.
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

/** Lists live until the server restarts (or a refresh): lineups change rarely. Keyed by provider and command. */
const cache = new Map<string, ModelList>();

export function clearModelCache(): void {
  cache.clear();
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).trim().slice(0, 300);

async function fetchList(provider: ModelProvider, s: Settings): Promise<ModelList> {
  switch (provider) {
    case "claude":
      return { provider, source: "aliases", models: CLAUDE_ALIASES };
    case "copilot":
      return { provider, source: "suggested", models: COPILOT_MODELS };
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
export async function listModels(provider: ModelProvider, s: Settings, o: { refresh?: boolean } = {}): Promise<ModelList> {
  const command = provider === "codex" ? s["agent.codexCommand"] : provider === "sdk" ? "" : provider;
  const key = `${provider}:${command}`;
  const hit = cache.get(key);
  if (hit && !o.refresh) return hit;
  const list = await fetchList(provider, s);
  cache.set(key, list);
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
