import { execFileSync } from "node:child_process";
import { NativeOutputError, type Agent, type AgentRequest } from "./index.js";
import { agentHome, runCli } from "./cli.js";

/**
 * Claude Code: `claude -p` headless with read-only tools. Uses the user's Claude Code login.
 * It runs from a folder under the cognitune home, not from the repo, with the repo added as a
 * readable dir and session saving off: a call started in the repo would leave a transcript in
 * that repo's Claude Code session list for every lens, quiz and tutor turn.
 */
export class ClaudeCliAgent implements Agent {
  readonly name = "Claude Code CLI";

  /** Runs with read-only tools on the project folder. */
  canRead(): boolean {
    return true;
  }
  private schemas?: boolean;

  constructor(
    private readonly command: string,
    private readonly model: string,
    private readonly timeoutMs: number,
    private readonly planModel = "",
  ) {}

  /** `--json-schema` arrived in a 2.x release; older CLIs reject the flag. Checked once, from `--help`. */
  canEnforceSchemas(): boolean {
    if (this.schemas === undefined) {
      try {
        this.schemas = execFileSync(this.command, ["--help"], { encoding: "utf8", timeout: 10_000 }).includes("--json-schema");
      } catch {
        return false; // a slow or failed --help says nothing about the flag: ask again next time
      }
    }
    return this.schemas;
  }

  /**
   * With `req.schema`, the CLI enforces it and returns `{"structured_output": ...}` in its JSON
   * result; the reply is that object as JSON text, so it is read like any other reply.
   */
  async complete(req: AgentRequest): Promise<string> {
    const system = `${req.system}\n\nThe project folder is ${req.cwd}. File paths in this task are relative to it.`;
    const args = ["-p", "--output-format", req.schema ? "json" : "text", "--no-session-persistence", "--tools", "Read", "Grep", "Glob",
      "--add-dir", req.cwd, "--append-system-prompt", system];
    if (req.schema) args.push("--json-schema", JSON.stringify(req.schema));
    const model = req.role === "plan" && this.planModel ? this.planModel : this.model;
    if (model) args.push("--model", model);
    // With a schema the CLI reports failures as a JSON result and exits 1: keep it to tell the kinds apart.
    const out = await runCli(this.command, args, { cwd: agentHome(), stdin: req.prompt, timeoutMs: req.timeoutMs ?? this.timeoutMs, keepFailedOutput: !!req.schema });
    return req.schema ? structuredOutput(out) : out;
  }
}

/**
 * The `structured_output` of `claude -p --output-format json`, as JSON text. An API failure (bad
 * model, login, quota: `terminal_reason: "api_error"`) is a plain Error, since asking again the
 * prompted way would fail the same way; any other failure or a result without data is a
 * NativeOutputError, so the caller can ask again without the schema.
 */
export function structuredOutput(stdout: string): string {
  let result: { is_error?: boolean; result?: unknown; structured_output?: unknown; terminal_reason?: string; api_error_status?: number };
  try {
    result = JSON.parse(stdout);
  } catch {
    throw new NativeOutputError(`not a JSON result: ${stdout.slice(0, 200)}`);
  }
  const why = String(result.result ?? "").slice(0, 300);
  if (result.terminal_reason === "api_error" || result.api_error_status) throw new Error(`claude failed (${result.api_error_status ?? "api error"}): ${why}`);
  if (result.is_error) throw new NativeOutputError(`error result: ${why}`);
  if (result.structured_output === undefined || result.structured_output === null) throw new NativeOutputError("no structured_output in the result");
  return JSON.stringify(result.structured_output);
}
