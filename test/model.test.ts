import { chmodSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { ClaudeCliAgent, structuredOutput } from "../src/core/agent/claude.js";
import { FakeAgent } from "../src/core/agent/fake.js";
import { NativeOutputError, type Agent, type AgentRequest } from "../src/core/agent/index.js";
import { check, jsonSchema, renderShape, run, systemPrompt, type Task } from "../src/core/model.js";
import * as T from "../src/core/tasks.js";

const req = (task: string): AgentRequest => ({ task, system: "sys", prompt: "Explain.", cwd: tmpdir() });
const native = { cwd: tmpdir(), native: true };
const prompted = { cwd: tmpdir(), native: false };
const tutor = T.tutor(1, false);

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

describe("tasks: one schema gives the prompt shape, the native schema and the check", () => {
  it("renders each field with its description, and marks optional ones", () => {
    const t: Task = {
      name: "demo", instructions: "Do it.",
      output: z.object({
        title: z.string().describe("short title"),
        line: z.int().describe("the key line").optional(),
        tags: z.array(z.string().describe("one tag")).describe("1-3 items"),
        verdict: z.enum(["right", "wrong"]),
      }),
    };
    expect(renderShape(jsonSchema(t))).toBe(`{
  "title": "short title",
  "line": 1,   // the key line; optional
  "tags": ["one tag"],   // 1-3 items
  "verdict": "right|wrong"
}`);
    expect(systemPrompt(t)).toMatch(/^Do it\.\n\nReply with ONLY one JSON object[\s\S]*"title": "short title"/);
  });

  it("every task builds: a prompt with its shape and an object JSON Schema", () => {
    const all: Task[] = [
      T.lens(), T.lens({ sketch: true, trace: true, depth: "deep" }), T.lensPlan(), T.lensIntro({ sketch: true, trace: true }),
      T.lensSteps(), T.lensUpdate(), T.lensMore(), T.plan(T.quiz(3)), T.quiz(3), T.grade(), T.practice(2), T.review(),
      T.teachback(), tutor, T.walk(), T.walkPlan(), T.walkBlocks(), T.walkRevise(), T.walkcheck(), T.hunt(1), T.huntgrade(),
      T.path(), T.shelve(), T.shelveOne(),
      ...["tldr", "summary", "verdict", "intuition", "concepts", "gotchas", "alsoNoticed", "step:0"].map((block) => T.lensRevise({ block })),
    ];
    for (const t of all) {
      expect(jsonSchema(t).type, t.name).toBe("object");
      expect(systemPrompt(t), t.name).toContain("in this shape:\n{");
    }
    // Every text field tells the model what to write (a .describe() before .min() is lost in zod v4).
    const undescribed = (v: unknown, at: string): string[] => {
      if (!v || typeof v !== "object") return [];
      const o = v as Record<string, unknown>;
      const own = o.type === "string" && !o.enum && !o.description ? [at] : [];
      return [...own, ...Object.entries(o).filter(([k]) => k !== "propertyNames").flatMap(([k, x]) => undescribed(x, `${at}.${k}`))];
    };
    for (const t of all) expect(undescribed(jsonSchema(t), t.name)).toEqual([]);
    expect(systemPrompt(T.lens({ sketch: true, trace: true }))).toMatch(/"differences"[\s\S]*"trace"/);
    expect(systemPrompt(T.lens())).not.toContain('"differences"');
  });
});

describe("the check is lenient where it can be", () => {
  const plan = T.walkPlan();
  const block = (i: number) => ({ startLine: i, endLine: i + 2, title: `b${i}` });

  it("takes numbers as text, null for a left-out field, and parts where text was asked", () => {
    const r = check(plan, { blocks: [{ ...block(1), startLine: "1", question: null }, { ...block(4), example: { a: "n = 3", b: "gives 6" } }] });
    expect(r).toEqual({ value: { blocks: [block(1), { ...block(4), example: "n = 3\n\ngives 6" }] } });
  });

  it("drops a bad optional field, but asks again for a bad list item (services match items by position or id)", () => {
    expect(check(plan, { blocks: [{ ...block(1), covers: "not a list" }, block(4)] })).toEqual({ value: { blocks: [block(1), block(4)] } });
    expect(check(plan, { blocks: [block(1), block(4), { ...block(7), endLine: -2 }] })).toEqual({ issue: expect.stringMatching(/^blocks\.2\.endLine: /) });
    expect(check(T.lensSteps(), { steps: [{ body: "a" }, { body: 5 }, { bodyy: "c" }] })).toEqual({ issue: expect.stringMatching(/^steps\.2\.body: /) });
  });

  it("matches an enum without case, and keeps non-text values as JSON where text was asked", () => {
    expect(check(T.grade(), { grades: [{ qid: "q1", verdict: "Right" }] })).toEqual({ value: { grades: [{ qid: "q1", verdict: "right" }] } });
    const tr = check(T.lens({ trace: true }), {
      title: "t", tldr: "a sentence of ten", summary: "s", deepDives: [{ title: "x", body: "y" }],
      trace: { input: "n", steps: [{ note: "go", state: { items: [3, 1, 2], name: "a" } }] },
    });
    expect(tr).toMatchObject({ value: { trace: { steps: [{ state: { items: "[3,1,2]", name: "a" } }] } } });
  });

  it("names the problem when a required field is bad", () => {
    expect(check(plan, { blocks: [block(1)] })).toEqual({ issue: expect.stringMatching(/^blocks: /) });
    expect(check(tutor, { reply: 3 })).toEqual({ value: { reply: "3" } });
    expect(check(tutor, {})).toEqual({ issue: expect.stringMatching(/^reply: /) });
  });

  it("returns only the fields the schema lists", () => {
    expect(check(tutor, { reply: "hi", extra: 1 })).toEqual({ value: { reply: "hi" } });
  });
});

describe("run: prompted and native", () => {
  it("asks once more with the problem named, then uses the good reply", async () => {
    const a = scripted(['{"reply": ""}', '{"reply": "ok"}']);
    const r = await run(a, tutor, "Explain.", prompted);
    expect(r).toEqual({ value: { reply: "ok" }, text: '{"reply": "ok"}' });
    expect(a.seen[1].prompt).toContain("YOUR LAST REPLY COULD NOT BE USED: reply:");
    expect(a.seen[0]).toMatchObject({ task: "tutor", system: systemPrompt(tutor) });
  });

  it("fails after the second bad reply, and on no JSON at all", async () => {
    await expect(run(scripted(['{"x": 1}', '{"x": 2}']), tutor, "p", prompted)).rejects.toThrow(/expected shape: reply/);
    await expect(run(scripted(["no json", "still none"]), tutor, "p", prompted)).rejects.toThrow(/no valid JSON/);
  });

  it("sends the schema only when native is on and the agent can enforce it", async () => {
    const yes = scripted(['{"reply":"hi"}'], true);
    await run(yes, tutor, "p", native);
    expect(yes.seen[0].schema).toEqual(jsonSchema(tutor));
    for (const [a, o] of [[scripted(['{"reply":"hi"}'], true), prompted], [scripted(['{"reply":"hi"}'], false), native], [scripted(['{"reply":"hi"}']), native]] as const) {
      await run(a, tutor, "p", o);
      expect(a.seen[0].schema).toBeUndefined();
    }
  });

  it("a planner task runs with the plan role", async () => {
    const a = scripted(['{"blocks":[{"startLine":1,"endLine":2,"title":"a"},{"startLine":3,"endLine":4,"title":"b"}]}']);
    await run(a, T.walkPlan(), "p", prompted);
    expect(a.seen[0].role).toBe("plan");
  });

  it("asks the prompted way when the native call gives no data; other errors are real", async () => {
    const a = scripted([new NativeOutputError("no structured_output"), '```json\n{"reply":"fallback"}\n```'], true);
    expect((await run(a, tutor, "p", native)).value.reply).toBe("fallback");
    expect(a.seen.map((s) => !!s.schema)).toEqual([true, false]);
    const b = scripted([new Error("model call timed out after 300s")], true);
    await expect(run(b, tutor, "p", native)).rejects.toThrow(/timed out/);
    expect(b.seen).toHaveLength(1);
  });

  it("after a native failure the retry stays prompted (3 calls, not 4)", async () => {
    const a = scripted([new NativeOutputError("no data"), '{"reply":""}', '{"reply":"ok"}'], true);
    await run(a, tutor, "p", native);
    expect(a.seen.map((s) => !!s.schema)).toEqual([true, false, false]);
  });

  it("the fake agent's schema mode replies with bare JSON", async () => {
    const r = await run(new FakeAgent({ schemas: true }), tutor, "p", native);
    expect(r.text.startsWith("{")).toBe(true);
    expect(typeof r.value.reply).toBe("string");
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
    const schema = jsonSchema(tutor);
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
      await expect(a.complete({ ...req("tutor"), schema: jsonSchema(tutor) })).rejects.toBeInstanceOf(NativeOutputError);
    }
    expect(() => structuredOutput("not json")).toThrow(NativeOutputError);
  });

  it("falls back end to end: an error result, then the prompted reply", async () => {
    process.env.FAKE_CLAUDE_MODE = "error";
    const r = await run(new ClaudeCliAgent(cli, "", 10_000), tutor, "Explain.", native);
    expect(r.value.reply).toBe("prompted");
  });

  it("an API failure (bad model, login) is a real error: no second paid call", async () => {
    const file = (process.env.FAKE_CLAUDE_LOG = log());
    process.env.FAKE_CLAUDE_MODE = "apierror";
    await expect(run(new ClaudeCliAgent(cli, "", 10_000), tutor, "Explain.", native)).rejects.toThrow(/claude failed \(404\): model not found/);
    expect(calls(file)).toHaveLength(1);
  });

  // Opt-in: one real call. COGNITUNE_TEST_CLAUDE=1 (uses your Claude Code login, a few cents).
  it.skipIf(!process.env.COGNITUNE_TEST_CLAUDE)("a real claude -p --json-schema call returns the task's shape", async () => {
    const a = new ClaudeCliAgent("claude", "haiku", 120_000);
    expect(a.canEnforceSchemas()).toBe(true);
    const r = await run(a, T.walkcheck(), "QUESTION: what is total?\nANSWER: the sum of a and b\n\nTHE BLOCK:\n1 | total = a + b", native);
    expect(["right", "partial", "wrong"]).toContain(r.value.verdict);
    expect(r.value.feedback.length).toBeGreaterThan(0);
  }, 150_000);
});
