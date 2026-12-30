import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeAgent } from "../src/core/agent/index.js";
import { NO_TOOLS, startLive, type LiveAgent } from "../src/core/agent/live.js";
import { Helper, type HelpEvent, type NameHelp } from "../src/core/helper.js";
import { DEFAULT_SETTINGS } from "../src/core/store.js";
import { providerOrder, type FileContent } from "../src/core/types.js";

process.env.COGNITUNE_HOME = mkdtempSync(join(tmpdir(), "cognitune-home-"));
const file = (text = "const a = 1;\nuse(a);\n", hash = "h1") => ({ path: "/p/a.ts", rel: "a.ts", lang: "ts", text, hash }) as unknown as FileContent;
const ask = (over: Partial<NameHelp> = {}): NameHelp => ({ file: file(), name: "a", line: 1, ...over });

/** An agent whose replies the test controls. */
class Scripted implements LiveAgent {
  closed = false;
  prompts: string[] = [];
  private stop: (() => void) | null = null;
  constructor(private readonly reply: (n: number) => string | Error | "hang") {}
  async ask(prompt: string, onText: (d: string) => void) {
    this.prompts.push(prompt);
    const r = this.reply(this.prompts.length);
    if (r === "hang") return new Promise<void>((res) => (this.stop = res));
    if (r instanceof Error) throw r;
    onText(r);
  }
  interrupt() { this.stop?.(); }
  close() { this.closed = true; this.stop?.(); }
}
const said = (events: HelpEvent[]) => events.map((e) => ("text" in e ? e.text : `<${e.by}>`)).join("");

afterEach(() => { vi.useRealTimers(); });

