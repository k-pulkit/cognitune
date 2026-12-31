import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { isAbsolute, join } from "node:path";
import * as vscode from "vscode";
import { EditorHelp } from "./editorHelp";
import { type Choice, choices, holding, type Known, rootFor } from "./projects";
import { distroOf, elsewhere, localPath } from "./where";
import { details, unreachable } from "./failure";
import { pathAt, pathFrom, type Side, sideName, thisSide } from "../../src/core/wsl";
import { COLOR_IDS, findTheme, readSyntax, type ThemeEntry } from "./theme";

/**
 * cognitune in VS Code: the same app the `cognitune` CLI serves, shown in a panel.
 *
 * The extension finds a cognitune server on the configured port (127.0.0.1:4711 by default) or
 * starts the bundled one with VS Code's own Node. Reusing a running server matters: two servers
 * would write the same ~/.cognitune files. The panel is a webview holding the app in an iframe;
 * messages go both ways through the webview: "go to this page" in, "open this file" out.
 */

let out: vscode.OutputChannel;
let child: ChildProcess | undefined;
let panel: vscode.WebviewPanel | undefined;
let status: vscode.StatusBarItem;
/** Project id per folder, so a second command for the same folder skips the API call. */
const projectIds = new Map<string, string>();

/** The activity bar view: the commands as one-click rows, with the current file and cards due. */
class Actions implements vscode.TreeDataProvider<vscode.TreeItem> {
  due: number | undefined;
  /** The cognitune-guide skill's state, as a few words ("installed", "update available"). */
  skills: string | undefined;
  /** Feature switches from the server's settings (Settings > Features); off until read. */
  features: Record<string, boolean> = {};
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  refresh() {
    this.changed.fire();
  }
  getTreeItem(item: vscode.TreeItem) {
    return item;
  }
  getChildren(): vscode.TreeItem[] {
    const row = (label: string, icon: string, command: string, description?: string, tooltip?: string) => {
      const t = new vscode.TreeItem(label);
      t.iconPath = new vscode.ThemeIcon(icon);
      t.command = { title: label, command };
      t.description = description;
      t.tooltip = tooltip;
      return t;
    };
    const file = fileEditor()?.document.uri;
    const name = file?.scheme === "file" ? file.path.split("/").pop() : undefined;
    const folder = vscode.workspace.workspaceFolders?.[0]?.name;
    const on = (f: string) => !!this.features[f];
    return [
      on("today")
        ? row("Today", "home", "cognitune.open", folder, "What to review, what changed, where to go next")
        : row("Open cognitune", "home", "cognitune.open", folder, "Explore this project's code, lenses and guides"),
      row("Explain this file", "lightbulb", "cognitune.explain", name ?? "open a file first", "A lens on the open file; the result opens in the panel"),
      ...(on("quiz") ? [row("Quiz me on this file", "checklist", "cognitune.quiz", name, "Questions that check you understood the open file")] : []),
      row("Open this file in cognitune", "eye", "cognitune.lensFile", undefined, "Every lens and activity for the open file"),
      row("Uncommitted changes", "git-compare", "cognitune.quizChanges", undefined, "The diff of your working tree, ready for a lens or a guide"),
      ...(on("review") ? [row("Review cards", "mortar-board", "cognitune.review", this.due ? `${this.due} due` : this.due === 0 ? "none due" : undefined, "Spaced review of what you learned")] : []),
      row("Agent skills", "hubot", "cognitune.skills", this.skills, "Skills that let your coding agent (Claude Code, Codex, Copilot) write guides, lenses and review cards here"),
    ];
  }
}
const actions = new Actions();

/**
 * Read the feature switches from the server: the sidebar rows, and the context keys `cognitune.feature.<id>`
 * that the menus' `when` clauses use (package.json). Called when the server comes up and when VS Code or
 * the panel gets focus, so a change in Settings shows up without a reload.
 */
async function refreshFeatures(): Promise<void> {
  try {
    const r = await fetchJson<{ settings: Record<string, unknown> }>("/api/settings", { timeoutMs: 3000 });
    const next: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(r.settings)) if (k.startsWith("features.")) next[k.slice(9)] = v === true;
    if (JSON.stringify(next) === JSON.stringify(actions.features)) return;
    await applyFeatures(next);
    void extCtx.globalState.update(FEATURES_KEY, next);
  } catch {
    // No server yet: the rows and menus keep what they had (the last switches read, from activate).
  }
}

/** The last switches read, kept so the menus are right at the next start, before any server runs. */
const FEATURES_KEY = "cognitune.features";
async function applyFeatures(next: Record<string, boolean>): Promise<void> {
  actions.features = next;
  for (const [id, on] of Object.entries(next)) await vscode.commands.executeCommand("setContext", `cognitune.feature.${id}`, on);
  actions.refresh();
}

/**
 * The last file editor. With the cognitune panel focused there is no active text editor, but
 * "Lens this file" from the sidebar should still mean the file you were just in.
 */
let lastEditor: vscode.TextEditor | undefined;
const fileEditor = () => {
  const e = vscode.window.activeTextEditor;
  return e?.document.uri.scheme === "file" ? e : lastEditor;
};

const port = () => vscode.workspace.getConfiguration("cognitune").get<number>("port", 4711);
const base = () => `http://127.0.0.1:${port()}`;
/** Where the server runs: a window on Windows may talk to one inside WSL. */
let serverSide: Side = thisSide();
/** A path from the server, as this computer knows it. */
const fromServer = (path: string) => pathFrom(path, serverSide, thisSide());
const knownProjects = async () => (await fetchJson<(Known & { id: string })[]>("/api/projects")).map((p) => ({ ...p, root: fromServer(p.root) }));

