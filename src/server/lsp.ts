import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Context, Hono } from "hono";
import { WebSocketServer } from "ws";
import { isLspLanguage, LANGUAGES, type LspLanguage, type LspStatus } from "../core/lsp/languages.js";
import { install, npmAvailable, resolveLaunch } from "../core/lsp/resolve.js";
import { LspSession } from "../core/lsp/session.js";
import { SPECS } from "../core/lsp/specs.js";
import type { Jobs } from "../core/jobs.js";
import type { Store } from "../core/store.js";
import type { Project } from "../core/types.js";
import { Workspace } from "../core/workspace.js";

/**
 * Language servers for the code editors: status, install, the WebSocket each editor's client talks
 * over, and reading a go-to-definition target. Design: .claude/sessions/cognitune/design/language-servers.md.
 */

/** Live sessions, so a shutdown stops every language server. */
const sessions = new Set<LspSession>();
/** Running installs, by language. */
const installing = new Map<LspLanguage, string>();

const MAX_FILE_BYTES = 2_000_000;

function enabled(store: Store, lang: LspLanguage): boolean {
  return store.settings()[`lsp.${lang}`] !== false;
}

function launchFor(store: Store, lang: LspLanguage) {
  return resolveLaunch(store.home, SPECS[lang], store.settings()[`lsp.${lang}Command`]);
}

/** The npm package folder holding a server's script (its bundled stubs live there), or null. */
function packageRoot(file: string): string | null {
  let dir: string;
  try {
    dir = dirname(realpathSync(file));
  } catch {
    return null;
  }
  for (; dir !== dirname(dir); dir = dirname(dir)) {
    if (basename(dirname(dir)) === "node_modules") return dir;
    if (basename(dirname(dirname(dir))) === "node_modules" && basename(dirname(dir)).startsWith("@")) return dir;
  }
  return null;
}

export function status(store: Store, jobs: Jobs): Record<LspLanguage, LspStatus> {
  const npm = npmAvailable();
  const out = {} as Record<LspLanguage, LspStatus>;
  for (const { id } of LANGUAGES) {
    const job = installing.get(id);
    const launch = enabled(store, id) ? launchFor(store, id) : null;
    out[id] = !enabled(store, id)
      ? { state: "disabled" }
      : job && jobs.get(job)?.status === "running"
        ? { state: "installing", jobId: job }
        : launch
          ? { state: "ready", command: launch.label }
          : { state: "missing", installable: npm, sizeMb: SPECS[id].sizeMb };
  }
  return out;
}

/**
 * Folders a go-to-definition target may be read from: the project, the managed installs, and the
 * package of each language server in use (Pyright's typeshed stubs, TypeScript's lib.d.ts), wherever
 * it is installed.
 */
function readable(store: Store, project: Project, path: string): boolean {
  try {
    new Workspace(project).guard(path);
    return true;
  } catch {
    const abs = resolve(path);
    const roots = [resolve(store.home, "lsp")];
    for (const { id } of LANGUAGES) {
      const launch = enabled(store, id) ? launchFor(store, id) : null;
      // A managed install runs `node <script>`; anything else runs the command itself.
      const script = launch && (launch.command === process.execPath ? launch.args[0] : launch.command);
      const root = script ? packageRoot(script) : null;
      if (root) roots.push(root);
    }
    return roots.some((r) => abs.startsWith(r + sep));
  }
}

export function lspRoutes(api: Hono, deps: { store: Store; jobs: Jobs; project: (c: Context) => Project }) {
  const { store, jobs, project } = deps;
  const langOf = (c: Context): LspLanguage | null => {
    const l = c.req.param("lang") ?? "";
    return isLspLanguage(l) ? l : null;
  };

  api.get("/projects/:pid/lsp", (c) => {
    project(c);
    return c.json(status(store, jobs));
  });

  api.post("/projects/:pid/lsp/:lang/install", (c) => {
    // JSON only: a cross-site form cannot send it without a CORS preflight, which this server never allows.
    if (!c.req.header("content-type")?.includes("application/json")) return c.json({ error: "send JSON" }, 415);
    const p = project(c);
    const lang = langOf(c);
    if (!lang) return c.json({ error: "no language server for that language" }, 404);
    const running = installing.get(lang);
    if (running && jobs.get(running)?.status === "running") return c.json(jobs.get(running), 202);
    const spec = SPECS[lang];
    const job = jobs.start("lspinstall", p.id, async () => {
      await install(store.home, spec);
      return { id: lang };
    }, { label: `Install ${LANGUAGES.find((l) => l.id === lang)!.label} support` });
    installing.set(lang, job.id);
    return c.json(job, 202);
  });

  api.get("/projects/:pid/lsp/file", (c) => {
    const p = project(c);
    const uri = c.req.query("uri") ?? "";
    const path = uri.startsWith("file:") ? fileURLToPath(uri) : "";
    if (!path || !readable(store, p, path) || !existsSync(path)) return c.json({ error: "not readable" }, 404);
    const st = statSync(path);
    if (!st.isFile() || st.size > MAX_FILE_BYTES) return c.json({ error: "not readable" }, 404);
    return c.json({ path, text: readFileSync(path, "utf8") });
  });
}

/**
 * WebSocket upgrades on `/api/projects/:pid/lsp/:lang/ws`. Only the app's own pages may connect:
 * browsers do not apply CORS to WebSockets, so the Origin must match the server's own host.
 */
export function attachLsp(server: Server, store: Store): void {
  const wss = new WebSocketServer({ noServer: true });
  const route = /^\/api\/projects\/([^/]+)\/lsp\/([^/]+)\/ws$/;
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "/", "http://x");
    const m = route.exec(url.pathname);
    if (!m) return;
    const refuse = (code: number, why: string) => {
      socket.write(`HTTP/1.1 ${code} ${why}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (!sameOrigin(req)) return refuse(403, "Forbidden");
    let pid = "";
    try {
      pid = decodeURIComponent(m[1]);
    } catch {
      return refuse(400, "Bad Request");
    }
    const p = store.project(pid);
    const lang = m[2];
    if (!p || !isLspLanguage(lang) || !enabled(store, lang)) return refuse(404, "Not Found");
    const launch = launchFor(store, lang);
    if (!launch) return refuse(409, "Not Installed");
    wss.handleUpgrade(req, socket, head, (ws) => {
      const folders = [...new Set([p.root, ...new Workspace(p).repos().map((r) => r.path)])];
      const session = new LspSession(
        {
          send: (s) => ws.send(s),
          close: (code, reason) => {
            try {
              ws.close(code, reason);
            } catch {
              ws.close(code);
            }
          },
        },
        SPECS[lang],
        { root: p.root, folders, yamlSchemas: p.yamlSchemas },
        launch,
        () => sessions.delete(session),
      );
      sessions.add(session);
      ws.on("message", (data) => session.fromPeer(data.toString()));
      ws.on("close", () => session.close());
      ws.on("error", () => session.close());
    });
  });
}

/** The page's Origin is this server (the app, also inside the VS Code panel, is served from here). */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Stop every language server (server shutdown). */
export function stopAllLsp(): void {
  for (const s of sessions) s.close();
}

