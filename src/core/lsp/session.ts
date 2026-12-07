import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { ConfigurationParams, InitializeParams } from "vscode-languageserver-protocol";
import { frame, FrameReader } from "./framing.js";
import type { Launch } from "./resolve.js";
import { uriOf, type ServerSpec, type SessionContext } from "./specs.js";

/** The browser end of a session: a WebSocket, or a stand-in in tests. */
export interface Peer {
  send(message: string): void;
  close(code: number, reason: string): void;
}

type Message = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: unknown; result?: unknown; error?: unknown };

/** Requests from the server that the browser client does not implement, answered here. */
const ANSWERED_HERE = new Set(["workspace/configuration", "client/registerCapability", "client/unregisterCapability", "window/workDoneProgress/create"]);

/** WebSocket close code when the language server stops (4000-4999 are free for apps). */
export const CLOSE_SERVER_STOPPED = 4001;

/**
 * One language server process for one browser connection. Messages pass through, except:
 * `initialize` gets the project's folders and options (and says this end answers
 * `workspace/configuration`, so servers ask for settings instead of needing a push), requests from the
 * server for settings or capability registration are answered here, and closing either end stops the other.
 */
export class LspSession {
  private readonly proc: ChildProcess;
  private stopping = false;
  private finished = false;
  private stderr = "";

  constructor(
    private readonly peer: Peer,
    private readonly spec: ServerSpec,
    private readonly ctx: SessionContext,
    launch: Launch,
    private readonly onEnd: () => void = () => {},
  ) {
    this.proc = spawn(launch.command, launch.args, { cwd: ctx.root, stdio: ["pipe", "pipe", "pipe"], env: process.env });
    const reader = new FrameReader((m) => this.fromServer(m));
    this.proc.stdout!.on("data", (d: Buffer) => reader.push(d));
    // A write after the process died fails with EPIPE; the exit handler reports the stop.
    this.proc.stdin!.on("error", () => {});
    this.proc.stderr!.on("data", (d: Buffer) => (this.stderr = (this.stderr + d.toString()).slice(-2000)));
    this.proc.on("error", (e) => this.ended(`could not start ${launch.label}: ${e.message}`));
    this.proc.on("exit", (code, signal) => this.ended(`${launch.label} stopped (${signal ?? `exit ${code}`})${this.stderr ? `: ${this.stderr.trim().split("\n").pop()}` : ""}`));
  }

  /** A message from the browser. Malformed input is dropped: it must never take the server down. */
  fromPeer(raw: string): void {
    const msg = parse(raw);
    if (!msg) return;
    try {
      this.toServer(msg.method === "initialize" ? { ...msg, params: this.initialize((msg.params ?? {}) as InitializeParams) } : msg);
    } catch {
      /* a malformed initialize: drop it */
    }
  }

  /** The browser went away: ask the server to stop, then make sure it does. */
  close(): void {
    if (this.stopping) return;
    this.stopping = true;
    if (this.proc.exitCode !== null || this.proc.signalCode !== null) return this.finish();
    this.toServer({ jsonrpc: "2.0", id: "cognitune-shutdown", method: "shutdown" });
    const kill = setTimeout(() => this.proc.kill("SIGKILL"), 2000);
    this.proc.once("exit", () => clearTimeout(kill));
  }

  private initialize(p: InitializeParams): InitializeParams {
    const folders = this.spec.folders(this.ctx);
    return {
      ...p,
      processId: process.pid,
      rootUri: uriOf(this.ctx.root),
      workspaceFolders: folders.map((f) => ({ uri: uriOf(f), name: f })),
      initializationOptions: this.spec.initializationOptions?.(this.ctx) ?? p.initializationOptions,
      capabilities: { ...p.capabilities, workspace: { ...p.capabilities?.workspace, configuration: true, workspaceFolders: true } },
    };
  }

  private fromServer(raw: string): void {
    const msg = parse(raw);
    if (!msg) return;
    if (msg.id === "cognitune-shutdown") return this.toServer({ jsonrpc: "2.0", method: "exit" });
    if (msg.method && msg.id !== undefined && ANSWERED_HERE.has(msg.method)) {
      return this.toServer({ jsonrpc: "2.0", id: msg.id, result: this.answer(msg.method, msg.params) });
    }
    if (!this.stopping) this.peer.send(raw);
  }

  private answer(method: string, params: unknown): unknown {
    if (method !== "workspace/configuration") return null;
    return ((params as ConfigurationParams | undefined)?.items ?? []).map((it) => this.spec.settings(this.ctx, it.section ?? "", scopePath(it.scopeUri)));
  }

  private toServer(msg: Message): void {
    if (this.proc.stdin?.writable) this.proc.stdin.write(frame(JSON.stringify(msg)));
  }

  private ended(reason: string): void {
    if (!this.stopping) this.peer.close(CLOSE_SERVER_STOPPED, clipBytes(reason, 123));
    this.stopping = true;
    this.finish();
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.onEnd();
  }
}

/** A JSON-RPC message object, or null for anything else (bad JSON, `null`, an array). */
function parse(raw: string): Message | null {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Message) : null;
  } catch {
    return null;
  }
}

function scopePath(uri: string | undefined): string | null {
  try {
    return uri?.startsWith("file:") ? fileURLToPath(uri) : null;
  } catch {
    return null; // file://host/... and other URIs that are not a local path
  }
}

/** At most `max` UTF-8 bytes, cut at a character boundary (a WebSocket close reason allows 123). */
export function clipBytes(s: string, max: number): string {
  let out = "";
  let bytes = 0;
  for (const ch of s) {
    bytes += Buffer.byteLength(ch);
    if (bytes > max) break;
    out += ch;
  }
  return out;
}