async function fetchJson<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const timeoutMs = init?.timeoutMs ?? 5000;
  const r = await fetch(base() + path, { ...init, signal: AbortSignal.timeout(timeoutMs) }).catch((e) => { throw unreachable(e, base(), path, timeoutMs); });
  const data = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(data.error || `the server answered ${r.status} ${r.statusText} to ${path.split("?")[0]}`);
  return data;
}

/**
 * The server's health reply, or undefined when it does not answer within `timeoutMs`. A refused or
 * reset connection fails at once, and on WSL the Windows side drops connections in short bursts,
 * so a fast failure is tried again until the time is up: one dropped connection is not a dead server.
 */
async function health(timeoutMs = 3000): Promise<{ started?: string; side?: Side } | undefined> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      const h = await fetchJson<{ ok?: boolean; started?: string; side?: Side }>("/api/health", { timeoutMs: Math.max(500, until - Date.now()) });
      if (h.side) serverSide = h.side;
      return h.ok === true ? h : undefined;
    } catch {
      if (Date.now() + 400 >= until) return undefined;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

async function alive(timeoutMs = 3000): Promise<boolean> {
  return (await health(timeoutMs)) !== undefined;
}

/** "0.5.1" > "0.5.0"; a missing version (servers before 0.5.1 did not report one) counts as oldest. */
function older(running: string | undefined, mine: string): boolean {
  if (!running || running === "dev") return running !== "dev";
  const a = running.split(".").map(Number);
  const b = mine.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}

/** Versions this window already asked about, so the question comes once, not on every command. */
const keptOld = new Set<string>();

/**
 * An older cognitune on the port (another window still on the old extension, or an old `npx cognitune`) would
 * serve the old app. Offer to stop it and start ours. Returns true when ours should be started now.
 */
async function replaceOlder(ctx: vscode.ExtensionContext): Promise<boolean> {
  const mine = String(ctx.extension.packageJSON.version ?? "");
  let running: string | undefined;
  try {
    running = (await fetchJson<{ version?: string }>("/api/health", { timeoutMs: 3000 })).version;
  } catch {
    return false;
  }
  const label = running ?? "an older version";
  if (!older(running, mine) || keptOld.has(label)) return false;
  const pick = await vscode.window.showWarningMessage(
    `cognitune ${label} is already running on port ${port()}, so the panel would show the old app. Restart it with ${mine}?`,
    "Restart", "Use it anyway",
  );
  if (pick !== "Restart") {
    keptOld.add(label);
    return false;
  }
  try {
    await fetchJson("/api/shutdown", { method: "POST", headers: { "x-cognitune": "shutdown" }, timeoutMs: 3000 });
  } catch {
    keptOld.add(label);
    void vscode.window.showWarningMessage(
      `That cognitune (${label}) cannot be stopped from here. Reload or close the VS Code window that started it, or stop \`npx cognitune\`, then run "cognitune: Restart server".`,
    );
    return false;
  }
  for (let i = 0; i < 20 && (await alive(500)); i++) await new Promise((r) => setTimeout(r, 250));
  return true;
}

/**
 * A server on the port: the one already running, or the bundled one started now. The sidebar,
 * the status bar and a command can all ask at once, so they share one start.
 */
let starting: Promise<void> | undefined;
function ensureServer(ctx: vscode.ExtensionContext): Promise<void> {
  starting ??= startServer(ctx).finally(() => (starting = undefined));
  return starting;
}

async function startServer(ctx: vscode.ExtensionContext): Promise<void> {
  if (await alive() && !(await replaceOlder(ctx))) {
    state.server = "on";
    void refreshFeatures();
    return;
  }
  state.server = "starting";
  render();
  try {
    await spawnServer(ctx);
    state.server = "on";
    void refreshFeatures();
  } catch (e) {
    state.server = "off";
    throw e;
  } finally {
    render();
    scheduleStatus();
  }
}

async function spawnServer(ctx: vscode.ExtensionContext): Promise<void> {
  // Our server is still running, so it is busy, not gone: a big folder can keep it from
  // answering for a while. Wait for it; killing it here would drop work it is doing.
  if (child && child.exitCode === null) {
    for (let i = 0; i < 8; i++) if (await alive(5000)) return;
    throw new Error("the cognitune server is running but not answering (see Output > cognitune)");
  }
  const cli = join(ctx.extensionPath, "server", "cli.mjs");
  out.appendLine(`starting ${cli} on port ${port()}`);
  // ELECTRON_RUN_AS_NODE turns VS Code's own binary into plain Node, so the user needs no Node install.
  child = spawn(process.execPath, [cli, "--port", String(port()), "--no-open"], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d) => out.append(String(d)));
  child.stderr?.on("data", (d) => out.append(String(d)));
  const started = child;
  // However it ends (Stop, a crash), the status bar should say so.
  started.on("exit", () => {
    if (child !== started) return;
    child = undefined;
    Object.assign(state, { server: "off", jobs: [] });
    render();
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("cognitune server did not start within 20s (see Output > cognitune)")), 20_000);
    const done = (err?: Error) => {
      clearTimeout(timer);
      started.stdout?.off("data", onData);
      if (err) reject(err);
      else resolve();
    };
    const onData = (d: Buffer) => String(d).includes("cognitune running at") && done();
    started.stdout?.on("data", onData);
    started.on("error", (e) => done(e));
    started.on("exit", (code, signal) =>
      done(new Error(`cognitune server stopped (${signal ?? `exit ${code}`}). Is port ${port()} used by something else? Change cognitune.port, or see Output > cognitune.`)));
  });
}

