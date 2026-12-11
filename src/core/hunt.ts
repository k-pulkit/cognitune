/** Bug hunts: planting one-line bugs in a copy of the code, and matching the reader's marks to them. */
import { num, str } from "./clean.js";
import type { PlantedBug } from "./types.js";

/** Apply one-line bugs. A bug whose "original" does not match its line is looked up by text. */
export function plantBugs(original: string, raw: unknown[]): { text: string; planted: PlantedBug[] } {
  const lines = original.split("\n");
  const planted: PlantedBug[] = [];
  for (const b of raw) {
    const o = b as Record<string, unknown>;
    const want = str(o.original, 2000).trim();
    const buggy = str(o.buggy, 2000);
    if (!want || !buggy.trim() || buggy.trim() === want) continue;
    let at = (num(o.line) ?? 0) - 1;
    if (lines[at]?.trim() !== want) {
      const hits = lines.map((l, i) => (l.trim() === want ? i : -1)).filter((i) => i >= 0);
      if (hits.length !== 1) continue;
      at = hits[0];
    }
    if (planted.some((p) => p.line === at + 1)) continue;
    const indent = /^\s*/.exec(lines[at])?.[0] ?? "";
    planted.push({ line: at + 1, original: lines[at], buggy: indent + buggy.trimStart(), what: str(o.what, 800) });
    lines[at] = indent + buggy.trimStart();
  }
  return { text: lines.join("\n"), planted: planted.sort((a, b) => a.line - b.line) };
}

/** A mark finds a bug on its line or the next one over; each bug is found once. */
export function matchMarks(planted: PlantedBug[], marks: { line: number; why: string }[]) {
  const left = [...planted];
  const found: { bug: PlantedBug; mark: { line: number; why: string } }[] = [];
  const falseAlarms: { line: number; why: string }[] = [];
  for (const m of [...marks].sort((a, b) => a.line - b.line)) {
    const i = left.map((b) => Math.abs(b.line - m.line)).reduce((best, d, j, all) => (d <= 1 && (best < 0 || d < all[best]) ? j : best), -1);
    if (i >= 0) found.push({ bug: left.splice(i, 1)[0], mark: m });
    else falseAlarms.push(m);
  }
  return { found, falseAlarms, missed: left };
}
