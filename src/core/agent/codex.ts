import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NativeOutputError, type Agent, type AgentRequest } from "./index.js";
import { strictSchema, stripNulls } from "./strict.js";
import { agentHome, modelFor, oneText, runCli } from "./cli.js";

/**
 * OpenAI Codex CLI: `codex exec -` reads the prompt from stdin, runs in the read-only sandbox,
 * and `-o` writes only the final message to a file (progress goes to stderr). Uses the
 * login saved by `codex login`. Codex has no system-prompt flag, so the system text leads the prompt.
 * It runs from the cognitune agent folder, not the repo, so its sessions don't land in the repo's
 * `codex resume` list; the read-only sandbox can still read the repo.
 */
export class CodexCliAgent implements Agent {
  readonly name = "Codex CLI";

  /** Runs with read-only tools on the project folder. */
  canRead(): boolean {
    return true;
  }

  private schemas: boolean | undefined;

  /** `exec --output-schema` makes Codex return the reply's JSON shape. Checked once, from `exec --help`. */
  canEnforceSchemas(): boolean {
    if (this.schemas === undefined) {
      // A failed or slow --help says nothing about the flag, so it is asked again, but at most once a minute: the
      // probe blocks, and asking on every call would stall each request behind it.
      if (Date.now() - this.probedAt < 60_000) return false;
      this.probedAt = Date.now();
      try {
        this.schemas = execFileSync(this.command, ["exec", "--help"], { encoding: "utf8", timeout: 10_000 }).includes("--output-schema");
      } catch {
        return false;
      }
    }
    return this.schemas;
  }
  private probedAt = 0;

  constructor(
    private readonly command: string,
    private readonly model: string,
    private readonly timeoutMs: number,
    private readonly planModel = "",
  ) {}

  async complete(req: AgentRequest): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), "cognitune-codex-"));
    const out = join(dir, "last.md");
    const args = ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--cd", agentHome(), "--output-last-message", out];
    const model = modelFor(req, this.model, this.planModel);
    if (model) args.push("--model", model);
    // A schema Codex can take goes in a file; one it cannot (a map field) is left to the prompt, which always carries the shape.
    const strict = req.schema ? strictSchema(req.schema) : null;
    if (strict) {
      const file = join(dir, "schema.json");
      writeFileSync(file, JSON.stringify(strict));
      args.push("--output-schema", file);
    }
    args.push("-");
    try {
      let text: string;
      try {
        const stdout = await runCli(this.command, args, { cwd: agentHome(), stdin: oneText(req), timeoutMs: req.timeoutMs ?? this.timeoutMs });
        try {
          text = readFileSync(out, "utf8");
        } catch {
          text = stdout;
        }
      } catch (e) {
        // The API refused the schema: the caller asks again without it. Timeouts and login errors stay failures.
        const msg = e instanceof Error ? e.message : String(e);
        if (strict && /invalid_json_schema|response_format|output.schema/i.test(msg)) throw new NativeOutputError(`schema refused: ${msg.slice(0, 300)}`);
        throw e;
      }
      if (!strict) return text;
      try {
        return JSON.stringify(stripNulls(JSON.parse(text)));
      } catch {
        return text; // not bare JSON: the caller pulls the object out and checks it
      }
    } finally {
      // The folder was made for this call only.
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
