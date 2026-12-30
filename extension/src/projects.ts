import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";

/** Which project a file belongs to, for a window with no folder open (VS Code's Agents window, a single file). */

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
const within = (path: string, root: string) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

/** The innermost of `roots` that holds `path`, also when one of the two is spelled through a symlink. */
export function holding(path: string, roots: string[]): string | undefined {
  const at = real(path);
  return roots.filter((r) => within(path, r) || within(at, real(r))).sort((a, b) => b.length - a.length)[0];
}

/** The repository `path` is in (a linked worktree counts as one), else its own folder. */
export function ownFolder(path: string): string {
  const start = existsSync(path) && statSync(path).isDirectory() ? path : dirname(path);
  for (let d = start; ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return d;
    if (dirname(d) === d) return start;
  }
}

export interface Known { name: string; root: string }
export interface Choice { label: string; description?: string; root?: string }

/** The list to pick from: the file's own folder first, then the known projects, then any other folder. */
export function choices(known: Known[], path?: string, mustHold = false): Choice[] {
  const own = path ? ownFolder(path) : undefined;
  return [
    ...(own ? [{ label: basename(own) || own, description: `this file's folder · ${own}`, root: own }] : []),
    ...(mustHold ? [] : known.filter((p) => p.root !== own && existsSync(p.root)).map((p) => ({ label: p.name, description: p.root, root: p.root }))),
    { label: "Open another folder…" },
  ];
}