/** The folders open in this window that are on this disk; the Agents window may have none, or ones of its own kind. */
const openFolders = () => (vscode.workspace.workspaceFolders ?? []).flatMap((f) => {
  const path = localPath(f.uri);
  return path ? [{ name: f.name, path }] : [];
});

/**
 * The folder to open as a project: the one holding `uri`, else the only (or a picked) workspace folder, else a
 * known project that holds `uri`, else one picked from a list. Undefined when the user closed the list. With
 * `mustHold`, only folders that hold `uri` are offered. The server must be up.
 */
async function folderFor(uri?: vscode.Uri, mustHold = false): Promise<string | undefined> {
  const own = uri && vscode.workspace.getWorkspaceFolder(uri);
  const at = own && localPath(own.uri);
  if (at) return at;
  if (uri && elsewhere(uri)) throw new Error(notHere(uri));
  const all = openFolders();
  const path = uri && localPath(uri);
  const known = !all.length || (path && mustHold) ? await knownProjects() : [];
  const held = path && holding(path, known.map((p) => p.root));
  if (held) return held;
  if (all.length && !(path && mustHold)) {
    return all.length === 1 ? all[0].path : pickFolder(choices([], undefined, false, all.map((f) => ({ name: f.name, root: f.path }))));
  }
  return pickFolder(choices(known, path, mustHold), mustHold);
}

const notHere = (uri: vscode.Uri) => `"${uri.path}" is on another computer (${uri.scheme}, ${distroOf(uri) ? `WSL ${distroOf(uri)}` : uri.authority || "no name"}), which cognitune on ${sideName(thisSide())} cannot read from this window. Open the folder in a VS Code window connected to that computer and use cognitune there.`;

/** Log a failure with everything around it, and show it. `uri` is what it was about. */
function failed(doing: string, e: unknown, uri?: vscode.Uri): void {
  logFailure(doing, e, uri);
  void vscode.window.showErrorMessage(`cognitune: ${e instanceof Error ? e.message : String(e)}`, "Show log").then((a) => a && out.show());
}
function logFailure(doing: string, e: unknown, uri?: vscode.Uri): void {
  out.appendLine(details(doing, e, {
    about: uri?.toString(true),
    folders: (vscode.workspace.workspaceFolders ?? []).map((f) => `${f.uri.toString(true)} -> ${localPath(f.uri) ?? "not on this computer"}`).join(", ") || "none open",
    window: [`VS Code ${vscode.version}`, sideName(thisSide()), vscode.env.remoteName && `connected to ${vscode.env.remoteName}`, (vscode.workspace as { isAgentManaged?: boolean }).isAgentManaged && "Agents window"].filter(Boolean).join(", "),
    cognitune: `${String(extCtx.extension.packageJSON.version)}, server at ${base()} on ${sideName(serverSide)}${child ? ", started by this window" : ""}`,
  }));
}

/** The folder picked from a list; undefined when it was closed. */
async function pickFolder(list: Choice[], mustHold = false): Promise<string | undefined> {
  const pick = await vscode.window.showQuickPick(list, {
    title: "cognitune: which project?", placeHolder: mustHold ? "The agent looks through this folder to answer" : "Type to search your projects", matchOnDescription: true, ignoreFocusOut: true,
  });
  if (!pick || pick.root) return pick?.root;
  const uri = (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: "Use this folder" }))?.[0];
  if (uri && !localPath(uri)) throw new Error(notHere(uri));
  return uri && localPath(uri);
}

type Skill = { name: string; scope: "user" | "project"; installed: boolean; current: boolean };

/** Reads the skill's state for a project and shows it on the sidebar row. */
async function skillState(id: string): Promise<{ skills: Skill[] }> {
  const r = await fetchJson<{ skills: Skill[] }>(`/api/skills?project=${id}`);
  const on = r.skills.filter((s) => s.installed);
  actions.skills = !on.length ? "not installed" : on.some((s) => !s.current) ? "update available" : "installed";
  actions.refresh();
  return r;
}

async function projectId(root: string): Promise<string> {
  const known = projectIds.get(root);
  if (known) return known;
  const p = await fetchJson<{ id: string }>("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ root }),
  });
  projectIds.set(root, p.id);
  return p.id;
}

interface TreeNode { path: string; kind: "file" | "dir"; children?: TreeNode[] }
/** The project's files, as absolute paths. */
async function projectFiles(id: string): Promise<string[]> {
  const flat = (n: TreeNode): string[] => (n.kind === "file" ? [n.path] : (n.children ?? []).flatMap(flat));
  return (await fetchJson<TreeNode[]>(`/api/projects/${id}/tree`, { timeoutMs: 20_000 })).flatMap(flat).map(fromServer);
}

/** Show the app at `path` (e.g. /p/<id>/today): move the open panel there, or open a new one. */
async function show(ctx: vscode.ExtensionContext, path: string) {
  lastPath = path;
  if (panel) {
    panel.reveal(undefined, true);
    // A live app moves without a reload. An app that never said "ready" is an error page (the
    // server was down when it loaded, or went away since): load it again.
    if (appReady) void panel.webview.postMessage({ cognitune: { type: "navigate", to: path } });
    else loadPanel(path, "the app in the panel never said ready");
    return;
  }
  // asExternalUri maps the port when VS Code runs remote (WSL, SSH, containers); locally it is a no-op.
  origin = (await vscode.env.asExternalUri(vscode.Uri.parse(base()))).toString(true).replace(/\/$/, "");
  panel = vscode.window.createWebviewPanel("cognitune", "cognitune", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [],
  });
  panel.iconPath = vscode.Uri.joinPath(ctx.extensionUri, "icon.png");
  loadPanel(path, "panel opened");
  panel.onDidDispose(() => (panel = undefined));
  // The status check is what notices a lost server, so make sure it runs while the panel is open.
  if (!tick) scheduleStatus();
  panel.webview.onDidReceiveMessage((m) => onAppMessage(m?.cognitune));
}

