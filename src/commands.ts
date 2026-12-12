import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { installSkill, launcherPath, removeSkill, skillArchive, skillStatus, writeLauncher, type SkillStatus } from "./core/skills.js";
import { Store } from "./core/store.js";
import { defaultPort, VERSION } from "./core/meta.js";

/** Subcommands of the cli that talk to a running server instead of starting one. */
export const COMMANDS_HELP = `Commands:
  cognitune guide import [file|-] [--project <id|folder>] [--port <n>]
                   Save a guide your coding agent wrote (JSON, stdin by default) into the open
                   project that holds the current folder; prints the project and the link.
                   A running cognitune is needed.
  cognitune skills [status|install|remove] [--project]
                   The cognitune-guide skill for Claude Code, for you (~/.claude/skills) or with
                   --project for the current folder. Remove moves it to the cognitune archive.`;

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
  if (argv[0] === "guide" && argv[1] === "import") return run(() => guideImport(argv.slice(2), cwd));
  if (argv[0] === "skills") return run(() => skills(argv.slice(1), cwd));
  return undefined;
}

async function guideImport(args: string[], cwd: string): Promise<number> {
  const { values: v, positionals } = parseArgs({ args, allowPositionals: true, options: { port: { type: "string" }, project: { type: "string" } } });
  const port = v.port ? Number(v.port) : defaultPort();
  const file = positionals[0] ?? "-";
  const pick = v.project;
  let reply: { files?: unknown; diff?: unknown; notes?: unknown; order?: unknown };
  try {
    reply = JSON.parse(readFileSync(file === "-" ? 0 : resolve(cwd, file), "utf8"));
  } catch {
    console.error("the input is not JSON");
    return 2;
  }
  const base = `http://127.0.0.1:${port}`;
  /**
   * One API call. A connection that fails at once is tried again for a few seconds: on WSL the Windows side drops
   * loopback connections in short bursts, and one dropped connection is not a stopped server.
   */
  const call = async <T>(path: string, body?: unknown): Promise<T> => {
    const until = Date.now() + 4000;
    for (;;) {
      let r: Response;
      try {
        r = await fetch(`${base}/api${path}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      } catch (e) {
        if (Date.now() + 400 < until) { await new Promise((ok) => setTimeout(ok, 400)); continue; }
        const why = (e as { cause?: { code?: string; message?: string } }).cause;
        throw new Error(`cognitune is not running on port ${port} (${why?.code ?? why?.message ?? (e as Error).message}); start it with \`cognitune\` or from VS Code, then run this again`);
      }
      const data = (await r.json().catch(() => ({}))) as T & { error?: string };
      if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
      return data;
    }
  };
  try {
    type P = { id: string; name: string; root: string };
    const open = await call<P[]>("/projects");
    const holds = (p: P) => cwd === p.root || cwd.startsWith(p.root.endsWith(sep) ? p.root : p.root + sep);
    let project: P | undefined;
    if (pick) {
      project = open.find((p) => p.id === pick || p.root === resolve(cwd, pick!)) ?? (await call<P>("/projects", { root: resolve(cwd, pick) }));
    } else {
      // A folder inside two open projects (a workspace and a repo in it) could go to either: the agent asks the user.
      const holders = open.filter(holds);
      if (holders.length > 1) {
        console.error(`more than one open project holds this folder. Ask the user which, by the names they see in cognitune, then add --project <id>:\n${holders.map((p) => `  "${p.name}"  ${p.root}  (id ${p.id})`).join("\n")}`);
        return 2;
      }
      project = holders[0] ?? (await call<P>("/projects", { root: cwd }));
    }
    // The agent's paths are from this folder: the selection goes absolute (the server resolves against its own
    // folder) and note and order paths relative to the project root, as a model's would be.
    const root = project.root;
    const rel = (f: unknown) => (typeof f === "string" ? relative(root, resolve(cwd, f)) : f);
    const notes = Array.isArray(reply.notes) ? reply.notes.map((n) => (n && typeof n === "object" ? { ...n, file: rel(n.file) } : n)) : [];
    const order = Array.isArray(reply.order) ? reply.order.map((o) => (o && typeof o === "object" ? { ...o, file: rel(o.file) } : o)) : reply.order;
    const named = Array.isArray(reply.files) ? reply.files.map(rel) : notes.map((n) => n?.file);
    const files = [...new Set(named.filter((f): f is string => typeof f === "string"))].map((f) => resolve(root, f));
    // A diff is taken in a git repo: the one named (from this folder), else the one that holds this folder, so a
    // project rooted above its repos (a workspace) works too.
    const d = reply.diff && typeof reply.diff === "object" ? (reply.diff as { repo?: unknown }) : undefined;
    const diff = d && { ...d, repo: typeof d.repo === "string" && d.repo ? resolve(cwd, d.repo) : gitRoot(cwd) };
    // The server names files from the project root; the agent wrote them from this folder, so say them that way.
    const back = relative(root, cwd);
    const guide = await call<{ id: string }>(`/projects/${project.id}/guides/import`, { files, diff, reply: { ...reply, notes, order } })
      .catch((e: Error) => { throw back && !back.startsWith("..") ? new Error(e.message.split(`${back}${sep}`).join("")) : e; });
    console.log(`saved in project ${project.name} (${root})\n${base}/p/${project.id}/guide/${guide.id}`);
    return 0;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

/** The top folder of the git repo that holds `dir`, or undefined outside one (the server then says so). */
function gitRoot(dir: string): string | undefined {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function skills(args: string[], cwd: string): number {
  const { values: v, positionals } = parseArgs({ args, allowPositionals: true, options: { project: { type: "boolean" } } });
  const action = positionals[0] ?? "status";
  const scope = v.project ? "project" : "user";
  const root = scope === "project" ? cwd : undefined;
  const show = (s: SkillStatus) => console.log(`${s.scope}: ${!s.installed ? "not installed" : s.current ? `installed (${s.version})` : `out of date (${s.version ?? "?"}, now ${VERSION})`}  ${s.path}`);
  if (action === "status") show(skillStatus(scope, VERSION, root));
  else if (action === "install") {
    // Normally each server start writes the launcher; before the first start, this cli and the default port.
    const home = new Store().home;
    if (!existsSync(launcherPath(home))) writeLauncher(home, defaultPort());
    show(installSkill(scope, { version: VERSION, command: launcherPath(home), root }));
  }
  else if (action === "remove") show(removeSkill(scope, { version: VERSION, archiveDir: skillArchive(new Store().home), root }));
  else {
    console.error(`unknown skills action: ${action} (status, install or remove)`);
    return 2;
  }
  return 0;
}
