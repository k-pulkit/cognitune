import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { mapCardPaths, mapLensPaths } from "./core/agent-import.js";
import { liveServers } from "./core/servers.js";
import { addToPath } from "./core/path-setup.js";
import { installSkill, launcherPath, removeSkill, skillArchive, skillDef, SKILLS, skillStatus, writeLauncher, type SkillStatus } from "./core/skills.js";
import { Store } from "./core/store.js";
import { defaultPort, VERSION } from "./core/meta.js";

/** Subcommands of the cli that talk to a running server instead of starting one. */
export const COMMANDS_HELP = `Commands:
  cognitune guide import [file|-] [--update <id>] [--project <id|folder>] [--port <n>]
                   Save a guide your coding agent wrote (JSON, stdin by default) into the open
                   project that holds the current folder; prints the project and the link.
                   --update replaces that guide (its lens and your questions move to the new one).
  cognitune guide list | show <id> | delete <id>  [--project <id|folder>] [--port <n>]
                   The project's guides; one guide as import takes it (to edit and send back
                   with --update); delete moves a guide and its lens to the archive.
                   These need a running cognitune.
  cognitune lens import [file|-] [--update <id>] [--project <id|folder>] [--port <n>]
                   Save a lens your coding agent wrote from an explanation it gave (JSON, stdin by
                   default); every cited file and line is checked. --update replaces that lens.
  cognitune lens list | show <id> | delete <id>  [--project <id|folder>] [--port <n>]
                   The project's lenses; one lens as import takes it; delete moves it to the archive.
  cognitune cards import [file|-] [--project <id|folder>] [--port <n>]
                   Save review cards your coding agent wrote ({"cards": [{front, back, file?,
                   line?}]}); cited lines are checked, a card you already have is skipped.
  cognitune status
                   The running cognitune servers: port, open projects, and which one the
                   commands here use (the launcher's, else one that has this folder open).
  cognitune skills [status|install|remove] [--project] [--skill guide|lens|cards]
                   The skills that let Claude Code, Codex and Copilot write guides, lenses and
                   cards into cognitune, for you (~/.claude/skills, ~/.agents/skills) or with
                   --project for the current folder. No --skill: all of them. Remove moves a
                   skill to the cognitune archive.`;

/** Runs a subcommand and resolves to its exit code, or undefined when argv is not one. */
export function runCommand(argv: string[], cwd = process.cwd()): Promise<number> | undefined {
  const run = async (f: () => number | Promise<number>) => {
    try {
      return await f();
    } catch (e) {
      // A bad option (node:util parseArgs): say which, like the server cli does.
      if (!String((e as { code?: string }).code).startsWith("ERR_PARSE_ARGS")) throw e;
      console.error(`${(e as Error).message}\n\n${COMMANDS_HELP}`);
      return 2;
    }
  };
  if (argv[0] === "guide" && ["import", "list", "show", "delete"].includes(argv[1])) return run(() => guideCommand(argv[1], argv.slice(2), cwd));
  if (argv[0] === "lens" && ["import", "list", "show", "delete"].includes(argv[1])) return run(() => lensCommand(argv[1], argv.slice(2), cwd));
  if (argv[0] === "cards" && argv[1] === "import") return run(() => cardsCommand(argv.slice(2), cwd));
  if (argv[0] === "skills") return run(() => skills(argv.slice(1), cwd));
  if (argv[0] === "status") return run(() => status(cwd));
  return undefined;
}

type P = { id: string; name: string; root: string };
type Call = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;

/**
 * The API of the cognitune running on `port`. A connection that fails at once is tried again for a few seconds: on
 * WSL the Windows side drops loopback connections in short bursts, and one dropped connection is not a stopped server.
 */
function connect(port: number): Call {
  return async <T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
    const until = Date.now() + 4000;
    const method = init.method ?? (init.body === undefined ? "GET" : "POST");
    for (;;) {
      let r: Response;
      try {
        r = await fetch(`http://127.0.0.1:${port}/api${path}`, {
          method, ...(init.body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(init.body) }),
        });
      } catch (e) {
        if (Date.now() + 400 < until) { await new Promise((ok) => setTimeout(ok, 400)); continue; }
        const why = (e as { cause?: { code?: string; message?: string } }).cause;
        throw new Error(`cognitune is not running on port ${port} (${why?.code ?? why?.message ?? (e as Error).message}), and no other cognitune answers. Ask the user to start it (from VS Code, or \`cognitune\` in the project folder), then run this again. Do not look for another port yourself: \`cognitune status\` lists the running ones.`);
      }
      const data = (await r.json().catch(() => ({}))) as T & { error?: string };
      if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
      return data;
    }
  };
}

