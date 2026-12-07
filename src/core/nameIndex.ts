import { readFileSync, statSync } from "node:fs";
import { extname } from "node:path";
import { addCounts, cloneCounts, countNames, emptyCounts, subCounts, toNames, type NameCounts, type Names } from "./names.js";
import type { Workspace } from "./workspace.js";

/**
 * The names in a project's code, for completions. Each file is counted once and counted again only
 * when it changes (size or mtime); the project total is rebuilt at most once a minute.
 */

/** Code only: names from JSON, docs or lock files would crowd out the real ones. */
const CODE = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".kt", ".rb", ".php", ".cs", ".c",
  ".h", ".cpp", ".hpp", ".swift", ".scala", ".sh", ".sql", ".vue", ".svelte", ".tf", ".lua", ".dart", ".ex", ".exs",
]);
const MAX_FILES = 4000;
const MAX_BYTES = 300_000;
/** Rebuilding stats every code file and blocks the server, so do it at most once a minute. */
const FRESH_MS = 60_000;

const perFile = new Map<string, { mtimeMs: number; size: number; counts: NameCounts }>();
const perProject = new Map<string, { at: number; counts: NameCounts }>();

function fileCounts(abs: string): NameCounts | null {
  let st;
  try {
    st = statSync(abs);
  } catch {
    return null;
  }
  if (!st.isFile() || st.size > MAX_BYTES) return null;
  const hit = perFile.get(abs);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.counts;
  let text: string;
  try {
    text = readFileSync(abs, "utf8");
  } catch {
    return null;
  }
  const counts = countNames(text);
  perFile.set(abs, { mtimeMs: st.mtimeMs, size: st.size, counts });
  return counts;
}

function projectCounts(ws: Workspace): NameCounts {
  const key = ws.project.root;
  const hit = perProject.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.counts;
  const total = emptyCounts();
  for (const f of ws.files().filter((f) => CODE.has(extname(f).toLowerCase())).slice(0, MAX_FILES)) {
    const c = fileCounts(f);
    if (c) addCounts(total, c);
  }
  perProject.set(key, { at: Date.now(), counts: total });
  return total;
}

/**
 * Names in the project's code. `exclude` leaves files out: a practice leaves out the files you are
 * practising, so a name used only inside a hole is not offered from the original on disk.
 */
export function projectNames(ws: Workspace, exclude: string[] = []): Names {
  const total = projectCounts(ws);
  if (!exclude.length) return toNames(total);
  const out = cloneCounts(total);
  for (const f of exclude) {
    const c = perFile.get(f)?.counts;
    if (c) subCounts(out, c);
  }
  return toNames(out);
}