/** The extension context, for the status check that restarts a lost server. */
let extCtx: vscode.ExtensionContext;

/** Where the panel's iframe points, so a restart can load it again. */
let origin = "";
/** The page last shown, and whether the app in the panel has said "ready" since it was loaded. */
let lastPath = "/";
let appReady = false;
/** The status check saw the server gone while the panel was open. */
let panelLostServer = false;
/** The `started` id of the server last heard from; a different id later means it was replaced. */
let serverId: string | undefined;
/** When our own running server stopped answering health checks (0 = it answers). */
let quietSince = 0;
let loadedAt = 0;

/** (Re)load the app in the panel. A new html string (new nonce) reloads the iframe. The reason goes to the
 * log, so a panel that went blank or jumped can be traced to the reload that caused it. */
function loadPanel(path: string, why: string) {
  if (!panel) return;
  out.appendLine(`${new Date().toISOString()} loading the panel at ${path}: ${why}`);
  appReady = false;
  panelLostServer = false;
  loadedAt = Date.now();
  panel.webview.html = page(origin, path);
}

const OUTSIDE = () =>
  `The cognitune server on port ${port()} was started outside this window (a terminal or another VS Code window). Stop it there, or press Ctrl+C in its terminal.`;

/** Stop the server this window started. Returns false if the running one is not ours. */
async function stopServer(): Promise<boolean> {
  const c = child;
  if (!c || c.exitCode !== null) return !(await alive());
  await new Promise<void>((resolve) => {
    const hard = setTimeout(() => c.kill("SIGKILL"), 5000);
    c.once("exit", () => {
      clearTimeout(hard);
      resolve();
    });
    c.kill();
  });
  out.appendLine("server stopped");
  return true;
}

/** The webview: one full-size iframe, and a relay between it and the extension. */
function page(origin: string, path: string): string {
  const nonce = randomBytes(16).toString("base64");
  const src = origin + path;
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; script-src 'nonce-${nonce}'; style-src 'unsafe-inline';">
<style>html,body,iframe{margin:0;padding:0;border:0;width:100%;height:100%;overflow:hidden;display:block}</style>
</head><body>
<iframe id="app" src="${src}" allow="clipboard-read; clipboard-write"></iframe>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const app = document.getElementById("app");
  const toApp = (data) => app.contentWindow.postMessage(data, ${JSON.stringify(origin)});
  // The theme's colours: VS Code sets them as variables on this page and updates them on a theme change.
  const IDS = ${JSON.stringify(COLOR_IDS)};
  let sent = "";
  function sendColors(always) {
    const css = getComputedStyle(document.documentElement);
    const colors = {};
    for (const id of IDS) {
      const v = css.getPropertyValue("--vscode-" + id).trim();
      if (v) colors[id] = v;
    }
    const has = (c) => document.body.classList.contains(c);
    const kind = has("vscode-high-contrast-light") ? "hc-light" : has("vscode-high-contrast") ? "hc-dark" : has("vscode-light") ? "light" : "dark";
    const now = JSON.stringify([kind, colors]);
    if (!always && now === sent) return;
    sent = now;
    toApp({ cognitune: { type: "colors", kind, colors } });
  }
  let timer;
  const watch = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(sendColors, 30);
  });
  watch.observe(document.documentElement, { attributes: true });
  watch.observe(document.body, { attributes: true });
  window.addEventListener("message", (e) => {
    if (!e.data || !e.data.cognitune) return;
    if (e.source === app.contentWindow && e.data.cognitune.type === "ready") sendColors(true);
    // From the app (the iframe): pass up to the extension. Anything else came from the extension.
    if (e.source === app.contentWindow) vscode.postMessage(e.data);
    else if (e.origin.startsWith("vscode-webview:")) toApp(e.data);
  });
