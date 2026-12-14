import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { CodexCliAgent } from "../src/core/agent/codex.js";
import { NativeOutputError } from "../src/core/agent/index.js";
import { strictSchema, stripNulls } from "../src/core/agent/strict.js";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "ct-strict-")));
process.env.COGNITUNE_HOME = join(dir, "home");

const schema = (t: z.ZodType) => {
  const { $schema: _, ...rest } = z.toJSONSchema(t) as Record<string, unknown>;
  return rest;
};

/** Every object in a strict schema: all properties required, none extra. */
function allStrict(s: unknown): boolean {
  if (Array.isArray(s)) return s.every(allStrict);
  if (!s || typeof s !== "object") return true;
  const o = s as Record<string, unknown>;
  if (o.properties) {
    const keys = Object.keys(o.properties as object);
    if (o.additionalProperties !== false) return false;
    if (JSON.stringify([...(o.required as string[])].sort()) !== JSON.stringify([...keys].sort())) return false;
  }
  return Object.values(o).every(allStrict);
}

describe("strictSchema", () => {
  const t = z.object({
    a: z.string().describe("kept"),
    b: z.string().describe("maybe").optional(),
    items: z.array(z.object({ c: z.int(), d: z.enum(["x", "y"]).optional() })).min(1),
  });

  it("makes every object strict; optional fields become nullable, nested ones too", () => {
    const s = strictSchema(schema(t))!;
    expect(allStrict(s)).toBe(true);
    const props = s.properties as Record<string, Record<string, unknown>>;
    expect(props.b).toEqual({ description: "maybe", anyOf: [{ type: "string" }, { type: "null" }] });
    expect(props.a.description).toBe("kept");
    const item = (props.items.items as Record<string, unknown>).properties as Record<string, Record<string, unknown>>;
    expect(item.d.anyOf).toContainEqual({ type: "null" });
  });

  it("gives null for a schema with a map in it", () => {
    expect(strictSchema(schema(z.object({ m: z.record(z.string(), z.string()).optional() })))).toBeNull();
  });
});

describe("stripNulls", () => {
  it("removes null fields at every depth and keeps arrays", () => {
    expect(stripNulls({ a: 1, b: null, c: [{ d: null, e: "x" }, null] })).toEqual({ a: 1, c: [{ e: "x" }, null] });
  });
});

describe("Codex structured replies", () => {
  /** A fake codex: checks it got a strict --output-schema file, then writes `reply` to the -o file. */
  function fake(name: string, body: string): string {
    const p = join(dir, name);
    writeFileSync(p, `#!/bin/sh\n${body}\n`);
    chmodSync(p, 0o755);
    return p;
  }
  const req = { system: "s", prompt: "p", cwd: dir, schema: schema(z.object({ a: z.string(), b: z.string().optional() })) };

  it("sends a strict schema and returns the reply without nulls", async () => {
    const seen = join(dir, "seen.json");
    const cmd = fake("codex-ok", `out=""; sch=""\nwhile [ $# -gt 0 ]; do case "$1" in --output-last-message) out="$2"; shift;; --output-schema) sch="$2"; shift;; esac; shift; done\ncp "$sch" ${seen}\necho '{"a":"hi","b":null}' > "$out"`);
    const text = await new CodexCliAgent(cmd, "", 30_000).complete(req);
    expect(JSON.parse(text)).toEqual({ a: "hi" });
    expect(allStrict(JSON.parse(readFileSync(seen, "utf8")))).toBe(true);
  });

  it("a refused schema is a NativeOutputError, so the caller asks again without it", async () => {
    const cmd = fake("codex-bad", `echo 'ERROR: {"error":{"code":"invalid_json_schema"}}' >&2\nexit 1`);
    await expect(new CodexCliAgent(cmd, "", 30_000).complete(req)).rejects.toBeInstanceOf(NativeOutputError);
  });

  it("other failures stay real failures", async () => {
    const cmd = fake("codex-login", `echo 'not logged in' >&2\nexit 1`);
    const e = await new CodexCliAgent(cmd, "", 30_000).complete(req).catch((x) => x);
    expect(e).not.toBeInstanceOf(NativeOutputError);
  });

  it("canEnforceSchemas reads `exec --help`", () => {
    expect(new CodexCliAgent(fake("codex-help", `echo "  --output-schema <FILE>"`), "", 1000).canEnforceSchemas()).toBe(true);
    expect(new CodexCliAgent(fake("codex-old", `echo "  --json"`), "", 1000).canEnforceSchemas()).toBe(false);
  });
});

describe("runCli", () => {
  it("a CLI that exits without reading its input is a normal failure, not an unhandled EPIPE", async () => {
    const { runCli } = await import("../src/core/agent/cli.js");
    const big = "x".repeat(4_000_000);
    await expect(runCli("sh", ["-c", "echo boom >&2; exit 3"], { cwd: dir, stdin: big, timeoutMs: 10_000 })).rejects.toThrow(/exited 3: boom/);
  });
});
