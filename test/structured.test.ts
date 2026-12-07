import { chmodSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ClaudeCliAgent, structuredOutput } from "../src/core/agent/claude.js";
import { FakeAgent } from "../src/core/agent/fake.js";
import { NativeOutputError, type Agent, type AgentRequest } from "../src/core/agent/index.js";
import { COMPLETE, jsonSchemaFor } from "../src/core/schemas.js";
import { askStructured } from "../src/core/structured.js";

const req = (task: string): AgentRequest => ({ system: `TASK: ${task}`, prompt: "Explain.", cwd: tmpdir() });

/** An agent that answers from a list and records every request. */
function scripted(replies: (string | Error)[], canEnforce?: boolean): Agent & { seen: AgentRequest[] } {
  const seen: AgentRequest[] = [];
  return {
    name: "scripted",
    seen,
    ...(canEnforce === undefined ? {} : { canEnforceSchemas: () => canEnforce }),
    async complete(r) {
      seen.push(r);
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return next ?? "";
    },
  };
}

describe("the box: prompted path (today's behaviour)", () => {
  it("asks once more with the problems listed, then uses the good reply", async () => {
    const a = scripted(['{"reply": ""}', '{"reply": "ok"}']);
    const r = await askStructured<{ reply: string }>(a, req("tutor"), ["tutor"]);
    expect(r.value.reply).toBe("ok");
    expect(r.text).toBe('{"reply": "ok"}');
    expect(a.seen[1].prompt).toContain("YOUR LAST REPLY COULD NOT BE USED: reply:");
  });

  it("fails after the second bad reply, and on no JSON at all", async () => {
    await expect(askStructured(scripted(['{"x": 1}', '{"x": 2}']), req("tutor"), ["tutor"])).rejects.toThrow(/expected shape: reply/);
    await expect(askStructured(scripted(["no json", "still none"]), req("tutor"), ["tutor"])).rejects.toThrow(/no valid JSON/);
  });
});

describe("the box: native path", () => {
  it("sends the task's schema to an agent that enforces schemas, for a complete task", async () => {
    const a = scripted(['{"reply":"hi"}'], true);
    const r = await askStructured<{ reply: string }>(a, req("tutor"), ["tutor"], { native: true });
    expect(r.value.reply).toBe("hi");
    expect(a.seen[0].schema).toEqual(jsonSchemaFor(["tutor"]));
  });

  it("stays prompted for an incomplete task, several tasks, the setting off, or an agent that cannot", async () => {
    const cases: [Agent & { seen: AgentRequest[] }, Parameters<typeof askStructured>[2], boolean][] = [
      [scripted(['{"outline":"a plan of ten chars"}'], true), ["plan"], false], // setting off
      [scripted(['{"reply":"hi"}'], false), ["tutor"], true], // agent says no
      [scripted(['{"reply":"hi"}']), ["tutor"], true], // agent without the method
      [scripted(['{"differences":["x"]}'], true), ["lensSketch"], true], // incomplete task
      [scripted(['{"reply":"hi","outline":"a plan of ten chars"}'], true), ["tutor", "plan"], true], // several tasks
    ];
    for (const [a, tasks, native] of cases) {
      await askStructured(a, req(tasks[0]), tasks, { native });
      expect(a.seen[0].schema).toBeUndefined();
    }
  });

  it("asks the prompted way when the native call gives no data; other errors are real", async () => {
    const a = scripted([new NativeOutputError("no structured_output"), '```json\n{"reply":"fallback"}\n```'], true);
    const r = await askStructured<{ reply: string }>(a, req("tutor"), ["tutor"], { native: true });
    expect(r.value.reply).toBe("fallback");
    expect(a.seen.map((s) => !!s.schema)).toEqual([true, false]);
    const b = scripted([new Error("model call timed out after 300s")], true);
    await expect(askStructured(b, req("tutor"), ["tutor"], { native: true })).rejects.toThrow(/timed out/);
    expect(b.seen).toHaveLength(1);
  });

  it("after a native failure the retry stays prompted (3 calls, not 4)", async () => {
    const a = scripted([new NativeOutputError("no data"), '{"reply":""}', '{"reply":"ok"}'], true);
    await askStructured(a, req("tutor"), ["tutor"], { native: true });
    expect(a.seen.map((s) => !!s.schema)).toEqual([true, false, false]);
  });

  it("does not ask the agent about schemas for a task that cannot go native", async () => {
    let asked = 0;
    const a = { name: "a", canEnforceSchemas: () => (asked++, true), complete: async () => '{"differences":["x"]}' };
    await askStructured(a, req("lensSketch"), ["lensSketch"], { native: true });
    expect(asked).toBe(0);
  });

  it("the retry after a bad native reply also carries the schema", async () => {
    const a = scripted(['{"reply":""}', '{"reply":"better"}'], true);
    await askStructured(a, req("tutor"), ["tutor"], { native: true });
    expect(a.seen.map((s) => !!s.schema)).toEqual([true, true]);
  });

  it("the fake agent's schema mode replies with bare JSON", async () => {
    const r = await askStructured<{ reply: string }>(new FakeAgent({ schemas: true }), req("tutor"), ["tutor"], { native: true });
    expect(r.text.startsWith("{")).toBe(true);
    expect(typeof r.value.reply).toBe("string");
  });
});