</script>
</body></html>`;
}

/** The editor's font size, which the app uses for code until its own setting says otherwise. */
function sendEditorSettings() {
  const fontSize = vscode.workspace.getConfiguration("editor").get<number>("fontSize");
  void panel?.webview.postMessage({ cognitune: { type: "editor", fontSize } });
}

/** The active theme's syntax colours, read from its file; null makes the app use its own. */
function sendSyntax() {
  if (!panel) return;
  const get = (section: string, key: string) => vscode.workspace.getConfiguration(section).get<unknown>(key);
  const chosen = get("workbench", "colorTheme");
  const preferred = ["preferredDarkColorTheme", "preferredLightColorTheme", "preferredHighContrastColorTheme", "preferredHighContrastLightColorTheme"].map((k) => get("workbench", k));
  const wanted = (get("window", "autoDetectColorScheme") ? [...preferred, chosen] : [chosen, ...preferred]).filter((n): n is string => typeof n === "string");
  const entries = vscode.extensions.all.flatMap((e) =>
    ((e.packageJSON?.contributes?.themes ?? []) as Omit<ThemeEntry, "root">[]).filter((t) => typeof t?.path === "string").map((t) => ({ ...t, root: e.extensionPath })),
  );
  const entry = findTheme(entries, wanted, vscode.window.activeColorTheme.kind);
  const theme = readSyntax(entry, get("editor", "tokenColorCustomizations"));
  if (!theme) out.appendLine(`no syntax colours for the theme "${wanted[0]}": ${entry ? "its file could not be read" : "it was not found"}; using the built-in ones`);
  void panel.webview.postMessage({ cognitune: { type: "syntax", theme } });
}

/** "Open this file at this line", sent by the app's "open in editor" buttons. */
async function onAppMessage(m: { type?: string; path?: unknown; line?: unknown } | undefined) {
  if (m?.type === "ready") {
    appReady = true;
    sendEditorSettings();
    sendSyntax();
    return;
  }
  // The app moved to another page: a reload (a restarted server) comes back there, not to the page
  // the last command opened.
  if (m?.type === "at") {
    if (typeof m.path === "string" && m.path.startsWith("/")) lastPath = m.path;
    return;
  }
  if (m?.type !== "reveal" || typeof m.path !== "string") return;
  const path = fromServer(m.path);
  if (!isAbsolute(path)) return;
  const line = typeof m.line === "number" && m.line > 0 ? m.line - 1 : 0;
  const pos = new vscode.Position(line, 0);
  try {
    await vscode.window.showTextDocument(vscode.Uri.file(path), {
      viewColumn: vscode.ViewColumn.One,
      selection: new vscode.Range(pos, pos),
      preview: false,
    });
  } catch (e) {
    failed("opening a file from the panel", new Error(`could not open ${path}: ${(e as Error).message}`), vscode.Uri.file(path));
  }
}

/** Job kinds as the status bar names them. */
const KIND: Record<string, string> = {
  lens: "Lens", quiz: "Quiz", grade: "Grading", practice: "Practice", review: "Review", teachback: "Teach-back",
  tutor: "Tutor", walk: "Walkthrough", walkcheck: "Checking", hunt: "Bug hunt", huntgrade: "Grading", path: "Path",
};

/**
 * The status bar item: whether the server is up, model jobs running (from the app or from here),
 * and review cards due. It only watches: looking at it never starts a server.
 */
const state: { server: "off" | "starting" | "on"; pid?: string; due?: number; jobs: { kind: string; startedAt: string; label?: string }[] } = { server: "off", jobs: [] };
let tick: NodeJS.Timeout | undefined;
let lastDue = 0;

function render() {
  const n = state.jobs.length;
  if (state.server === "starting") {
    status.text = "$(loading~spin) cognitune";
    status.tooltip = "Starting the cognitune server…";
    status.command = { title: "Log", command: "cognitune.showLog" };
  } else if (state.server === "on" && n) {
    const j = state.jobs[0];
    const secs = Math.max(0, Math.round((Date.now() - Date.parse(j.startedAt)) / 1000));
    // The label says what it is ("Rework · Watermarks vs..."); the bar shows its first part.
    const name = (x: { kind: string; label?: string }) => x.label ?? KIND[x.kind] ?? x.kind;
    const short = name(j).length > 40 ? `${name(j).slice(0, 39)}…` : name(j);
    status.text = `$(loading~spin) cognitune · ${short} ${secs}s${n > 1 ? ` +${n - 1}` : ""}`;
    status.tooltip = `Running:\n${state.jobs.map(name).join("\n")}\nThe result opens when it is done.`;
    status.command = { title: "Open", command: "cognitune.open" };
  } else if (state.server === "on") {
    const due = state.due ?? 0;
    status.text = due ? `$(mortar-board) cognitune · ${due} due` : "$(mortar-board) cognitune";
    status.tooltip = `Ready on 127.0.0.1:${port()}. ${due ? `${due} review card${due === 1 ? "" : "s"} due. Click to review.` : "Click to open."}`;
    status.command = { title: due ? "Review" : "Open", command: due ? "cognitune.review" : "cognitune.open" };
  } else {
    status.text = "$(circle-slash) cognitune";
    status.tooltip = "The cognitune server is not running. Click to start it.";
    status.command = { title: "Open", command: "cognitune.open" };
  }
  status.show();
}

/** Ask the server how things are: up or not, running jobs, and (every few minutes) cards due. */
async function refreshStatus() {
  if (state.server === "starting") return render();
  // A busy server (indexing a big folder) can miss the quick check: ask again, patiently, before
  // treating it as gone, because "gone" restarts it and reloads the panel.
  let h = (await health()) ?? (await health(10_000));
  let lostContact = false;
  if (!h) {
    // Our own server process is still running, so it is busy or the connection is being dropped,
    // not gone. Reloading the panel now would only flash a page that still works.
    if (child && child.exitCode === null) {
      if (!quietSince) out.appendLine(`${new Date().toISOString()} the server is running but did not answer two health checks; waiting, the panel is left alone`);
      quietSince ||= Date.now();
      return render();
    }
    lostContact = true;
    Object.assign(state, { server: "off", jobs: [] });
    render();
    // The window that started the shared server closed or reloaded (a VS Code update reloads every
    // window), so the open panel shows a dead page. Start a server again and reload the panel.
    if (!panel) return;
    try {
      await ensureServer(extCtx);
    } catch (e) {
      // Another window may have won the race for the port; the next round finds its server.
      out.appendLine(`restart after the server went away: ${(e as Error).message}`);
    }
    h = await health();
    if (!h) return;
  }
  if (quietSince) out.appendLine(`${new Date().toISOString()} the server answers again after ${Math.round((Date.now() - quietSince) / 1000)} s`);
  quietSince = 0;
  // Contact was lost and a different server answers now (an older server reports no id, so it
  // counts as different): the page in the panel belongs to a server that is gone.
  if (lostContact && (h.started === undefined || h.started !== serverId)) panelLostServer = true;
  serverId = h.started;
  state.server = "on";
  void refreshFeatures(); // each health check: a switch changed in the panel's Settings shows up here too
  // Also: the panel loaded while a server was being swapped (another window chose "Restart"), so the
  // app never came up. Every server since the extension's first version sends "ready" within a second.
  if (panel && (panelLostServer || (!appReady && Date.now() - loadedAt > 10_000)))
    loadPanel(lastPath, panelLostServer ? "a different server answers after contact was lost" : "the app in the panel never said ready within 10 s");
  // Follow this folder's project if it already is one; never add it just for the status bar.
  if (!state.pid) {
    const root = openFolders()[0]?.path;
    try {
      const known = (await knownProjects()).find((p) => p.root === root);
      if (known) state.pid = known.id;
    } catch {
      /* next round */
    }
  }
  if (state.pid) {
    try {
      const p = await fetchJson<{ running?: { kind: string; startedAt: string; label?: string }[] }>(`/api/projects/${state.pid}`);
      state.jobs = p.running ?? [];
      if (Date.now() - lastDue > 5 * 60_000 || state.due === undefined) {
        lastDue = Date.now();
        state.due = (await fetchJson<unknown[]>(`/api/projects/${state.pid}/cards/due`)).length;
        actions.due = state.due;
        actions.refresh();
      }
    } catch {
      /* next round */
    }
  }
  render();
}

/** Check often while something is moving (a job's timer, a start), rarely when idle. */
function scheduleStatus() {
  if (tick) clearTimeout(tick);
  const busy = state.server === "starting" || state.jobs.length > 0;
  tick = setTimeout(async () => {
    await refreshStatus();
    scheduleStatus();
  }, busy ? 1000 : 30_000);
}

/** The project the status bar follows; cards due are read again right away. */
function watchDue(_ctx: vscode.ExtensionContext, id: string) {
  if (state.pid !== id) state.due = undefined;
  state.pid = id;
  void refreshStatus().then(scheduleStatus);
}

/** Run a command body with the server up and the folder's project open; errors become a message. */
function command(ctx: vscode.ExtensionContext, body: (id: string, arg?: unknown, all?: unknown) => Promise<string | undefined>) {
  // From the Explorer, VS Code passes the clicked item and then every selected item.
  return async (arg?: unknown, all?: unknown) => {
    try {
      const uri = arg instanceof vscode.Uri ? arg : (arg as { rootUri?: vscode.Uri })?.rootUri ?? fileEditor()?.document.uri;
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "cognitune" }, () => ensureServer(ctx));
      const root = await folderFor(uri);
      if (!root) return;
      const id = await projectId(root);
      watchDue(ctx, id);
      const path = await body(id, arg, all);
      if (path) await show(ctx, path);
    } catch (e) {
      failed("a command", e, arg instanceof vscode.Uri ? arg : fileEditor()?.document.uri);
    }
  };
}

/** Most files one activity takes; more would not fit a model's context. */
const MAX_FILES = 200;
/** Folders expand to their files, minus what is never worth reading (on top of files.exclude). */
const SKIP = "**/{node_modules,.git,dist,build,out,.venv,venv,__pycache__,.next,coverage,target}/**";

/** The files a menu command is about: the Explorer selection (folders expanded), or the active file. */
async function filesOf(arg: unknown, all: unknown): Promise<string[]> {
  const uris = (Array.isArray(all) && all.length ? all : [arg instanceof vscode.Uri ? arg : fileEditor()?.document.uri])
    .filter((u): u is vscode.Uri => u instanceof vscode.Uri && u.scheme === "file");
  const files: string[] = [];
  for (const u of uris) {
    const stat = await vscode.workspace.fs.stat(u);
    if (stat.type & vscode.FileType.Directory) {
      const found = await vscode.workspace.findFiles(new vscode.RelativePattern(u, "**/*"), SKIP, MAX_FILES);
      files.push(...found.map((f) => f.fsPath).sort());
    } else files.push(u.fsPath);
  }
  return [...new Set(files)].slice(0, MAX_FILES);
}

interface Job { id: string; status: "running" | "done" | "failed"; resultId?: string; error?: string }

/**
 * Start a model job the way the app does (POST, then poll), with progress in a notification,
 * and open the result in the panel when it is done. Cancel stops waiting, not the job: the app
 * shows it in its status bar when it finishes.
 */
async function runJob(ctx: vscode.ExtensionContext, id: string, what: string, path: string, body: object, route: string) {
  const job = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `cognitune: ${what}`, cancellable: true },
    async (progress, cancel) => {
      let j = await fetchJson<Job>(`/api/projects/${id}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        timeoutMs: 30_000,
      });
      const t0 = Date.now();
      void refreshStatus().then(scheduleStatus);
      while (j.status === "running" && !cancel.isCancellationRequested) {
        await new Promise((r) => setTimeout(r, 1500));
        j = await fetchJson<Job>(`/api/jobs/${j.id}`);
        progress.report({ message: `${Math.round((Date.now() - t0) / 1000)}s` });
      }
      return j;
    },
  );
  if (job.status === "failed") throw new Error(job.error ?? `${what} failed`);
  if (job.status === "done" && job.resultId) await show(ctx, `/p/${id}/${route}/${job.resultId}`);
}

