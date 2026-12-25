import { execFileSync } from "node:child_process";
import { BACKEND_SETTINGS, providerOrder, type AgentInfo, type ModelProvider, type Settings } from "../types.js";
import { ClaudeCliAgent } from "./claude.js";
import { CodexCliAgent } from "./codex.js";
import { CopilotCliAgent } from "./copilot.js";
import { FakeAgent } from "./fake.js";
import { SdkAgent } from "./sdk.js";

export interface AgentRequest {
  /** The task's name (logs and the fake agent); the model sees only system and prompt. */
  task?: string;
  system: string;
  prompt: string;
  /** Folder the agent may read (claude CLI only; the SDK gets file text in the prompt). */
  cwd: string;
  /** "plan" = outline the work (a stronger model if one is set); default = write. */
  role?: "plan" | "write";
  /** A JSON Schema the reply must match. Only sent to an agent whose canEnforceSchemas() is true. */
  schema?: Record<string, unknown>;
  /** A longer time limit for this call (an agent reading many files); default: the agent's own. */
  timeoutMs?: number;
}

/** One model call, text in, text out. Adapters hide how the model is reached. */
export interface Agent {
  readonly name: string;
  complete(req: AgentRequest): Promise<string>;
  /** True when the agent enforces `req.schema` itself; its reply is then the JSON object as text. */
  canEnforceSchemas?(): boolean;
  /** True when the agent can open project files itself (read-only tools), so a prompt may list files instead of pasting them. */
  canRead?(): boolean;
}

/**
 * A native structured call that ran but gave no usable data (an error result, no data field).
 * The caller may ask again the prompted way; other errors (timeouts, login) are real failures.
 */
export class NativeOutputError extends Error {}

function hasCommand(cmd: string): boolean {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore", timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

export type Provider = ModelProvider;
export interface HelperChoice {
  id: Provider | "fake";
  label: string;
}

/** One backend's command, writer and planner from settings; `model` (a Test call) writes alone, with no planner. */
function backend(id: Provider, s: Settings, model?: string) {
  const k = BACKEND_SETTINGS[id];
  return { command: k.command ? s[k.command] : "", model: model ?? s[k.model], plan: model ? "" : s[k.plan] };
}

/** The adapter for one provider; `model` replaces the configured writer model (a Test call). */
export function adapterFor(id: Provider, s: Settings, model?: string, timeoutMs = s["agent.timeoutSec"] * 1000): Agent {
  const b = backend(id, s, model);
  switch (id) {
    case "claude": return new ClaudeCliAgent(b.command, b.model, timeoutMs, b.plan);
    case "codex": return new CodexCliAgent(b.command, b.model, timeoutMs, b.plan);
    case "copilot": return new CopilotCliAgent(b.command, b.model, timeoutMs, b.plan);
    case "sdk": return new SdkAgent(b.model, timeoutMs, b.plan);
  }
}

/** "model x, plans with y" for the status line. */
function models(id: Provider, s: Settings): string {
  const b = backend(id, s);
  return `model ${b.model || (id === "sdk" ? "default" : "CLI default")}${b.plan ? `, plans with ${b.plan}` : ""}`;
}

/** What each provider needs. */
function providers(s: Settings, timeoutMs: number) {
  return [
    {
      id: "claude" as Provider,
      label: "Claude Code CLI",
      available: () => hasCommand(s["agent.claudeCommand"]),
      make: () => adapterFor("claude", s, undefined, timeoutMs),
      detail: `${s["agent.claudeCommand"]} -p, ${models("claude", s)}, read-only tools, your Claude Code login`,
      missing: `"${s["agent.claudeCommand"]}" not found. Install Claude Code and run it once to log in.`,
    },
    {
      id: "codex" as Provider,
      label: "Codex CLI",
      available: () => hasCommand(s["agent.codexCommand"]),
      make: () => adapterFor("codex", s, undefined, timeoutMs),
      detail: `${s["agent.codexCommand"]} exec, read-only sandbox, ${models("codex", s)}, your codex login`,
      missing: `"${s["agent.codexCommand"]}" not found. Install it (npm i -g @openai/codex) and run "codex login".`,
    },
    {
      id: "copilot" as Provider,
      label: "GitHub Copilot CLI",
      available: () => hasCommand(s["agent.copilotCommand"]),
      make: () => adapterFor("copilot", s, undefined, timeoutMs),
      detail: `${s["agent.copilotCommand"]} -p, read tool only, ${models("copilot", s)}, your GitHub login`,
      missing: `"${s["agent.copilotCommand"]}" not found. Install it (npm i -g @github/copilot) and log in once.`,
    },
    {
      id: "sdk" as Provider,
      label: "Anthropic API",
      available: () => !!process.env.ANTHROPIC_API_KEY,
      make: () => adapterFor("sdk", s, undefined, timeoutMs),
      detail: `${models("sdk", s)}, key from the ANTHROPIC_API_KEY environment variable`,
      missing: "Set ANTHROPIC_API_KEY in the environment, then restart cognitune.",
    },
  ];
}

/**
 * Pick the adapter from settings. CLIs use their own saved login, so cognitune never asks for or
 * stores a key. `auto` takes the first one found, in the order set in settings. `helpers` are the
 * providers the reading helper may use, best first: its own order when one is set.
 */
export function makeAgent(s: Settings): { agent: Agent | null; info: AgentInfo; helpers: HelperChoice[] } {
  const mode = process.env.COGNITUNE_AGENT || s["agent.mode"];
  const timeoutMs = s["agent.timeoutSec"] * 1000;
  const order = providerOrder(s["agent.order"]);
  const all = providers(s, timeoutMs).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const available = Object.fromEntries(all.map((p) => [p.id, p.available()]));
  if (mode === "fake") {
    return { helpers: [{ id: "fake", label: "fake" }], agent: new FakeAgent(), info: { mode, name: "fake", ready: true, detail: "Canned answers for tests and demos.", available } };
  }
  const pick = mode === "auto" ? all.find((p) => available[p.id]) : all.find((p) => p.id === mode && available[p.id]);
  const found = all.filter((p) => available[p.id]);
  const own = s["helper.order"] ? providerOrder(s["helper.order"]) : null;
  const helpers = (own ? found.sort((a, b) => own.indexOf(a.id) - own.indexOf(b.id)) : mode === "auto" ? found : pick ? [pick] : []).map(({ id, label }) => ({ id, label }));
  if (pick) return { helpers, agent: pick.make(), info: { mode, name: pick.label, ready: true, detail: pick.detail, available } };
  const wanted = all.find((p) => p.id === mode);
  const detail = wanted ? wanted.missing : "No model found. Install Claude Code, Codex or Copilot CLI, or set ANTHROPIC_API_KEY, then restart.";
  return { helpers, agent: null, info: { mode, name: "none", ready: false, detail, available } };
}