/** Does a cognitune answer on this port? One quick try, no retries: for choosing among several. */
async function answers(port: number): Promise<P[] | undefined> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/projects`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? ((await r.json()) as P[]) : undefined;
  } catch {
    return undefined;
  }
}

const holds = (p: P, dir: string) => dir === p.root || dir.startsWith(p.root.endsWith(sep) ? p.root : p.root + sep);

/**
 * Which running cognitune a command talks to. `--port` decides. Otherwise the launcher's port (the server started
 * last) when it answers; when it does not, or other servers run too, the one that has this folder (or --project)
 * open, else the newest that answers. With none running, the launcher's port: its error says how to start one.
 */
async function findServer(cwd: string, port: string | undefined, pick: string | undefined): Promise<number> {
  if (port) return Number(port);
  const first = defaultPort();
  const others = liveServers(new Store().home).map((e) => e.port).filter((p) => p !== first);
  if (!others.length) return first;
  const up: { port: number; projects: P[] }[] = [];
  for (const p of [first, ...others]) {
    const projects = await answers(p);
    if (projects) up.push({ port: p, projects });
  }
  const wanted = (p: P) => (pick ? p.id === pick || p.root === resolve(cwd, pick) : holds(p, cwd));
  return (up.find((u) => u.projects.some(wanted)) ?? up[0])?.port ?? first;
}

/**
 * The project a command works in: `--project` (an id or a folder), else the one open project that holds the run
 * folder. More than one: the agent asks the user (exit 2). None: `open` opens the run folder as a project.
 */
async function pickProject(call: Call, cwd: string, pick: string | undefined, open: boolean): Promise<P | number> {
  const all = await call<P[]>("/projects");
  if (pick) return all.find((p) => p.id === pick || p.root === resolve(cwd, pick)) ?? (await call<P>("/projects", { body: { root: resolve(cwd, pick) } }));
  // A folder inside two open projects (a workspace and a repo in it) could go to either: the agent asks the user.
  const holders = all.filter((p) => holds(p, cwd));
  if (holders.length > 1) {
    console.error(`more than one open project holds this folder. Ask the user which, by the names they see in cognitune, then add --project <id>:\n${holders.map((p) => `  "${p.name}"  ${p.root}  (id ${p.id})`).join("\n")}`);
    return 2;
  }
  if (holders[0]) return holders[0];
  if (open) return call<P>("/projects", { body: { root: cwd } });
  console.error("no open cognitune project holds this folder: add --project <id or folder>");
  return 2;
}

/** What an import command works with once its project is known. */
interface Ctx {
  call: Call;
  project: P;
  port: number;
  /** The project's API base: `/projects/<id>`. */
  api: string;
  /** The id after show or delete; the file after import. */
  arg: string | undefined;
  /** import: the JSON read from the file or stdin. */
  json: Record<string, unknown>;
  update: string | undefined;
  /** A path as the agent wrote it (from the run folder) to one from the project root, and back. */
  fromHere: (f: string) => string;
  toHere: (f: string) => string;
  /** Where the agent ran, so a listed file can be said its way. */
  cwd: string;
}

/**
 * The shared part of `guide`, `lens` and `cards`: options, the id that show and delete need, the JSON that import
 * reads, the project (import opens the run folder if no project holds it), and the exit codes. Errors from the
 * server name files from the project root; they are said from the run folder, the way the agent wrote them.
 */
async function onProject(kind: string, sub: string, args: string[], cwd: string, run: (c: Ctx) => Promise<number>): Promise<number> {
  const { values: v, positionals } = parseArgs({
    args, allowPositionals: true, options: { port: { type: "string" }, project: { type: "string" }, update: { type: "string" } },
  });
  const arg = positionals[0];
  if ((sub === "show" || sub === "delete") && !arg) {
    console.error(`cognitune ${kind} ${sub} <id>: which ${kind}? \`cognitune ${kind} list\` shows the ids`);
    return 2;
  }
  const json = sub === "import" ? readJson(cwd, arg) : {};
  if (!json) return 2;
  const port = await findServer(cwd, v.port, v.project);
  const call = connect(port);
  try {
    const project = await pickProject(call, cwd, v.project, sub === "import");
    if (typeof project === "number") return project;
    const root = project.root;
    const back = relative(root, cwd);
    return await run({
      call, project, port, api: `/projects/${project.id}`, arg, json, update: v.update, cwd,
      fromHere: (f) => relative(root, resolve(cwd, f)),
      toHere: (f) => relative(cwd, resolve(root, f)),
    }).catch((e: Error) => { throw back && !back.startsWith("..") ? new Error(e.message.split(`${back}${sep}`).join("")) : e; });
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

/** Reads an import's JSON: a file, or stdin for none or "-". Undefined (and says so) when it is not a JSON object. */
function readJson(cwd: string, arg: string | undefined): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(readFileSync(!arg || arg === "-" ? 0 : resolve(cwd, arg), "utf8"));
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* below */
  }
  console.error("the input is not a JSON object");
  return undefined;
}