describe("schemas", () => {
  it("every complete task converts to an object schema with its required fields", () => {
    for (const t of COMPLETE) {
      const s = jsonSchemaFor([t])!;
      expect(s.type).toBe("object");
      expect(Array.isArray(s.required)).toBe(true);
      expect(s.$schema).toBeUndefined();
    }
    expect(jsonSchemaFor(["grade"])).toMatchObject({ required: ["grades"] });
  });

  it("a field the prompt sends only sometimes may come back null, as before the zod v4 move", async () => {
    const { problems } = await import("../src/core/schemas.js");
    expect(problems("shelveOne", { shelf: "s1", name: null, about: null })).toBeNull();
    expect(problems("grade", { grades: [{ qid: "q1", verdict: "right", misconception: null, modelAnswer: null }] })).toBeNull();
    expect(problems("walkcheck", { verdict: "right", feedback: "ok", misconception: null })).toBeNull();
    expect(problems("teachback", { score: 4, summary: null, right: [], missing: [], wrong: [] })).toBeNull();
  });

  it("an incomplete task or several tasks have no native schema", () => {
    expect(jsonSchemaFor(["lens"])).toBeNull();
    expect(jsonSchemaFor(["tutor", "plan"])).toBeNull();
  });
});

describe("Claude CLI adapter", () => {
  const cli = fileURLToPath(new URL("./fixtures/fake-claude.mjs", import.meta.url));
  chmodSync(cli, 0o755);
  const log = () => join(mkdtempSync(join(tmpdir(), "cognitune-claude-")), "calls.jsonl");
  const calls = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  afterEach(() => {
    for (const k of ["FAKE_CLAUDE_LOG", "FAKE_CLAUDE_MODE", "FAKE_CLAUDE_OLD"]) delete process.env[k];
  });

  it("knows from --help whether the CLI has --json-schema", () => {
    expect(new ClaudeCliAgent(cli, "", 10_000).canEnforceSchemas()).toBe(true);
    process.env.FAKE_CLAUDE_OLD = "1";
    expect(new ClaudeCliAgent(cli, "", 10_000).canEnforceSchemas()).toBe(false);
    expect(new ClaudeCliAgent("/no/such/claude", "", 10_000).canEnforceSchemas()).toBe(false);
  });

  it("a failed --help is not remembered as 'no flag'", () => {
    const a = new ClaudeCliAgent("/no/such/claude", "", 10_000);
    expect(a.canEnforceSchemas()).toBe(false);
    (a as unknown as { command: string }).command = cli; // the CLI is back (a cold start that timed out)
    expect(a.canEnforceSchemas()).toBe(true);
  });

  it("passes --json-schema and reads structured_output; without a schema, plain text as before", async () => {
    const file = (process.env.FAKE_CLAUDE_LOG = log());
    const a = new ClaudeCliAgent(cli, "", 10_000);
    const schema = jsonSchemaFor(["tutor"])!;
    expect(await a.complete({ ...req("tutor"), schema })).toBe('{"reply":"native"}');
    expect(await a.complete(req("tutor"))).toContain('"prompted"');
    const [native, plain] = calls(file);
    expect(native.args).toEqual(expect.arrayContaining(["--output-format", "json", "--json-schema", JSON.stringify(schema)]));
    expect(plain.args).toEqual(expect.arrayContaining(["--output-format", "text"]));
    expect(plain.args).not.toContain("--json-schema");
  });

  it("an error result (exit 1, like the real CLI) or a result without data is a NativeOutputError", async () => {
    const a = new ClaudeCliAgent(cli, "", 10_000);
    for (const mode of ["error", "nodata"]) {
      process.env.FAKE_CLAUDE_MODE = mode;
      await expect(a.complete({ ...req("tutor"), schema: jsonSchemaFor(["tutor"])! })).rejects.toBeInstanceOf(NativeOutputError);
    }
    expect(() => structuredOutput("not json")).toThrow(NativeOutputError);
  });

  it("falls back end to end: an error result, then the prompted reply", async () => {
    process.env.FAKE_CLAUDE_MODE = "error";
    const r = await askStructured<{ reply: string }>(new ClaudeCliAgent(cli, "", 10_000), req("tutor"), ["tutor"], { native: true });
    expect(r.value.reply).toBe("prompted");
  });

  it("an API failure (bad model, login) is a real error: no second paid call", async () => {
    const file = (process.env.FAKE_CLAUDE_LOG = log());
    process.env.FAKE_CLAUDE_MODE = "apierror";
    await expect(askStructured(new ClaudeCliAgent(cli, "", 10_000), req("tutor"), ["tutor"], { native: true })).rejects.toThrow(/claude failed \(404\): model not found/);
    expect(calls(file)).toHaveLength(1);
  });

  // Opt-in: one real call. COGNITUNE_TEST_CLAUDE=1 (uses your Claude Code login, a few cents).
  it.skipIf(!process.env.COGNITUNE_TEST_CLAUDE)("a real claude -p --json-schema call returns the task's shape", async () => {
    const a = new ClaudeCliAgent("claude", "haiku", 120_000);
    expect(a.canEnforceSchemas()).toBe(true);
    const r = await askStructured<{ verdict: string; feedback: string }>(
      a,
      { system: "TASK: walkcheck\nGrade the learner's answer about the code. Reply with verdict and feedback.", prompt: "CODE: total = a + b\nQUESTION: what is total?\nANSWER: the sum of a and b", cwd: tmpdir() },
      ["walkcheck"], { native: true },
    );
    expect(["right", "partial", "wrong"]).toContain(r.value.verdict);
    expect(r.value.feedback.length).toBeGreaterThan(0);
  }, 150_000);
});