describe("reading helper", () => {
  it("starts nothing before the first question, then keeps one agent and sends the file once", async () => {
    const made: Scripted[] = [];
    const h = new Helper([{ label: "A", start: () => { const a = new Scripted((n) => `answer ${n}`); made.push(a); return a; } }]);
    expect(made).toHaveLength(0);
    const out: HelpEvent[] = [];
    expect(await h.ask(ask(), (e) => out.push(e))).toBe(true);
    await h.ask(ask({ line: 2 }), () => {});
    expect(said(out)).toBe("<A>answer 1");
    expect(made).toHaveLength(1);
    expect(made[0].prompts[0]).toContain("=== FILE a.ts");
    expect(made[0].prompts[0]).toContain("1| const a = 1;");
    expect(made[0].prompts[1]).not.toContain("=== FILE");
    h.close();
  });

  it("lists the likely files, and with a follow-up only those not listed before", async () => {
    const a = new Scripted((n) => `answer ${n}`);
    const h = new Helper([{ label: "A", start: () => a }]);
    const likely = (...rels: string[]) => async () => rels.map((rel) => ({ rel, why: "has a" }));
    await h.ask(ask({ likely: likely("b.ts", "c.ts") }), () => {});
    expect(a.prompts[0]).toContain("=== LIKELY FILES ===\nb.ts  (has a)\nc.ts  (has a)\n=== END ===");
    await h.ask(ask({ question: "who calls it?", said: "answer 1", likely: likely("c.ts", "d.ts") }), () => {});
    expect(a.prompts[1]).toContain("=== MORE LIKELY FILES ===\nd.ts  (has a)\n=== END ===");
    await h.ask(ask({ question: "why?", said: "answer 2", likely: likely("b.ts") }), () => {});
    expect(a.prompts[2]).not.toContain("LIKELY FILES");
    // The filter is only a head start: one that fails does not stop the answer.
    expect(await h.ask(ask({ line: 2, likely: async () => { throw new Error("no"); } }), () => {})).toBe(true);
    h.close();
  });

  it("shows a large project as folders, not as the first paths by alphabet", async () => {
    const a = new Scripted(() => "answer");
    const h = new Helper([{ label: "A", start: () => a }]);
    await h.ask({ project: { files: Array.from({ length: 700 }, (_, i) => `src/${i % 2 ? "a" : "b"}/f${i}.ts`) }, question: "what is here?" }, () => {});
    expect(a.prompts[0]).toContain("=== PROJECT FOLDERS (700 files in all) ===\nsrc/a/ (350)\nsrc/b/ (350)\n=== END ===");
    h.close();
  });

  it("answers the same name again from memory, but not a follow-up question or a changed file", async () => {
    const a = new Scripted((n) => `answer ${n}`);
    const h = new Helper([{ label: "A", start: () => a }]);
    await h.ask(ask(), () => {});
    const again: HelpEvent[] = [];
    await h.ask(ask(), (e) => again.push(e));
    expect(said(again)).toBe("<A>answer 1");
    await h.ask(ask({ question: "why?", said: "answer 1" }), () => {});
    expect(a.prompts[1]).toContain("YOU SAID: answer 1\nQUESTION: why?");
    await h.ask(ask({ file: file("const a = 2;", "h2") }), () => {});
    expect(a.prompts).toHaveLength(3);
    expect(a.prompts[2]).toContain("const a = 2;");
    h.close();
  });

  it("stops the reply being written when a newer question comes", async () => {
    const a = new Scripted((n) => (n === 1 ? "hang" : "second"));
    const h = new Helper([{ label: "A", start: () => a }]);
    const first = h.ask(ask(), () => {});
    await new Promise((r) => setTimeout(r, 5));
    const out: HelpEvent[] = [];
    expect(await h.ask(ask({ line: 2 }), (e) => out.push(e))).toBe(true);
    expect(await first).toBe(false);
    expect(said(out)).toBe("<A>second");
    h.close();
  });

  it("moves to the next agent when one fails, and leaves the failed one out for a while", async () => {
    const bad = new Scripted(() => new Error("login expired")), good = new Scripted((n) => `ok ${n}`);
    const h = new Helper([{ label: "Bad", start: () => bad }, { label: "Good", start: () => good }]);
    const out: HelpEvent[] = [];
    await h.ask(ask(), (e) => out.push(e));
    expect(said(out)).toBe("<Good>ok 1");
    await h.ask(ask({ line: 2 }), () => {});
    expect(bad.prompts).toHaveLength(1);
    h.close();
  });

  it("a project question lists the files once, names the file on screen and is never cached", async () => {
    const a = new Scripted((n) => `answer ${n}`);
    const h = new Helper([{ label: "A", start: () => a }]);
    const q = { project: { files: ["a.ts", "b.ts"] }, file: file(), question: "how does it start?" };
    await h.ask(q, () => {});
    await h.ask({ ...q, said: "answer 1" }, () => {});
    expect(a.prompts[0]).toContain("a.ts\nb.ts");
    expect(a.prompts[0]).toContain("PROJECT QUESTION\nON SCREEN: a.ts\nQUESTION: how does it start?");
    expect(a.prompts[1]).toBe("PROJECT QUESTION\nON SCREEN: a.ts\nYOU SAID: answer 1\nQUESTION: how does it start?");
    h.close();
  });

  it("selected code takes the place of the name, is remembered as that piece, and leads a project question", async () => {
    const a = new Scripted((n) => `answer ${n}`);
    const h = new Helper([{ label: "A", start: () => a }]);
    const piece = { rel: "a.ts", from: 1, to: 2, text: "a = 1;\nuse(a)" };
    await h.ask(ask({ name: "", piece }), () => {});
    await h.ask(ask({ name: "", piece }), () => {});
    expect(a.prompts).toHaveLength(1);
    expect(a.prompts[0]).toMatch(/SELECTED CODE: a\.ts:1-2\na = 1;\nuse\(a\)\n=== END ===$/);
    expect(a.prompts[0]).not.toContain("NAME:");
    await h.ask(ask({ name: "", piece: { ...piece, text: "= 1;\nuse" } }), () => {});
    expect(a.prompts).toHaveLength(2);
    await h.ask({ project: { files: [] }, piece: { ...piece, old: true }, question: "why?" }, () => {});
    expect(a.prompts[2]).toMatch(/PROJECT QUESTION\nSELECTED CODE: a\.ts:1-2 \(removed code, old line numbers\)\n[^]*=== END ===\nQUESTION: why\?$/);
    h.close();
  });

  it("a diff on screen is sent once per file, with its line numbers", async () => {
    const a = new Scripted(() => "x");
    const h = new Helper([{ label: "A", start: () => a }]);
    const patch = "@@ -1,2 +1,2 @@\n one\n-old\n+new\n";
    await h.ask(ask({ changes: [{ rel: "a.ts", patch }] }), () => {});
    await h.ask({ project: { files: [] }, file: file(), question: "what changed?", changes: [{ rel: "a.ts", patch }, { rel: "b.ts", patch }] }, () => {});
    expect(a.prompts[0]).toMatch(/=== CHANGE [^\n]+ ===\n[^=]*old[^=]*new/);
    expect(a.prompts[1]).not.toContain("=== CHANGE a.ts");
    expect(a.prompts[1]).toContain("=== CHANGE b.ts");
    h.close();
  });

  it("says when the file is the version before the change", async () => {
    const a = new Scripted(() => "x");
    const h = new Helper([{ label: "A", start: () => a }]);
    await h.ask(ask({ old: true }), () => {});
    expect(a.prompts[0]).toMatch(/=== FILE [^\n]+OLD version before the change/);
    expect(a.prompts[0]).toMatch(/^AT: .*\(in the old version\)$/m);
    h.close();
  });

  it("closing it mid-answer starts no other agent", async () => {
    const a = new Scripted(() => "hang");
    let others = 0;
    const h = new Helper([{ label: "A", start: () => a }, { label: "B", start: () => { others++; return new Scripted(() => "x"); } }]);
    const asked = h.ask(ask(), () => {});
    await new Promise((r) => setTimeout(r, 5));
    h.close();
    expect(await asked).toBe(false);
    expect([a.closed, others]).toEqual([true, 0]);
  });

  it("says why every agent failed", async () => {
    const h = new Helper([{ label: "A", start: () => new Scripted(() => new Error("no login")) }, { label: "B", start: () => new Scripted(() => " ") }]);
    await expect(h.ask(ask(), () => {})).rejects.toThrow(/A: no login\nB: it gave no answer/);
    h.close();
  });

  it("keeps the agent after an answer and stops it once idle; the next question starts a new one", async () => {
    vi.useFakeTimers();
    const made: Scripted[] = [];
    const h = new Helper([{ label: "A", start: () => { const a = new Scripted(() => "x"); made.push(a); return a; } }], 60_000);
    await h.ask(ask(), () => {});
    vi.advanceTimersByTime(59_000);
    expect(made[0].closed).toBe(false);
    vi.advanceTimersByTime(2_000);
    expect(made[0].closed).toBe(true);
    await h.ask(ask({ line: 2 }), () => {});
    expect(made).toHaveLength(2);
    expect(made[1].prompts[0]).toContain("=== FILE");
    h.close();
  });
});

