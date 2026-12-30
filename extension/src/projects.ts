import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, sep } from "node:path";

/** Which project a file belongs to: its git repository, whatever folder the window has open, or else one the user picks. */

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

const folderOf = (path: string) => (existsSync(path) && statSync(path).isDirectory() ? path : dirname(path));

/**
 * The innermost git repository `path` is in; a linked worktree counts as one. A repository of the whole home folder
 * (someone's dotfiles) does not: it is no project.
 */
export function repoOf(path: string, home = homedir()): string | undefined {
  for (let d = folderOf(path); ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) return real(d) === real(home) ? undefined : d;
    if (dirname(d) === d) return undefined;
  }
}

/**
 * The folder an agent works in to explain `path`: its repository, or a folder of several repositories that holds it,
 * open in the window or used as a project before, so that an answer can lead into the repository next to it.
 * Undefined for a file in no repository.
 */
export function rootFor(path: string, open: string[], known: string[], home = homedir()): string | undefined {
  const repo = repoOf(path, home);
  return repo && (holding(repo, open) ?? holding(repo, known) ?? repo);
}

/** The repository `path` is in, else its own folder. */
export const ownFolder = (path: string): string => repoOf(path) ?? folderOf(path);

export interface Known { name: string; root: string }
export interface Choice { label: string; description?: string; root?: string }

/** The list to pick from: the folders open in this window, or else the file's own folder, first, then the known projects, then any other folder. */
export function choices(known: Known[], path?: string, mustHold = false, here: Known[] = []): Choice[] {
  const own = path ? ownFolder(path) : undefined;
  return [
    ...(own ? [{ label: basename(own) || own, description: `this file's folder · ${own}`, root: own }] : []),
    ...here.map((p) => ({ label: p.name, description: `open in this window · ${p.root}`, root: p.root })),
    ...(mustHold ? [] : known.filter((p) => p.root !== own && !here.some((h) => h.root === p.root) && existsSync(p.root)).map((p) => ({ label: p.name, description: p.root, root: p.root }))),
    { label: "Open another folder…" },
  ];
}
