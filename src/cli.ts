import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { Server } from "node:http";
import { createApi } from "./server/app.js";
import { attachLsp, stopAllLsp } from "./server/lsp.js";
import { stopHelpers } from "./server/routes/helper.js";
import { Store } from "./core/store.js";
import { COMMANDS_HELP, runCommand } from "./commands.js";
import { writeLauncher } from "./core/skills.js";
import { registerServer } from "./core/servers.js";
import { VERSION } from "./core/meta.js";
import { defaultPort } from "./core/meta.js";

const HELP = `cognitune - understand any codebase

Usage: cognitune [folder] [options]

  folder           Folder to open (default: show the project list)
  --port <n>       Port (default 4711, or COGNITUNE_PORT)
  --host <addr>    Address to bind (default 127.0.0.1)
  --no-open        Do not open the browser
  --demo           Try it with a small sample repo and canned answers (no model, temp data)
  -h, --help       Show this help

In the app, while you read a file (Explore) or a diff (Changes):
  Alt              On a name or on selected code: your agent explains it there
  Alt Alt          Ask anything about the project, the change or the selected code
  Esc              Close the answer
  Guide, Lens      In the right pane: notes through the code, or a lesson you keep
  Alt+A, Alt+S     In the VS Code editor, with the extension: Alt+A explains the name or selected
                   code, twice asks about it; Alt+S asks about the project
  ?                All shortcuts (Ctrl/Cmd+H for help)

${COMMANDS_HELP}

Data lives in ~/.cognitune (COGNITUNE_HOME). Your folders are never written. Old archive
and cache entries are cleaned up on their own (Settings > Storage).
Model: the claude, codex or copilot CLI if installed (their own login), else ANTHROPIC_API_KEY.`;

function readArgs(argv: string[]) {
  let a;
  try {
    a = parseArgs({
      args: argv, allowPositionals: true,
      options: { help: { type: "boolean", short: "h" }, port: { type: "string" }, host: { type: "string" }, "no-open": { type: "boolean" }, demo: { type: "boolean" } },
    });
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    process.exit(2);
  }
  const { values: v, positionals } = a;
  if (v.help) {
    console.log(HELP);
    process.exit(0);
  }
  return { folder: positionals.at(-1) ?? "", port: v.port ? Number(v.port) : defaultPort(), host: v.host ?? "127.0.0.1", open: !v["no-open"], demo: !!v.demo };
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".ico": "image/x-icon",
  ".wasm": "application/wasm",
};

/** Built web app: dist/web next to this file when installed, or ../dist/web when run from source. */
function webDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const d of [join(here, "web"), join(here, "..", "dist", "web")]) if (existsSync(join(d, "index.html"))) return d;
  return null;
}

function openBrowser(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    /* no browser; the URL is printed */
  }
}

/** The sample repo shipped in the package (demo/sample), from dist/ or from source. */
function demoDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const d of [join(here, "..", "demo", "sample"), join(here, "demo", "sample")]) if (existsSync(d)) return d;
  return null;
}

const command = runCommand(process.argv.slice(2));
if (command) process.exit(await command);

const opts = readArgs(process.argv.slice(2));
if (opts.demo) {
  const sample = demoDir();
  if (!sample) {
    console.error("demo sample not found in this install");
    process.exit(2);
  }
  // Demo data goes to one fixed temp folder: it never mixes with real progress, and repeated
  // demo runs reuse it instead of leaving a new folder behind each time.
  process.env.COGNITUNE_AGENT = "fake";
  process.env.COGNITUNE_HOME = join(tmpdir(), "cognitune-demo");
  process.env.COGNITUNE_FAKE_DELAY_MS ??= "1500";
  opts.folder = sample;
}
const store = new Store();
const app = new Hono();
// Lets the VS Code extension replace an older server on the port with its own. The custom header keeps a web
// page from triggering it: a cross-origin request with it needs a CORS preflight, which this server never allows.
app.post("/api/shutdown", (c) => {
  if (c.req.header("x-cognitune") !== "shutdown") return c.json({ error: "missing x-cognitune header" }, 400);
  stopAllLsp();
  stopHelpers();
  setTimeout(() => process.exit(0), 100);
  return c.json({ ok: true });
});
app.route("/api", createApi(store, { pruneEveryMs: 6 * 3_600_000 }));

const web = webDir();
app.get("*", (c) => {
  if (!web) return c.text("Web app not built. Run `npm run build`, or `npm run dev` and open http://localhost:5173.", 503);
  let rel: string;
  try {
    rel = decodeURIComponent(new URL(c.req.url).pathname).replace(/^\/+/, "");
  } catch {
    return c.text("Bad path", 400); // a stray "%" in the address
  }
  const file = resolve(web, rel);
  // Unknown paths are client routes: serve index.html. Only files inside the web folder ("web-other" is not).
  const inside = file.startsWith(web.endsWith(sep) ? web : web + sep);
  const target = inside && existsSync(file) && statSync(file).isFile() ? file : join(web, "index.html");
  const type = MIME[extname(target)] ?? "application/octet-stream";
  const cache = target.includes(`${join(web, "assets")}`) ? "public, max-age=31536000, immutable" : "no-cache";
  return c.body(readFileSync(target), 200, { "content-type": type, "cache-control": cache });
});

let path = "/";
if (opts.folder) {
  const root = resolve(opts.folder);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`not a folder: ${root}`);
    process.exit(2);
  }
  path = `/p/${store.openProject(root).id}/today`;
}

// Language servers also stop on their own when this process ends: each gets our pid in `initialize`.
const server = serve({ fetch: app.fetch, port: opts.port, hostname: opts.host }, (info) => {
  const url = `http://${opts.host === "0.0.0.0" ? "localhost" : opts.host}:${info.port}${path}`;
  console.log(`cognitune running at ${url}\ndata: ${store.home}\nCtrl+C to stop.`);
  // The agent skill calls this launcher: it now runs this cli on this port.
  try {
    writeLauncher(store.home, info.port);
    // Listed while it runs, so an agent's cli finds this server even when the launcher points at a stopped one.
    registerServer(store.home, info.port, VERSION);
  } catch (e) {
    console.error(`could not write the agent launcher: ${(e as Error).message}`);
  }
  if (opts.open && web) openBrowser(url);
});
attachLsp(server as Server, store);

