import { spawn, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import Anthropic from "@anthropic-ai/sdk";
import { BACKEND_SETTINGS, type ModelProvider, type Settings } from "../types.js";
import { agentHome } from "./cli.js";

/**
 * A model kept running for a conversation, so each question skips the CLI's start-up (seconds). One
 * question at a time. The one-shot adapters (`Agent`) stay for everything that is a single long call.
 */
export interface LiveAgent {
  /** Ask, with the reply's text as it arrives. Resolves when the turn ends; rejects when it fails. */
  ask(prompt: string, onText: (delta: string) => void): Promise<void>;
  /** Stop the reply being written. `ask` then settles; the conversation goes on. */
  interrupt(): void;
  close(): void;
  /** Set once the process has ended: the session cannot be used again. */
  readonly closed: boolean;
}

export interface LiveOptions {
  system: string;
  /** Folder the agent may read. */
  root: string;
}

type Msg = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The path with links followed, so a link inside the project does not lead out of it. */
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

/** A CLI that speaks one JSON message per line on stdin and stdout. Subclasses hold each CLI's protocol. */
abstract class JsonLineAgent implements LiveAgent {
  closed = false;
  protected readonly proc: ChildProcess;
  private stderr = "";
  private turn: { onText: (d: string) => void; resolve: () => void; reject: (e: Error) => void; said: boolean; apart: boolean } | null = null;
  private nextId = 0;
  private readonly calls = new Map<number, { resolve: (v: Msg) => void; reject: (e: Error) => void }>();

  constructor(private readonly command: string, args: string[], env: NodeJS.ProcessEnv = {}) {
    this.proc = spawn(command, args, { cwd: agentHome(), env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stdin!.on("error", () => {}); // the exit handler says why it ended
    this.proc.stderr!.on("data", (d: Buffer) => (this.stderr = (this.stderr + d.toString()).slice(-1000)));
    this.proc.on("error", (e) => this.end(new Error(`could not start ${command}: ${e.message}`)));
    this.proc.on("exit", (code) => this.end(new Error(`${command} stopped (exit ${code ?? "signal"})${this.stderr.trim() ? `: ${this.stderr.trim().slice(-400)}` : ""}`)));
    createInterface({ input: this.proc.stdout! }).on("line", (line) => {
      let m: Msg;
      try {
        m = JSON.parse(line);
      } catch {
        return; // a stray log line
      }
      if (m && typeof m === "object") this.receive(m);
    });
  }

  ask(prompt: string, onText: (delta: string) => void): Promise<void> {
    if (this.closed) return Promise.reject(new Error(`${this.command} is not running`));
    if (this.turn) return Promise.reject(new Error("the agent is still answering"));
    return new Promise((resolve, reject) => {
      this.turn = { onText, resolve, reject, said: false, apart: false };
      this.sendTurn(prompt).catch((e: Error) => this.finish(e));
    });
  }

  close(): void {
    if (this.closed) return;
    this.end(new Error("closed"));
    this.proc.kill("SIGTERM");
    setTimeout(() => { if (this.proc.exitCode === null && this.proc.signalCode === null) this.proc.kill("SIGKILL"); }, 3000).unref();
  }

  interrupt(): void {
    if (this.turn) this.stopTurn();
  }

  protected abstract stopTurn(): void;
  protected abstract sendTurn(prompt: string): Promise<void>;
  protected abstract receive(m: Msg): void;

  protected text(delta: unknown): void {
    const t = this.turn;
    if (typeof delta !== "string" || !delta || !t) return;
    t.onText(t.said && t.apart ? `\n\n${delta}` : delta);
    t.said = true;
    t.apart = false;
  }
  /** What comes next is a new message, or follows a tool call: its text is a paragraph of its own. */
  protected apart(): void {
    if (this.turn) this.turn.apart = true;
  }

  /** The turn ended, with an error or not. */
  protected finish(error?: Error): void {
    const t = this.turn;
    this.turn = null;
    if (error) t?.reject(error);
    else t?.resolve();
  }

  protected send(m: Msg): void {
    if (this.proc.stdin!.writable) this.proc.stdin!.write(`${JSON.stringify(m)}\n`);
  }

  /** A JSON-RPC request; `settle` below must see the replies. */
  protected call(method: string, params: Msg): Promise<Msg> {
    if (this.closed) return Promise.reject(new Error(`${this.command} is not running`));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  /** Whether `m` was the reply to one of our requests. */
  protected settle(m: Msg): boolean {
    if (m.method || m.id === undefined) return false;
    const c = this.calls.get(Number(m.id));
    this.calls.delete(Number(m.id));
    if (m.error) c?.reject(new Error(String(m.error.data?.message ?? m.error.message ?? "request failed").slice(0, 400)));
    else c?.resolve(m.result ?? {});
    return true;
  }

  private end(why: Error): void {
    if (this.closed) return;
    this.closed = true;
    this.finish(why);
    for (const c of this.calls.values()) c.reject(why);
    this.calls.clear();
  }
}

/** Claude Code: `claude -p` with stream-json both ways stays open for more messages. Read-only tools, no MCP servers. */
class ClaudeLive extends JsonLineAgent {
  constructor(command: string, model: string, o: LiveOptions) {
    super(command, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--no-session-persistence", "--strict-mcp-config", "--tools", "Read", "Grep", "Glob", "--add-dir", o.root, "--append-system-prompt", o.system,
      ...(model ? ["--model", model] : [])],
    // The user's own CLAUDE.md, skills and hooks would answer in their style, or act. Older versions ignore this.
    { CLAUDE_CODE_SAFE_MODE: "1" });
  }
  private stopping = false;
  protected async sendTurn(prompt: string) {
    this.stopping = false;
    this.send({ type: "user", message: { role: "user", content: prompt } });
  }
  protected stopTurn() {
    this.stopping = true;
    this.send({ type: "control_request", request_id: `stop-${Date.now()}`, request: { subtype: "interrupt" } });
  }
  protected receive(m: Msg) {
    if (m.type === "stream_event" && m.event?.type === "content_block_start") this.apart();
    else if (m.type === "stream_event" && m.event?.delta?.type === "text_delta") this.text(m.event.delta.text);
    else if (m.type === "result") this.finish(!this.stopping && (m.is_error || (m.subtype && m.subtype !== "success")) ? new Error(String(m.result ?? m.errors?.[0] ?? "the model call failed").slice(0, 400)) : undefined);
  }
}

/** GitHub Copilot: `copilot --acp` speaks the Agent Client Protocol (JSON-RPC, one message per line). */
class CopilotLive extends JsonLineAgent {
  private readonly session: Promise<string>;
  private primed = false;
  constructor(command: string, model: string, private readonly o: LiveOptions) {
    super(command, ["--acp", "--no-auto-update", "--disable-builtin-mcps", "--no-custom-instructions", "--available-tools=view,grep,glob", "--deny-tool=shell", "--deny-tool=write", "--allow-tool=read", `--add-dir=${o.root}`, ...(model ? [`--model=${model}`] : [])]);
    this.session = this.call("initialize", { protocolVersion: 1, clientCapabilities: {} })
      .then(() => this.call("session/new", { cwd: agentHome(), mcpServers: [] })).then((r) => String(r.sessionId));
    this.session.catch(() => {}); // reported by the first ask
  }
  protected async sendTurn(prompt: string) {
    const sessionId = await this.session;
    // No system prompt in ACP: the instructions lead the first message.
    const text = this.primed ? prompt : `${this.o.system}\n\n---\n\n${prompt}`;
    this.primed = true;
    await this.call("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
    this.finish();
  }
  protected stopTurn() {
    // After the prompt when the session is still starting: both wait for it, in order.
    void this.session.then((sessionId) => this.send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId } }), () => {});
  }
  protected receive(m: Msg) {
    if (this.settle(m)) return;
    if (m.method === "session/update") {
      const u = m.params?.update;
      if (u?.sessionUpdate === "agent_message_chunk") this.text(u.content?.text);
      else if (u?.sessionUpdate === "tool_call") this.apart();
    } else if (m.method === "session/request_permission") {
      // It asks before it searches a folder, even one from --add-dir: yes inside the project, no to all else.
      const t = m.params?.toolCall;
      const paths = [...(t?.locations ?? []).map((l: Msg) => l.path), t?.rawInput?.path].filter((p) => p !== undefined);
      const inside = (p: unknown) => typeof p === "string" && [resolve(p), real(p)].every((a) => [this.o.root, real(this.o.root)].some((r) => a === r || a.startsWith(r + sep)));
      const ok = (t?.kind === "read" || t?.kind === "search") && paths.length > 0 && paths.every(inside);
      const opt = (m.params?.options ?? []).find((x: Msg) => x.kind === (ok ? "allow_once" : "reject_once"));
      this.send({ jsonrpc: "2.0", id: m.id, result: { outcome: opt ? { outcome: "selected", optionId: opt.optionId } : { outcome: "cancelled" } } });
    } else if (m.id !== undefined) this.send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not supported" } });
  }
}

/** OpenAI Codex: `codex app-server` (JSON-RPC, one message per line), an unsaved thread in the read-only sandbox. */
class CodexLive extends JsonLineAgent {
  private readonly thread: Promise<string>;
  private turnId = "";
  private stopping = false;
  constructor(command: string, model: string, o: LiveOptions) {
    super(command, ["-c", "mcp_servers={}", "app-server"]);
    this.thread = this.call("initialize", { clientInfo: { name: "cognitune", title: "cognitune", version: "1" }, capabilities: null }).then(() => {
      this.send({ jsonrpc: "2.0", method: "initialized" });
      return this.call("thread/start", { cwd: agentHome(), sandbox: "read-only", approvalPolicy: "never", ephemeral: true, developerInstructions: o.system, ...(model ? { model } : {}) });
    }).then((r) => String(r.thread?.id));
    this.thread.catch(() => {});
  }
  protected async sendTurn(prompt: string) {
    this.turnId = "";
    this.stopping = false;
    const r = await this.call("turn/start", { threadId: await this.thread, input: [{ type: "text", text: prompt, text_elements: [] }], effort: "low" });
    this.turnId = String(r.turn?.id ?? "");
    if (this.stopping) this.stopTurn();
  }
  protected stopTurn() {
    this.stopping = true; // the turn has no id until the server answers: then it is stopped above
    if (this.turnId) void this.thread.then((threadId) => this.call("turn/interrupt", { threadId, turnId: this.turnId })).catch(() => {});
  }
  protected receive(m: Msg) {
    if (this.settle(m)) return;
    if (m.method === "item/started") this.apart();
    else if (m.method === "item/agentMessage/delta") this.text(m.params?.delta);
    else if (m.method === "turn/completed") {
      const t = m.params?.turn;
      this.finish(t?.status === "failed" ? new Error(String(t.error?.message ?? "the model call failed").slice(0, 400)) : undefined);
    } else if (m.id !== undefined) this.send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not supported" } });
  }
}

/**
 * The API gives the model no tools, while the helper's instructions tell it to search the project: without
 * this it would name files and lines it has never seen.
 */
export const NO_TOOLS = `YOU HAVE NO TOOLS IN THIS CONVERSATION. This replaces everything above about searching the project or opening files.
- You know only the text sent here: the FILE and CHANGE blocks, SELECTED CODE, and a list of file names. A name in the list says nothing about what is in that file.
- Name, link or leave notes and cards only on lines you were shown. Never guess a path's content or a line number.
- When the answer needs code you were not shown, say what you can from this file, then name in one sentence what to open and ask about next.`;

/** The API has no process to keep: the conversation is the messages sent so far. */
class SdkLive implements LiveAgent {
  closed = false;
  private readonly client = new Anthropic();
  private readonly messages: Anthropic.MessageParam[] = [];
  private stop: AbortController | null = null;
  constructor(private readonly model: string, private readonly o: LiveOptions) {}
  async ask(prompt: string, onText: (d: string) => void) {
    const stop = (this.stop = new AbortController());
    let out = "";
    try {
      const s = this.client.messages.stream(
        { model: this.model, max_tokens: 1500, system: `${this.o.system}\n\n${NO_TOOLS}`, messages: [...this.messages, { role: "user", content: prompt }] }, { signal: stop.signal });
      s.on("text", (t) => { out += t; onText(t); });
      await s.finalMessage();
    } catch (e) {
      if (!stop.signal.aborted) throw e;
    }
    this.messages.push({ role: "user", content: prompt }, { role: "assistant", content: out.trim() || "(stopped)" });
  }
  interrupt() { this.stop?.abort(); }
  close() { this.closed = true; this.stop?.abort(); }
}

/** Canned words, for tests and demos. */
class FakeLive implements LiveAgent {
  closed = false;
  private stopped = false;
  private n = 0;
  async ask(prompt: string, onText: (d: string) => void) {
    this.stopped = false;
    this.n++;
    if (process.env.COGNITUNE_FAKE_FAIL === "helper") throw new Error("fake failure for helper");
    const piece = /^SELECTED CODE: \S+:(\d+)-(\d+)/m.exec(prompt);
    const name = piece ? `lines ${piece[1]}-${piece[2]}` : /^NAME: (\S+)/m.exec(prompt)?.[1] ?? "it";
    const q = /^QUESTION: (.*)/m.exec(prompt)?.[1];
    if (/^PROJECT QUESTION$/m.test(prompt)) {
      const files = [...prompt.matchAll(/^(\S+\.\w+)$/gm)].map((m) => m[1]);
      onText(`Fake answer to: ${q}${piece ? ` (${name})` : ""}. Start at [1].\n## First place\n${files[0]}:1-2\nIt leads to [2].\n## Second place\n${files[1] ?? files[0]}:1\nCalled from [1].`);
      return;
    }
    const at = Number(/^AT: .*:(\d+)/m.exec(prompt)?.[1] ?? piece?.[2] ?? 1);
    for (const w of (q ? `About \`${name}\`: ${q}\n@${at + 2} A fake note for the question.` : `Fake help ${this.n}: \`${name}\` holds a value used on this line.\n@${at + 1} A fake note on the next line.`).split(/(?<= )/)) {
      if (this.stopped) return;
      onText(w);
      await new Promise((r) => setTimeout(r, Number(process.env.COGNITUNE_FAKE_WORD_MS ?? 5)));
    }
  }
  interrupt() { this.stopped = true; }
  close() { this.closed = true; this.stopped = true; }
}

/** Start a session with one provider, on the model Settings gives it for writing. */
export function startLive(mode: ModelProvider | "fake", s: Settings, o: LiveOptions): LiveAgent {
  if (mode === "fake") return new FakeLive();
  const id = mode;
  const k = BACKEND_SETTINGS[id];
  const command = k.command ? s[k.command] : "";
  const model = s[k.model];
  switch (id) {
    case "claude": return new ClaudeLive(command, model, o);
    case "codex": return new CodexLive(command, model, o);
    case "copilot": return new CopilotLive(command, model, o);
    case "sdk": return new SdkLive(model, o);
  }
}