const saved = (c: Ctx, what: string, id: string, page: string) =>
  `${c.update ? `replaced ${what} ${c.update}, ` : ""}saved in project ${c.project.name} (${c.project.root})\nhttp://127.0.0.1:${c.port}/p/${c.project.id}/${page}/${id}`;

/** `cognitune guide import|list|show|delete`. */
const guideCommand = (sub: string, args: string[], cwd: string) => onProject("guide", sub, args, cwd, async (c) => {
  const at = `${c.api}/guides`;
  if (sub === "list") {
    const gs = await c.call<{ id: string; title: string; createdAt: string; notes: unknown[]; changed: boolean; scope: { files: string[] } }[]>(at);
    if (!gs.length) console.log(`no guides in project ${c.project.name} (${c.project.root})`);
    for (const g of gs.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      console.log(`${g.id}  ${g.title}  (${g.notes.length} notes${g.changed ? ", code changed since" : ""})  ${g.scope.files.map((f) => relative(c.cwd, f)).join(", ")}`);
    }
    return 0;
  }
  if (sub === "show") {
    const r = await c.call<{ files: string[]; notes: { file: string }[]; order: { file: string }[] }>(`${at}/${c.arg}/export`);
    console.log(JSON.stringify({ ...r, files: r.files.map(c.toHere), notes: r.notes.map((n) => ({ ...n, file: c.toHere(n.file) })), order: r.order.map((o) => ({ ...o, file: c.toHere(o.file) })) }, null, 2));
    return 0;
  }
  if (sub === "delete") {
    await c.call(`${at}/${c.arg}`, { method: "DELETE" });
    console.log(`guide ${c.arg} moved to the cognitune archive (with any lens made from it)`);
    return 0;
  }
  // import: the selection goes absolute (the server resolves against its own folder) and note and order paths
  // relative to the project root, as a model's would be.
  const reply = c.json;
  const mapFile = (x: unknown) => (x && typeof x === "object" && typeof (x as { file?: unknown }).file === "string" ? { ...x, file: c.fromHere((x as { file: string }).file) } : x);
  const notes = Array.isArray(reply.notes) ? reply.notes.map(mapFile) : [];
  const order = Array.isArray(reply.order) ? reply.order.map(mapFile) : reply.order;
  const named = Array.isArray(reply.files) ? reply.files.map((f) => (typeof f === "string" ? c.fromHere(f) : f)) : notes.map((n) => (n as { file?: unknown } | undefined)?.file);
  const files = [...new Set(named.filter((f): f is string => typeof f === "string"))].map((f) => resolve(c.project.root, f));
  // A diff is taken in a git repo: the one named (from this folder), else the one that holds this folder, so a
  // project rooted above its repos (a workspace) works too.
  const d = reply.diff && typeof reply.diff === "object" ? (reply.diff as { repo?: unknown }) : undefined;
  const diff = d && { ...d, repo: typeof d.repo === "string" && d.repo ? resolve(c.cwd, d.repo) : gitRoot(c.cwd) };
  const guide = await c.call<{ id: string }>(`${at}/import`, { body: { files, diff, update: c.update, reply: { ...reply, notes, order } } });
  console.log(saved(c, "guide", guide.id, "guide"));
  return 0;
});

/** `cognitune lens import|list|show|delete`: lenses a coding agent wrote from its own explanations. */
const lensCommand = (sub: string, args: string[], cwd: string) => onProject("lens", sub, args, cwd, async (c) => {
  const at = `${c.api}/lenses`;
  if (sub === "list") {
    const ls = await c.call<{ id: string; title: string; createdAt: string; files: string[]; by?: string }[]>(at);
    if (!ls.length) console.log(`no lenses in project ${c.project.name} (${c.project.root})`);
    for (const l of ls.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      console.log(`${l.id}  ${l.title}${l.by === "agent" ? "  (by an agent)" : ""}  ${l.files.map((f) => relative(c.cwd, f)).join(", ")}`);
    }
    return 0;
  }
  if (sub === "show") {
    console.log(JSON.stringify(mapLensPaths(await c.call<Record<string, unknown>>(`${at}/${c.arg}/source`), c.toHere), null, 2));
    return 0;
  }
  if (sub === "delete") {
    await c.call(`${at}/${c.arg}`, { method: "DELETE" });
    console.log(`lens ${c.arg} moved to the cognitune archive`);
    return 0;
  }
  const lens = await c.call<{ id: string }>(`${at}/import`, { body: { reply: mapLensPaths(c.json, c.fromHere), update: c.update } });
  console.log(saved(c, "lens", lens.id, "lens"));
  return 0;
});

