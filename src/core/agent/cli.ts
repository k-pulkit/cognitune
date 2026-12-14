import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AgentRequest } from "./index.js";

/** The task's instructions with the project folder named, as every CLI agent sends them. */
export const systemWithFolder = (req: AgentRequest) =>
  `${req.system}\n\nThe project folder is ${req.cwd}. File paths in this task are relative to it.`;

/** Instructions and input as one text, for a CLI that takes a single input. */
export const oneText = (req: AgentRequest) => `${systemWithFolder(req)}\n\n---\n\n${req.prompt}`;

/** The planner model for a "plan" call when one is set, else the writer model. */
export const modelFor = (req: AgentRequest, model: string, planModel?: string) => (req.role === "plan" && planModel ? planModel : model);

/**
 * The folder every model CLI runs from (~/.cognitune/agent). A CLI started inside the repo saves
 * its session under that repo, so every lens, quiz and tutor turn would show up in the user's
 * own `claude --resume` (or codex / copilot) list for that folder. Started here, they collect in
 * one place instead; the repo is passed as a readable dir.
 */
export function agentHome(): string {
  const dir = join(process.env.COGNITUNE_HOME || join(homedir(), ".cognitune"), "agent");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Run a CLI to completion and return stdout. The prompt goes on stdin when given (no argv size
 * limit). Rejects on a non-zero exit, with the tail of stderr, or on timeout.
 */
export function runCli(
  command: string,
  args: string[],
  /** `keepFailedOutput`: resolve with stdout on a non-zero exit too, when there is any (a CLI that reports its error as a JSON result). */
  opts: { cwd: string; stdin?: string; timeoutMs: number; env?: NodeJS.ProcessEnv; keepFailedOutput?: boolean },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      // A CLI that ignores SIGTERM would keep running (and spending) after the job has failed.
      setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); }, 5000).unref();
      reject(new Error(`model call timed out after ${Math.round(opts.timeoutMs / 1000)}s`));
    }, opts.timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 || (opts.keepFailedOutput && out.trim())) resolve(out);
      else reject(new Error(`${command} exited ${code}: ${(err || out).trim().slice(-600)}`));
    });
    // A CLI may exit without reading its input (an error at start-up): the write then fails with EPIPE, which must
    // not become an unhandled error. The exit code and stderr still say what went wrong.
    child.stdin.on("error", () => {});
    child.stdin.end(opts.stdin ?? "");
  });
}
