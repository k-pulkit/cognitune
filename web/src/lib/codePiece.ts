import { useSyncExternalStore } from "react";
import { rowsOf } from "@/components/AskOnSelect";
import { codeOf, numbersOf, rangeOf } from "./codeNames";

/** A piece of code the reader selected, to ask the reading helper about. */
export interface CodePiece {
  file: string;
  side: "old" | "new";
  from: number;
  to: number;
  /** Where it starts in its first line, and ends in its last. */
  start: number;
  end: number;
  text: string;
}

/** "line 5", "lines 5-9", and "(before)" for removed code. */
export const pieceLabel = (p: Pick<CodePiece, "side" | "from" | "to">) => `${p.from === p.to ? `line ${p.from}` : `lines ${p.from}-${p.to}`}${p.side === "old" ? " (before)" : ""}`;

/**
 * The code a selection covers in `root`, or null. In a diff it is one side: the current one when the
 * selection has any of it, so a drag over removed and added lines means the added ones.
 */
export function pieceOf(sel: Selection | null, root: HTMLElement, file: string): CodePiece | null {
  const rows = sel && rowsOf(sel, root);
  if (!rows) return null;
  const nums = rows.map(numbersOf);
  // A drag down one side of a split diff takes in the other side's cells between: its ends tell which one.
  const ends = [nums[0], nums[nums.length - 1]];
  const both = (s: "old" | "new") => ends.every((n) => n[s] !== undefined);
  const side = both("new") || (!both("old") && nums.some((n) => n.new !== undefined)) ? "new" : "old";
  const r = sel.getRangeAt(0);
  const lines = new Map<number, { lo: number; hi: number; text: string }>();
  rows.forEach((row, i) => {
    const line = nums[i][side];
    if (line === undefined) return;
    const { text, nodes } = codeOf(row);
    let lo = text.length, hi = 0;
    for (const { node, start } of nodes) {
      if (!r.intersectsNode(node)) continue;
      const a = node === r.startContainer ? r.startOffset : 0, b = node === r.endContainer ? r.endOffset : node.data.length;
      if (b > a) [lo, hi] = [Math.min(lo, start + a), Math.max(hi, start + b)];
    }
    const cut = { lo: Math.min(lo, hi), hi, text: text.slice(lo, hi) };
    // An unchanged line of a split diff is there twice.
    if (cut.text.length >= (lines.get(line)?.text.length ?? 0)) lines.set(line, cut);
  });
  const all = [...lines].sort((a, b) => a[0] - b[0]);
  const text = all.map(([, l]) => l.text).join("\n");
  if (!text.trim()) return null;
  const first = all[0], last = all[all.length - 1];
  return { file, side, from: first[0], to: last[0], start: first[1].lo, end: last[1].hi, text };
}

/** The piece as it is drawn in `root` now, a range per line; none when its lines are not there. */
export function rangesOfPiece(root: HTMLElement, p: CodePiece): Range[] {
  const out: Range[] = [];
  for (const row of root.querySelectorAll<HTMLElement>(p.side === "new" ? "[data-line], [data-new]" : "[data-old]")) {
    const n = numbersOf(row)[p.side];
    if (n === undefined || n < p.from || n > p.to || row.closest(".guide-note")) continue;
    const { text, nodes } = codeOf(row);
    const range = rangeOf(nodes, n === p.from ? p.start : 0, n === p.to ? Math.min(p.end, text.length) : text.length);
    if (range) out.push(range);
  }
  return out;
}

// ---- what the open answers are about: it stays marked in the code until they close
type Source = "ask" | "name";
const by: Record<Source, CodePiece | null> = { ask: null, name: null };
let all: CodePiece[] = [];
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export function markPiece(source: Source, p: CodePiece | null): void {
  if (by[source] === p) return;
  by[source] = p;
  all = [by.name, by.ask].filter((x): x is CodePiece => !!x);
  listeners.forEach((f) => f());
}
export const useMarkedPieces = () => useSyncExternalStore(subscribe, () => all);

export function paintPieces(ranges: Range[]): void {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  if (ranges.length) CSS.highlights.set("asked-code", new Highlight(...ranges));
  else CSS.highlights.delete("asked-code");
}