/** `cognitune cards import`: review cards a coding agent wrote. */
const cardsCommand = (args: string[], cwd: string) => onProject("cards", "import", args, cwd, async (c) => {
  const r = await c.call<{ added: unknown[]; skipped: { front: string; why: string }[] }>(`${c.api}/cards/import`, { body: mapCardPaths(c.json, c.fromHere) });
  console.log(`added ${r.added.length} card${r.added.length === 1 ? "" : "s"} to review in project ${c.project.name} (${c.project.root})`);
  for (const k of r.skipped) console.log(`skipped "${k.front}": ${k.why}`);
  if (r.added.length) console.log(`http://127.0.0.1:${c.port}/p/${c.project.id}/review`);
  return 0;
});

/** `cognitune status`: the running servers, their ports and open projects, and which one this folder would use. */
async function status(cwd: string): Promise<number> {
  const first = defaultPort();
  const ports = [...new Set([first, ...liveServers(new Store().home).map((e) => e.port)])];
  const found: string[] = [];
  for (const p of ports) {
    const projects = await answers(p);
    if (!projects) continue;
    const here = projects.filter((x) => holds(x, cwd));
    found.push(`port ${p}${p === first ? " (the launcher's)" : ""}: ${projects.length} open project${projects.length === 1 ? "" : "s"}${here.length ? `, this folder in ${here.map((x) => `"${x.name}"`).join(", ")}` : ""}`);
    for (const x of projects) found.push(`  "${x.name}"  ${x.root}  (id ${x.id})`);
  }
  if (!found.length) {
    console.log(`no cognitune is running (tried port ${ports.join(", ")}). Start it from VS Code, or run \`cognitune\` in the project folder.`);
    return 1;
  }
  console.log(found.join("\n"));
  console.log(`\nThe commands here use port ${await findServer(cwd, undefined, undefined)}; add --port <n> for another.`);
  return 0;
}

/** The top folder of the git repo that holds `dir`, or undefined outside one (the server then says so). */
function gitRoot(dir: string): string | undefined {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    // git answers with the real path (/private/var for a macOS temp folder opened as /var): say it the way `dir` does.
    return top ? resolve(dir, relative(realpathSync(dir), top)) : undefined;
  } catch {
    return undefined;
  }
}

function skills(args: string[], cwd: string): number {
  const { values: v, positionals } = parseArgs({ args, allowPositionals: true, options: { project: { type: "boolean" }, skill: { type: "string" } } });
  const action = positionals[0] ?? "status";
  const scope = v.project ? "project" : "user";
  const root = scope === "project" ? cwd : undefined;
  // --skill guide | lens | cards (or the full name); none means every skill.
  let wanted = SKILLS;
  try {
    if (v.skill) wanted = [skillDef(v.skill)];
  } catch (e) {
    console.error((e as Error).message);
    return 2;
  }
  const show = (s: SkillStatus) => console.log(`${s.name} (${s.scope}): ${!s.installed ? "not installed" : s.current ? `installed (${s.version})` : `out of date (${s.version ?? "?"}, now ${VERSION})`}  ${s.paths.join("  ")}`);
  if (!["status", "install", "remove"].includes(action)) {
    console.error(`unknown skills action: ${action} (status, install or remove)`);
    return 2;
  }
  const home = new Store().home;
  // Normally each server start writes the launcher; before the first start, this cli and the default port.
  if (action === "install" && !existsSync(launcherPath(home))) writeLauncher(home, defaultPort());
  if (action === "install") {
    const p = addToPath(home);
    if (p.supported) console.log(p.inPath ? `cognitune is on your PATH (${p.bin})` : `added ${p.bin} to your PATH in ${p.files.map((f) => f.file).join(", ")}: open a new terminal, then \`command -v cognitune\` finds it`);
  }
  for (const d of wanted) {
    if (action === "status") show(skillStatus(d.name, scope, VERSION, root));
    else if (action === "install") show(installSkill(d.name, scope, { version: VERSION, command: launcherPath(home), root }));
    else show(removeSkill(d.name, scope, { version: VERSION, archiveDir: skillArchive(home), root }));
  }
  return 0;
}
