import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { cliCommand, installSkill, removeSkill, skillStatus, type SkillStatus } from "./core/skills.js";
import { Store } from "./core/store.js";
import { VERSION } from "./server/app.js";

/** Subcommands of the cli that talk to a running server instead of starting one. */
export const COMMANDS_HELP = `Commands:
  cognitune guide import [file|-] [--port <n>]
                   Save a guide your coding agent wrote (JSON, stdin by default) for the
                   current folder; prints its link. A running cognitune is needed.
  cognitune skills [status|install|remove] [--project]
                   The cognitune-guide skill for Claude Code, for you (~/.claude/skills) or with
                   --project for the current folder. Remove moves it to the cognitune archive.`;

/** Runs a subcommand and resolves to its exit code, or undefined when argv is not one. */
export function runCommand(argv: string[], cwd = process.cwd()): Promise<number> | undefined {
  if (argv[0] === "guide" && argv[1] === "import") return guideImport(argv.slice(2), cwd);
  if (argv[0] === "skills") return Promise.resolve(skills(argv.slice(1), cwd));
  return undefined;
}

async function guideImport(args: string[], cwd: string): Promise<number> {
  let port = Number(process.env.COGNITUNE_PORT) || 4711;
  let file = "-";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port") port = Number(args[++i]);
    else file = args[i];
  }
  let reply: { files?: unknown; diff?: unknown; notes?: unknown; order?: unknown };
  try {
    reply = JSON.parse(readFileSync(file === "-" ? 0 : resolve(cwd, file), "utf8"));
  } catch {
    console.error("the input is not JSON");
    return 2;
  }
  const base = `http://127.0.0.1:${port}`;
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${base}/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await r.json().catch(() => ({}))) as { id: string; root: string; error?: string };
    if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
    return data;
  };
  try {
    // The open project that holds this folder (the agent may run in a subfolder), else this folder as a new one.
    const open = (await (await fetch(`${base}/api/projects`)).json()) as { id: string; root: string }[];
    const holder = open.filter((p) => cwd === p.root || cwd.startsWith(p.root.endsWith(sep) ? p.root : p.root + sep)).sort((a, b) => b.root.length - a.root.length)[0];
    const project = holder ?? (await post("/projects", { root: cwd }));
    // The agent's paths are from this folder: the selection goes absolute (the server resolves against its own
    // folder) and note and order paths relative to the project root, as a model's would be.
    const rel = (f: unknown) => (typeof f === "string" ? relative(project.root, resolve(cwd, f)) : f);
    const notes = Array.isArray(reply.notes) ? reply.notes.map((n) => (n && typeof n === "object" ? { ...n, file: rel(n.file) } : n)) : [];
    const order = Array.isArray(reply.order) ? reply.order.map((o) => (o && typeof o === "object" ? { ...o, file: rel(o.file) } : o)) : reply.order;
    const named = Array.isArray(reply.files) ? reply.files.map(rel) : notes.map((n) => n?.file);
    const files = [...new Set(named.filter((f): f is string => typeof f === "string"))].map((f) => resolve(project.root, f));
    const guide = await post(`/projects/${project.id}/guides/import`, { files, diff: reply.diff, reply: { ...reply, notes, order } });
    console.log(`${base}/p/${project.id}/guide/${guide.id}`);
    return 0;
  } catch (e) {
    // fetch throws a TypeError when it cannot reach the port at all; the server's own errors are plain Errors.
    console.error(e instanceof TypeError ? `cognitune is not running on port ${port}; start it with \`cognitune\` or from VS Code` : (e as Error).message);
    return 1;
  }
}

function skills(args: string[], cwd: string): number {
  const action = args.find((a) => !a.startsWith("-")) ?? "status";
  const scope = args.includes("--project") ? "project" : "user";
  const root = scope === "project" ? cwd : undefined;
  const show = (s: SkillStatus) => console.log(`${s.scope}: ${!s.installed ? "not installed" : s.current ? `installed (${s.version})` : `out of date (${s.version ?? "?"}, now ${VERSION})`}  ${s.path}`);
  if (action === "status") show(skillStatus(scope, VERSION, root));
  else if (action === "install") show(installSkill(scope, { version: VERSION, command: cliCommand(), root }));
  else if (action === "remove") show(removeSkill(scope, { version: VERSION, archiveDir: join(new Store().home, "archive", "skills"), root }));
  else {
    console.error(`unknown skills action: ${action} (status, install or remove)`);
    return 2;
  }
  return 0;
}
