import { existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/**
 * Facts about a project that language servers need and the browser cannot know.
 */

const VENV_DIRS = [".venv", "venv"];
const PYTHON = process.platform === "win32" ? join("Scripts", "python.exe") : join("bin", "python");

/**
 * The Python interpreter for code under `root`: the nearest `.venv` or `venv` from `start` up to the
 * root (a monorepo package can have its own), else none (the language server then uses python on PATH).
 */
export function findPython(root: string, start = root): string | null {
  let dir = start;
  for (;;) {
    for (const v of VENV_DIRS) {
      const py = join(dir, v, PYTHON);
      if (existsSync(py)) return py;
    }
    const rel = relative(root, dir);
    if (!rel || rel.startsWith("..") || rel.split(sep)[0] === "..") return null;
    dir = dirname(dir);
  }
}