const plural = (n: number) => (n === 1 ? "1 file" : `${n} files`);

export function activate(ctx: vscode.ExtensionContext) {
  extCtx = ctx;
  const known = ctx.globalState.get<Record<string, boolean>>(FEATURES_KEY);
  if (known) void applyFeatures(known);
  out = vscode.window.createOutputChannel("cognitune");
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50);
  ctx.subscriptions.push(out, status);
  ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("editor.fontSize") && sendEditorSettings()));
  ctx.subscriptions.push(vscode.window.onDidChangeActiveColorTheme(() => sendSyntax()));
  const THEME_SETTINGS = ["workbench.colorTheme", "workbench.preferredDarkColorTheme", "workbench.preferredLightColorTheme", "window.autoDetectColorScheme", "editor.tokenColorCustomizations"];
  ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => THEME_SETTINGS.some((s) => e.affectsConfiguration(s)) && sendSyntax()));
  ctx.subscriptions.push(vscode.window.onDidChangeWindowState((w) => w.focused && state.server === "on" && void refreshFeatures()));

  const reg = (name: string, fn: (arg?: unknown) => Promise<void>) => ctx.subscriptions.push(vscode.commands.registerCommand(name, fn));

  reg("cognitune.showLog", async () => out.show());
  reg("cognitune.stop", async () => {
    if (!(await stopServer())) return void vscode.window.showInformationMessage(OUTSIDE());
    panel?.dispose(); // its app would only show errors now
    Object.assign(state, { server: "off", jobs: [] });
    render();
  });
  reg("cognitune.restart", async () => {
    try {
      if (!(await stopServer())) return void vscode.window.showInformationMessage(OUTSIDE());
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "cognitune" }, () => ensureServer(ctx));
      loadPanel(state.pid ? `/p/${state.pid}` : lastPath, "server restarted from the Restart command");
      void vscode.window.setStatusBarMessage("cognitune: server restarted", 3000);
    } catch (e) {
      failed("Restart server", e);
    }
  });
  // Show the state from the start (a server left running from a terminal counts), then keep watching.
  if (vscode.workspace.workspaceFolders?.length) void refreshStatus().then(scheduleStatus);
  ctx.subscriptions.push({ dispose: () => tick && clearTimeout(tick) });

  const view = vscode.window.createTreeView("cognitune.actions", { treeDataProvider: actions });
  lastEditor = fileEditor();
  ctx.subscriptions.push(view, vscode.window.onDidChangeActiveTextEditor((e) => {
    if (e?.document.uri.scheme === "file") lastEditor = e;
    actions.refresh();
  }));
  // Opening the view shows cards due, but only from a server that is already running: just
  // looking at the sidebar should not start one.
  const quietDue = async () => {
    const root = openFolders()[0]?.path;
    if (!root || !(await alive())) return;
    try {
      const id = await projectId(root);
      watchDue(ctx, id);
      await skillState(id);
    } catch {
      /* the next command reports errors */
    }
  };
  ctx.subscriptions.push(view.onDidChangeVisibility((e) => e.visible && void quietDue()));
  if (view.visible) void quietDue();
  reg("cognitune.refresh", async () => {
    actions.refresh();
    await quietDue();
  });

  // Install, update or remove the skill that lets coding agents write guides (the same installer as Settings).
  reg("cognitune.skills", command(ctx, async (id) => {
    const { skills } = await skillState(id);
    const where = (s: Skill) => (s.scope === "user" ? "for you (every project)" : "for this project only");
    const missing = skills.filter((s) => s.scope === "user" && (!s.installed || !s.current));
    const items = [
      ...(missing.length > 1 ? [{
        label: missing.some((s) => s.installed) ? "Install or update all for you (every project)" : "Install all for you (every project)",
        description: missing.map((s) => s.name).join(", "), list: missing, remove: false,
      }] : []),
      ...skills.flatMap((s) => [
        ...(!s.installed || !s.current ? [{ label: `${s.installed ? "Update" : "Install"} ${s.name} ${where(s)}`, list: [s], remove: false }] : []),
        ...(s.installed ? [{ label: `Remove ${s.name} ${where(s)}`, description: "moved to the cognitune archive", list: [s], remove: true }] : []),
      ]),
      { label: "Open Settings", description: "Agent skills" },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: "Skills for Claude Code, Codex and Copilot: guides, lenses, cards" });
    if (!pick) return undefined;
    if (!pick.list) return `/settings?project=${id}`;
    try {
      for (const s of pick.list) await fetchJson(`/api/skills/${s.scope}?skill=${s.name}&project=${id}`, { method: pick.remove ? "DELETE" : "PUT" });
    } finally {
      // Also after a failed request: the ones before it did change, and the sidebar row should say so.
      await skillState(id).catch(() => undefined);
    }
    const names = pick.list.length === 1 ? `skill ${pick.list[0].name}` : `${pick.list.length} skills`;
    void vscode.window.setStatusBarMessage(`cognitune: ${names} ${pick.remove ? "removed" : "installed"} ${where(pick.list[0])}`, 4000);
    return undefined;
  }));

  // Alt+A in the editor.
  const help = new EditorHelp({
    base, ensureServer: () => ensureServer(ctx), projectId,
    folderFor: async (uri, mustHold) => {
      const known = (await knownProjects()).map((p) => p.root), path = uri && localPath(uri);
      return (path && rootFor(path, openFolders().map((f) => f.path), known)) || folderFor(uri, mustHold);
    },
    files: projectFiles, failed: logFailure,
    openSettings: () => show(ctx, "/settings"),
  });
  ctx.subscriptions.push(help);

  reg("cognitune.open", command(ctx, async (id) => `/p/${id}`));
  // Always asks, also with a folder open: the way to another project without opening its folder.
  reg("cognitune.pickProject", async () => {
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: "cognitune" }, () => ensureServer(ctx));
      const here = openFolders().map((f) => ({ name: f.name, root: f.path }));
      const root = await pickFolder(choices(await knownProjects(), undefined, false, here));
      if (!root) return;
      const id = await projectId(root);
      watchDue(ctx, id);
      await show(ctx, `/p/${id}`);
    } catch (e) {
      failed("Open a project", e);
    }
  });
  reg("cognitune.review", command(ctx, async (id) => `/p/${id}/review`));

  // From the editor (title or context menu), the Explorer, or the palette (the active editor).
  reg("cognitune.lensFile", command(ctx, async (id, arg) => {
    const editor = fileEditor();
    const uri = arg instanceof vscode.Uri ? arg : editor?.document.uri;
    if (!uri || uri.scheme !== "file") {
      void vscode.window.showInformationMessage("cognitune: open a file first.");
      return undefined;
    }
    const line = editor && editor.document.uri.toString() === uri.toString() ? editor.selection.active.line + 1 : undefined;
    return `/p/${id}/explore?open=${encodeURIComponent(pathAt(uri.fsPath, serverSide))}${line ? `&line=${line}` : ""}`;
  }));

  // Explorer, several items selected or a folder: all of them become the lens context (a folder
  // means the files under it). The app resolves folders against its own file tree.
  reg("cognitune.lensSelection", command(ctx, async (id, arg, all) => {
    const picked = (Array.isArray(all) && all.length ? all : [arg]).filter((u): u is vscode.Uri => u instanceof vscode.Uri && u.scheme === "file");
    if (!picked.length) return undefined;
    const q = new URLSearchParams();
    for (const u of picked) q.append("pick", pathAt(u.fsPath, serverSide));
    return `/p/${id}/explore?${q}`;
  }));

  // ---- The right-click "cognitune" menu: start an activity on the selected files directly. ----
  /** A menu command: resolve the files, run `start` (which starts a job), errors as a message. */
  const act = (name: string, start: (id: string, files: string[]) => Promise<void>) =>
    reg(name, command(ctx, async (id, arg, all) => {
      const files = await filesOf(arg, all);
      if (!files.length) {
        void vscode.window.showInformationMessage("cognitune: select a file or folder first.");
        return undefined;
      }
      await start(id, files);
      return undefined;
    }));
  const lens = (kind: string, label: string, extra: object = {}) => (id: string, files: string[]) =>
    runJob(ctx, id, `${label} · ${plural(files.length)}`, "lenses", { files, kind, ...extra }, "lens");

  act("cognitune.explain", lens("explain", "Explain"));
  act("cognitune.flow", lens("flow", "Data flow"));
  act("cognitune.failure", lens("failure", "Failure modes"));
  act("cognitune.lensPick", async (id, files) => {
    const kinds = await fetchJson<{ id: string; label: string; blurb: string }[]>("/api/lens-kinds");
    const own = { label: "$(comment) Ask your own question…", id: "custom", detail: "The lens answers one question you write" };
    const pick = await vscode.window.showQuickPick(
      [own, ...kinds.filter((k) => k.id !== "change").map((k) => ({ label: k.label, id: k.id, detail: k.blurb }))],
      { title: `Lens on ${plural(files.length)}`, placeHolder: "Pick a lens" },
    );
    if (!pick) return;
    if (pick.id !== "custom") return lens(pick.id, pick.label)(id, files);
    const question = await vscode.window.showInputBox({ title: "Your question", placeHolder: "e.g. What happens when a job fails twice?" });
    if (question?.trim()) await lens("custom", "Lens", { question: question.trim() })(id, files);
  });
  act("cognitune.quiz", (id, files) => runJob(ctx, id, `Quiz · ${plural(files.length)}`, "quizzes", { files }, "quiz"));
  act("cognitune.tutor", async (id, files) => {
    const text = await vscode.window.showInputBox({ title: "Ask the tutor", placeHolder: "What do you want to understand? It answers with hints, not the answer." });
    if (text?.trim()) await runJob(ctx, id, "Tutor", "threads", { files, text: text.trim() }, "tutor");
  });
  act("cognitune.teach", async (id, files) => {
    const text = await vscode.window.showInputBox({
      title: `Teach it back: explain ${plural(files.length)} in your own words`,
      placeHolder: "What it does, how, and why. The grader marks what you got right and what you missed.",
      validateInput: (v) => (v.trim().length < 20 ? "A sentence or two at least (20+ characters)" : undefined),
    });
    if (text?.trim()) await runJob(ctx, id, "Teach-back", "teachbacks", { files, text: text.trim() }, "teach");
  });
  act("cognitune.walk", (id, files) => runJob(ctx, id, "Walkthrough", "walks", { file: files[0] }, "walk"));
  act("cognitune.hunt", (id, files) => runJob(ctx, id, "Bug hunt", "hunts", { file: files[0], level: 1 }, "hunt"));
  act("cognitune.practice", (id, files) => runJob(ctx, id, `Practice · ${plural(files.length)}`, "practice", { files, level: 2 }, "practice"));

  // From the Source Control title bar: the arg is the repo's SourceControl, with its root.
  reg("cognitune.quizChanges", command(ctx, async (id, arg) => {
    const repo = (arg as { rootUri?: vscode.Uri })?.rootUri?.fsPath;
    return `/p/${id}/changes${repo ? `?repo=${encodeURIComponent(pathAt(repo, serverSide))}` : ""}`;
  }));
  return { help }; // for the test run in a real editor (test/vscode)
}

export function deactivate() {
  // Only the server this window started; one the user runs from a terminal stays up.
  if (child && child.exitCode === null) child.kill();
}
