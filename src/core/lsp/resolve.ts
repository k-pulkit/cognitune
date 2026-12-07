import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import type { ServerSpec } from "./specs.js";

/**
 * Where a language server's binary is, and installing it into cognitune's own folder.
 * Order: a command from Settings, then the binary on PATH, then the managed install.
 */

/** How to start a server: a command, or a JS file run with the Node that runs cognitune. */
export interface Launch {
  command: string;
  args: string[];
  /** Shown in the status: "pyright-langserver (PATH)". */
  label: string;
}

const run = promisify(execFile);

export function managedDir(home: string, spec: ServerSpec): string {
  return join(home, "lsp", spec.lang);
}

function onPath(bin: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, process.platform === "win32" ? `${bin}.cmd` : bin);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

/** The package's own JS entry for `bin`, so it runs without a `node` on PATH (the VS Code extension). */
function managedEntry(home: string, spec: ServerSpec): string | null {
  const pkgDir = join(managedDir(home, spec), "node_modules", spec.packages[0].name);
  try {
    const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as { bin?: string | Record<string, string> };
    const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[spec.bin];
    return rel && existsSync(join(pkgDir, rel)) ? join(pkgDir, rel) : null;
  } catch {
    return null;
  }
}

export function resolveLaunch(home: string, spec: ServerSpec, command = ""): Launch | null {
  if (command.trim()) {
    const [cmd, ...extra] = command.trim().split(/\s+/);
    return { command: cmd, args: [...extra, ...spec.args], label: `${cmd} (Settings)` };
  }
  const path = onPath(spec.bin);
  if (path) return { command: path, args: spec.args, label: `${spec.bin} (PATH)` };
  const entry = managedEntry(home, spec);
  if (entry) return { command: process.execPath, args: [entry, ...spec.args], label: `${spec.bin} (installed by cognitune)` };
  return null;
}

export function npmAvailable(): boolean {
  try {
    execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["--version"], { stdio: "ignore", timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

/** Install the spec's pinned packages into the managed folder. */
export async function install(home: string, spec: ServerSpec): Promise<void> {
  const dir = managedDir(home, spec);
  mkdirSync(dir, { recursive: true });
  const pkgs = spec.packages.map((p) => `${p.name}@${p.version}`);
  await run(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--prefix", dir, "--no-audit", "--no-fund", "--save-exact", ...pkgs], {
    timeout: 10 * 60_000,
  });
  if (!managedEntry(home, spec)) throw new Error(`installed ${pkgs.join(" ")} but ${spec.bin} was not found`);
}
