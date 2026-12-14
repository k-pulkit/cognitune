import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { adapterFor } from "../src/core/agent/index.js";
import { DEFAULT_SETTINGS } from "../src/core/store.js";
import type { Settings } from "../src/core/types.js";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "ct-plan-")));
process.env.COGNITUNE_HOME = join(dir, "home");

/** A fake CLI that prints its arguments, so a test can see the model a call asked for. */
function echo(name: string): string {
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\necho "$@"\n`);
  chmodSync(p, 0o755);
  return p;
}

const s = (over: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...over });
const req = (role?: "plan") => ({ system: "s", prompt: "p", cwd: dir, ...(role ? { role } : {}) });

describe("plan models for Codex and Copilot", () => {
  it("codex: plan calls use the planning model, writes the writer model", async () => {
    const a = adapterFor("codex", s({ "agent.codexCommand": echo("codex"), "agent.codexModel": "writer-m", "agent.codexPlanModel": "planner-m" }));
    expect(await a.complete(req("plan"))).toContain("--model planner-m");
    expect(await a.complete(req())).toContain("--model writer-m");
  });

  it("copilot: the same, and an empty planning model falls back to the writer", async () => {
    const cmd = echo("copilot");
    const a = adapterFor("copilot", s({ "agent.copilotCommand": cmd, "agent.copilotModel": "writer-m", "agent.copilotPlanModel": "planner-m" }));
    expect(await a.complete(req("plan"))).toContain("--model=planner-m");
    expect(await a.complete(req())).toContain("--model=writer-m");
    const b = adapterFor("copilot", s({ "agent.copilotCommand": cmd, "agent.copilotModel": "writer-m" }));
    expect(await b.complete(req("plan"))).toContain("--model=writer-m");
  });

  it("a Test call with a model uses only that model, even for a plan call", async () => {
    const a = adapterFor("codex", s({ "agent.codexCommand": echo("codex2"), "agent.codexPlanModel": "planner-m" }), "typed-m");
    expect(await a.complete(req("plan"))).toContain("--model typed-m");
  });
});
