import { readFileSync, statSync } from "node:fs";
import { dirname, extname } from "node:path";
import { UserError } from "./errors.js";
import type { NameUse } from "./types.js";
import type { Workspace } from "./workspace.js";

/** Files a text search reads: code and config. Docs and lock files would crowd out the real uses. */
const EXT = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".py", ".pyi", ".go", ".rs", ".java", ".kt", ".rb", ".php", ".cs", ".c",
  ".h", ".cc", ".cpp", ".hpp", ".swift", ".scala", ".sh", ".sql", ".vue", ".svelte", ".tf", ".lua", ".dart", ".ex", ".exs", ".yaml", ".yml", ".toml",
]);
const MAX_FILES = 6000;
const MAX_BYTES = 400_000;
export const MAX_USES = 300;
/** A line longer than this is generated or minified: show its start only. */
const MAX_LINE = 240;

const clip = (line: string) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line);

function readText(abs: string): string | null {
  try {
    const st = statSync(abs);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    const text = readFileSync(abs, "utf8");
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/**
 * Where a name is written in the project, as a whole word: the answer when no language server can say
 * which uses are the same variable. The file `from` comes first, then its folder, then the rest.
 */
export function textUses(ws: Workspace, name: string, from?: string): { uses: NameUse[]; more: boolean } {
  if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name)) throw new UserError("not a name");
  const ext = from ? extname(from).toLowerCase() : "";
  const near = (f: string) => (f === from ? 0 : from && dirname(f) === dirname(from) ? 1 : 2);
  const files = ws.files()
    .filter((f) => f === from || EXT.has(extname(f).toLowerCase()) || (ext && extname(f).toLowerCase() === ext))
    .map((f) => ({ f, near: near(f) })).sort((a, b) => a.near - b.near).slice(0, MAX_FILES);
  const word = new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/\$/g, "\\$")}(?![\\p{L}\\p{N}_$])`, "gu");
  const uses: NameUse[] = [];
  for (const { f } of files) {
    const text = readText(f);
    if (!text?.includes(name)) continue;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const m of lines[i].matchAll(word)) {
        if (uses.length >= MAX_USES) return { uses, more: true };
        uses.push({ path: f, line: i + 1, col: m.index, text: clip(lines[i]) });
      }
    }
  }
  return { uses, more: false };
}

/** The text of given lines (a language server names places, not text). Places outside the project are left out. */
export function withText(ws: Workspace, at: { path: string; line: number; col: number }[]): { uses: NameUse[]; more: boolean } {
  const files = new Map<string, string[] | null>();
  const uses: NameUse[] = [];
  for (const a of at) {
    if (uses.length >= MAX_USES) return { uses, more: true };
    let abs: string;
    try {
      abs = ws.guard(a.path);
    } catch {
      continue;
    }
    if (!files.has(abs)) files.set(abs, readText(abs)?.split(/\r?\n/) ?? null);
    const line = files.get(abs)?.[a.line - 1];
    if (line !== undefined) uses.push({ path: abs, line: a.line, col: a.col, text: clip(line) });
  }
  return { uses, more: false };
}
