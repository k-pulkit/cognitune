/** Practice: picking the holes in the code and writing the code with the holes cut out. */
import { arr, num, str } from "./clean.js";
import type { Hole, Practice } from "./types.js";

/** Old practices hold one file in top-level fields; give them the files list and a file on each hole. */
export function normalizePractice(p: Practice): Practice {
  if (p.files?.length) return p;
  return {
    ...p,
    files: [{ path: p.file, original: p.original, holed: p.holed, attempt: p.attempt }],
    holes: p.holes.map((h) => ({ ...h, file: h.file ?? p.file })),
  };
}

/** A line that carries no logic: blank, a comment, a bracket, an import or a decorator. */
const TRIVIAL = /^\s*(?:$|\/\/|#|\*|\/\*|\*\/|[{}()\[\];,]+\s*$|import\b|from\s+\S+\s+import\b|export\s*\{|@\w+|"""|'\'\'\')/;

/** Keep holes that are inside the file and do not overlap; number them in file order. */
export function cleanHoles(raw: unknown[], lineCount: number, lines?: string[]): Hole[] {
  const holes = raw
    .map((h) => h as Record<string, unknown>)
    .map((o) => ({
      startLine: num(o.startLine) ?? 0,
      endLine: num(o.endLine) ?? num(o.startLine) ?? 0,
      intent: str(o.intent, 500),
      hints: arr(o.hints).map((x) => str(x, 500)).filter(Boolean).slice(0, 3),
    }))
    .filter((h) => h.startLine >= 1 && h.endLine >= h.startLine && h.endLine <= lineCount)
    // A hole must hold at least two lines of real logic; a cut of braces and comments teaches nothing.
    .filter((h) => !lines || lines.slice(h.startLine - 1, h.endLine).filter((l) => !TRIVIAL.test(l)).length >= Math.min(2, h.endLine - h.startLine + 1))
    .sort((a, b) => a.startLine - b.startLine);
  const out: Hole[] = [];
  for (const h of holes) {
    const prev = out[out.length - 1];
    if (prev && h.startLine <= prev.endLine) continue;
    out.push({ id: out.length + 1, ...h });
  }
  return out;
}

const COMMENT: Record<string, string> = {
  python: "#", bash: "#", yaml: "#", toml: "#", ruby: "#", r: "#", elixir: "#", make: "#", docker: "#", hcl: "#", ini: ";",
  sql: "--", lua: "--", html: "<!--", xml: "<!--", markdown: "<!--", css: "/*", scss: "//", jinja: "{#",
};
const CLOSE: Record<string, string> = { "<!--": " -->", "/*": " */", "{#": " #}" };

/** Replace each hole's lines with one marker line, kept at the hole's indent. */
export function applyHoles(original: string, holes: Hole[], lang: string): string {
  const lines = original.split("\n");
  const open = COMMENT[lang] ?? "//";
  const close = CLOSE[open] ?? "";
  for (const h of [...holes].sort((a, b) => b.startLine - a.startLine)) {
    const first = lines[h.startLine - 1] ?? "";
    const indent = /^\s*/.exec(first)?.[0] ?? "";
    // A comment alone is valid almost everywhere. Python is the exception: a block whose whole body was cut
    // ("def f():" then the hole) is a syntax error, so it gets "pass" in front of the marker.
    const prev = lines.slice(0, h.startLine - 1).reverse().find((l) => l.trim());
    const next = lines.slice(h.endLine).find((l) => l.trim());
    const nextIndent = next === undefined ? -1 : (/^\s*/.exec(next)?.[0].length ?? 0);
    const emptyBlock = lang === "python" && !!prev && /:\s*(#.*)?$/.test(prev) && nextIndent < indent.length;
    lines.splice(h.startLine - 1, h.endLine - h.startLine + 1, `${indent}${emptyBlock ? "pass  " : ""}${open} HOLE ${h.id}: ${h.intent}${close}`);
  }
  return lines.join("\n");
}