/** A stand-in CLI: `body` handles each parsed message `m` and writes with `out(obj)`. */
function cli(name: string, body: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "cognitune-live-")), name);
  writeFileSync(path, `#!${process.execPath}
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let n = 0;
require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); ${body} });
`);
  chmodSync(path, 0o755);
  return path;
}
const run = async (a: LiveAgent, q = "hi") => { let t = ""; await a.ask(q, (d) => (t += d)); return t; };
const opts = { system: "SYS", root: "/p" };

describe("live sessions", () => {
  it("claude: two turns on one process, and a failed login is an error", async () => {
    const a = startLive("claude", { ...DEFAULT_SETTINGS, "agent.claudeCommand": cli("claude", `
      n++; out({ type: "stream_event", event: { delta: { type: "text_delta", text: "turn " + n + " " + m.message.content } } }); out({ type: "result", is_error: n === 3, subtype: n === 4 ? "error_during_execution" : "success", result: n === 3 ? "login expired" : undefined, errors: ["overloaded"] });`) }, opts);
    expect(await run(a)).toBe("turn 1 hi");
    expect(await run(a, "more")).toBe("turn 2 more");
    await expect(run(a)).rejects.toThrow("login expired");
    await expect(run(a)).rejects.toThrow("overloaded");
    a.close();
  });

  it("copilot: instructions lead the first prompt only, and only reading in the project is allowed", async () => {
    const a = startLive("copilot", { ...DEFAULT_SETTINGS, "agent.copilotCommand": cli("copilot", `
      if (m.method === "initialize") out({ id: m.id, result: {} });
      else if (m.method === "session/new") out({ id: m.id, result: { sessionId: "s" } });
      else if (m.method === "session/prompt") { globalThis.p = m; out({ id: 900 + n++, method: "session/request_permission", params: { toolCall: { kind: "execute" }, options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }] } }); }
      else if (m.id >= 900) { out({ method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { text: m.result.outcome.optionId + "|" + p.params.prompt[0].text } } } }); out({ id: p.id, result: { stopReason: "end_turn" } }); }`) }, opts);
    expect(await run(a)).toBe("no|SYS\n\n---\n\nhi");
    expect(await run(a, "more")).toBe("no|more");
    a.close();
  });

  it("copilot: a read or search is allowed inside the project and refused outside it", async () => {
    const command = cli("copilot", `
      if (m.method === "initialize") out({ id: m.id, result: {} });
      else if (m.method === "session/new") out({ id: m.id, result: { sessionId: "s" } });
      else if (m.method === "session/prompt") { globalThis.p = m; const path = m.params.prompt[0].text.split("\\n").pop(); out({ id: 900, method: "session/request_permission", params: { toolCall: { kind: "read", rawInput: { path }, locations: [{ path }] }, options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }] } }); }
      else if (m.id === 900) { out({ method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { text: m.result.outcome.optionId } } } }); out({ id: p.id, result: {} }); }`);
    const a = startLive("copilot", { ...DEFAULT_SETTINGS, "agent.copilotCommand": command }, opts);
    expect(await run(a, "/p")).toBe("yes");
    expect(await run(a, "/p/src/x.ts")).toBe("yes");
    expect(await run(a, "/p/../etc/passwd")).toBe("no");
    expect(await run(a, "/project-two/x")).toBe("no");
    a.close();
  });

  it("codex: a read-only thread that is not saved; a failed turn is an error", async () => {
    const a = startLive("codex", { ...DEFAULT_SETTINGS, "agent.codexCommand": cli("codex", `
      if (m.method === "initialize") out({ id: m.id, result: {} });
      else if (m.method === "thread/start") { globalThis.t = m.params; out({ id: m.id, result: { thread: { id: "t" } } }); }
      else if (m.method === "turn/start") { n++; out({ id: m.id, result: { turn: { id: "u" } } }); out({ method: "item/agentMessage/delta", params: { delta: t.sandbox + " " + t.ephemeral + " " + t.developerInstructions } });
        out({ method: "turn/completed", params: { turn: n === 1 ? { status: "completed" } : { status: "failed", error: { message: "limit reached" } } } }); }`) }, opts);
    expect(await run(a)).toBe("read-only true SYS");
    await expect(run(a)).rejects.toThrow("limit reached");
    a.close();
  });

  it("the API: told that it has no tools, and keeps the conversation", async () => {
    const seen: { system: string; messages: unknown[]; tools?: unknown }[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d)).on("end", () => {
        seen.push(JSON.parse(body));
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const e of [
          { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
          { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
          { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hi" } },
          { type: "content_block_stop", index: 0 },
          { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
          { type: "message_stop" },
        ]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    try {
      const a = startLive("sdk", DEFAULT_SETTINGS, { system: "SEARCH THE PROJECT", root: "/p" });
      let text = "";
      await a.ask("one", (d) => (text += d));
      await a.ask("two", () => {});
      expect(text).toBe("hi");
      expect(seen[0].system.endsWith(NO_TOOLS)).toBe(true);
      expect(seen[0].tools).toBeUndefined();
      expect(seen[1].messages).toHaveLength(3);
    } finally {
      vi.unstubAllEnvs();
      server.close();
    }
  });

  it("text after a tool call, or in a new message, starts a new paragraph", async () => {
    // Otherwise "Let me look.## Title" hides a card, and "Let me look.@12 why" a note.
    const claude = startLive("claude", { ...DEFAULT_SETTINGS, "agent.claudeCommand": cli("claude", `
      const ev = (event) => out({ type: "stream_event", event }), text = (t) => ev({ type: "content_block_delta", delta: { type: "text_delta", text: t } });
      ev({ type: "content_block_start" }); text("Let me"); text(" look."); ev({ type: "content_block_start", content_block: { type: "tool_use" } }); ev({ type: "content_block_start" }); text("## A"); text(" b"); out({ type: "result", subtype: "success" });`) }, opts);
    const copilot = startLive("copilot", { ...DEFAULT_SETTINGS, "agent.copilotCommand": cli("copilot", `
      const up = (update) => out({ method: "session/update", params: { update } }), text = (t) => up({ sessionUpdate: "agent_message_chunk", content: { text: t } });
      if (m.method === "session/prompt") { text("Let me"); text(" look."); up({ sessionUpdate: "tool_call" }); up({ sessionUpdate: "tool_call_update" }); text("## A"); text(" b"); }
      out({ id: m.id, result: { sessionId: "s" } });`) }, opts);
    const codex = startLive("codex", { ...DEFAULT_SETTINGS, "agent.codexCommand": cli("codex", `
      const text = (delta) => out({ method: "item/agentMessage/delta", params: { delta } }), item = () => out({ method: "item/started", params: {} });
      if (m.id !== undefined) out({ id: m.id, result: { thread: { id: "t" }, turn: { id: "u" } } });
      if (m.method === "turn/start") { item(); text("Let me"); text(" look."); item(); item(); text("## A"); text(" b"); out({ method: "turn/completed", params: { turn: { status: "completed" } } }); }`) }, opts);
    for (const a of [claude, copilot, codex]) {
      expect(await run(a)).toBe("Let me look.\n\n## A b");
      expect(await run(a, "again")).toBe("Let me look.\n\n## A b");
      a.close();
    }
  });

  it("a CLI that dies, or is not there, fails the question with its reason", async () => {
    const dead = startLive("claude", { ...DEFAULT_SETTINGS, "agent.claudeCommand": cli("claude", `process.stderr.write("bad flag"); process.exitCode = 2; process.stdin.destroy();`) }, opts);
    await expect(run(dead)).rejects.toThrow(/exit 2.*bad flag/);
    expect(dead.closed).toBe(true);
    const none = startLive("codex", { ...DEFAULT_SETTINGS, "agent.codexCommand": "/no/such/codex" }, opts);
    await expect(run(none)).rejects.toThrow(/could not start|not running/);
  });
});

describe("agent order", () => {
  it("reads an order, dropping unknown names and adding the ones left out", () => {
    expect(providerOrder("copilot, nope,copilot")).toEqual(["copilot", "claude", "codex", "sdk"]);
    expect(providerOrder("")).toEqual(["claude", "codex", "copilot", "sdk"]);
  });

  it("Auto and the helper each follow their own", () => {
    const s = { ...DEFAULT_SETTINGS, "agent.mode": "auto" as const, "agent.claudeCommand": "/no/claude", "agent.codexCommand": "true", "agent.copilotCommand": "true", "agent.order": "claude,copilot,codex,sdk" };
    const saved = process.env.COGNITUNE_AGENT;
    delete process.env.COGNITUNE_AGENT;
    try {
      const same = makeAgent(s);
      expect(same.info.name).toBe("GitHub Copilot CLI");
      expect(same.helpers.map((h) => h.id).slice(0, 2)).toEqual(["copilot", "codex"]);
      const own = makeAgent({ ...s, "helper.order": "codex,copilot" });
      expect(own.info.name).toBe("GitHub Copilot CLI");
      expect(own.helpers.map((h) => h.id).slice(0, 2)).toEqual(["codex", "copilot"]);
      expect(makeAgent({ ...s, "agent.mode": "copilot" }).helpers.map((h) => h.id)).toEqual(["copilot"]);
    } finally {
      if (saved !== undefined) process.env.COGNITUNE_AGENT = saved;
    }
  });
});
