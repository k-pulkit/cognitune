import { useSyncExternalStore } from "react";
import { LSPClient } from "@codemirror/lsp-client";
import DOMPurify from "dompurify";
import type { LspLanguage } from "@core/lsp/languages";
import { AppWorkspace } from "./workspace";

/** One connection's state, as editors show it. */
export type ConnState =
  | { state: "connecting" }
  | { state: "ready" }
  | { state: "stopped"; reason: string };

const RETRY_MS = [1000, 3000, 8000];
/** Disconnect this long after the last editor detaches (a language server holds memory). */
const IDLE_MS = 5 * 60_000;

/**
 * One language server connection: an `LSPClient` over a WebSocket to the cognitune server. Shared by
 * every editor of its project and language; editors attach and detach. Reconnects a few times when the
 * socket drops, then stops until `restart()` (or the next editor that attaches).
 */
export class Connection {
  readonly client: LSPClient;
  readonly workspace: AppWorkspace;
  private ws: WebSocket | null = null;
  private handlers = new Set<(m: string) => void>();
  private listeners = new Set<() => void>();
  private users = 0;
  private retries = 0;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  conn: ConnState = { state: "stopped", reason: "not started" };

  constructor(private readonly url: string) {
    let ws!: AppWorkspace;
    this.client = new LSPClient({
      // The default 3 s is short for the first answer on a big project, and for "find references".
      timeout: 20_000,
      workspace: (c) => (ws = new AppWorkspace(c)),
      sanitizeHTML: (html) => DOMPurify.sanitize(html),
    });
    this.workspace = ws;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(conn: ConnState) {
    this.conn = conn;
    this.listeners.forEach((fn) => fn());
  }

  attach() {
    this.users++;
    clearTimeout(this.idle);
    if (!this.ws && this.conn.state === "stopped") {
      this.retries = 0;
      this.connect();
    }
  }

  detach() {
    this.users = Math.max(0, this.users - 1);
    if (!this.users) this.idle = setTimeout(() => this.stop("idle"), IDLE_MS);
  }

  restart() {
    this.stop("restarting");
    this.retries = 0;
    this.connect();
  }

  private stop(reason: string) {
    clearTimeout(this.retry);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    if (this.client.connected) this.client.disconnect();
    this.set({ state: "stopped", reason });
  }

  private connect() {
    this.set({ state: "connecting" });
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onmessage = (e) => this.handlers.forEach((h) => h(String(e.data)));
    ws.onopen = () => {
      this.client.connect({
        send: (m) => {
          if (ws.readyState !== WebSocket.OPEN) throw new Error("language server connection closed");
          ws.send(m);
        },
        subscribe: (h) => this.handlers.add(h),
        unsubscribe: (h) => this.handlers.delete(h),
      });
      this.client.initializing.then(
        () => this.ws === ws && ((this.retries = 0), this.set({ state: "ready" })),
        // A failed or timed-out handshake: close the socket too, so the server process stops and attach() can retry.
        (e: Error) => this.ws === ws && this.stop(e.message),
      );
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // stopped on purpose
      this.ws = null;
      if (this.client.connected) this.client.disconnect();
      // 4001: the language server stopped; the reason says why. Retrying a crash loop helps nobody.
      const reason = e.reason || (e.code === 1006 ? "connection lost" : `closed (${e.code})`);
      if (e.code !== 4001 && this.users && this.retries < RETRY_MS.length) {
        this.set({ state: "connecting" });
        this.retry = setTimeout(() => !this.ws && this.connect(), RETRY_MS[this.retries++]);
      } else this.set({ state: "stopped", reason });
    };
  }
}

const connections = new Map<string, Connection>();

/** The shared connection for a project and language. */
export function connectionFor(projectId: string, lang: LspLanguage): Connection {
  const key = `${projectId}:${lang}`;
  let c = connections.get(key);
  if (!c) {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    c = new Connection(`${proto}://${location.host}/api/projects/${encodeURIComponent(projectId)}/lsp/${lang}/ws`);
    connections.set(key, c);
  }
  return c;
}

export function useConnState(c: Connection | null): ConnState | null {
  return useSyncExternalStore(c ? c.subscribe : noop, () => c?.conn ?? null);
}
const noop = () => () => {};
