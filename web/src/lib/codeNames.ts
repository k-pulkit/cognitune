/**
 * Names in the code a page shows: which one is under the pointer or selected, and every place it is
 * written. Works on what is drawn (a CodeView or a diff), so it needs no language server and fits any
 * language. A match is the whole word: two different variables with one name both match.
 */

/** A name in the code. `line` is a file line on `side`; `col` is its UTF-16 offset in that line (as LSP counts). */
export interface CodeName {
  name: string;
  side: "old" | "new";
  line: number;
  col: number;
  /** The whole line, to check it against the file on disk. */
  text: string;
}

const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/gu;

/** Words a click should not light up: they are the language's, not the code's. A selection still does. */
const KEYWORDS = new Set((
  "abstract and as assert async await break case catch class const continue def default defer del do elif else enum except export extends false False " +
  "finally fn for from func function global go if impl implements import in interface is lambda let match mod mut new nil None nonlocal not null of or package pass private " +
  "protected pub public raise readonly return select self static struct super switch this throw throws trait true True try type typeof undefined use var void when where while with yield"
).split(" "));
export const isKeyword = (w: string) => KEYWORDS.has(w);

/** Whether the text is exactly one name. */
export const isName = (s: string) => s.replace(WORD, "") === "" && s.match(WORD)?.length === 1;

/** The name around offset `at` of a line (the end of a name counts as on it). */
export function wordAt(text: string, at: number): { name: string; col: number } | null {
  for (const m of text.matchAll(WORD)) {
    if (m.index > at) return null;
    if (at <= m.index + m[0].length) return { name: m[0], col: m.index };
  }
  return null;
}

/** Offsets where `name` stands as a whole word. */
export function wordsIn(text: string, name: string): number[] {
  if (!text.includes(name)) return [];
  return [...text.matchAll(WORD)].filter((m) => m[0] === name).map((m) => m.index);
}

const ROWS = "[data-line], [data-old], [data-new]";

/** The old and new line numbers of a code line element (a CodeView line, or a diff row or cell). */
export function numbersOf(el: HTMLElement): { old?: number; new?: number } {
  if (el.dataset.line !== undefined) {
    const view = el.closest<HTMLElement>("[data-first-line]");
    return { new: Number(el.dataset.line) + Number(view?.dataset.firstLine ?? 1) - 1 };
  }
  const num = (v?: string) => (v ? Number(v) : undefined);
  return { old: num(el.dataset.old), new: num(el.dataset.new) };
}

/** A line's code text (no line numbers or +/- signs), with where each text node starts in it. */
export function codeOf(row: HTMLElement): { text: string; nodes: { node: Text; start: number }[] } {
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    if (t.parentElement?.closest(".select-none")) continue;
    nodes.push({ node: t, start: text.length });
    text += t.data;
  }
  return { text, nodes };
}

export function rangeOf(nodes: { node: Text; start: number }[], from: number, to: number): Range | null {
  const at = (n: number, end: boolean) => nodes.find(({ node, start }) => (end ? n > start : n >= start) && (end ? n <= start + node.data.length : n < start + node.data.length));
  const a = at(from, false), b = at(to, true);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, from - a.start);
  r.setEnd(b.node, to - b.start);
  return r;
}

function nameIn(row: HTMLElement, node: Node, offset: number): { found: CodeName; range: Range } | null {
  const { text, nodes } = codeOf(row);
  const n = nodes.find((x) => x.node === node);
  const w = n && wordAt(text, n.start + offset);
  const range = w && rangeOf(nodes, w.col, w.col + w.name.length);
  if (!w || !range) return null;
  const num = numbersOf(row);
  const side = num.new !== undefined ? "new" : "old";
  const line = num[side];
  return line === undefined ? null : { found: { ...w, side, line, text }, range };
}

/** The code line element holding `node`, when it is code of `root` and not a note between the lines. */
function rowOf(root: HTMLElement, node: Node | null): HTMLElement | null {
  const el = node instanceof Element ? node : node?.parentElement;
  if (!el || el.closest(".guide-note, button, textarea, input, .select-none")) return null;
  const row = el.closest<HTMLElement>(ROWS);
  return row && root.contains(row) ? row : null;
}

/** The name drawn at a point of the window, with its range. Blank space beside a name is not on it. */
export function nameAtPoint(root: HTMLElement, x: number, y: number): { found: CodeName; range: Range } | null {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const pos = doc.caretPositionFromPoint?.(x, y);
  const r = pos ? null : document.caretRangeFromPoint?.(x, y);
  const node = pos?.offsetNode ?? r?.startContainer ?? null;
  const row = rowOf(root, node);
  const hit = row && node ? nameIn(row, node, pos?.offset ?? r?.startOffset ?? 0) : null;
  const on = hit && [...hit.range.getClientRects()].some((b) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 2 && y <= b.bottom + 2);
  return on ? hit : null;
}

/** The name a selection covers exactly, or null. */
export function nameSelected(root: HTMLElement, sel: Selection | null): CodeName | null {
  const text = sel?.toString().trim();
  if (!sel?.rangeCount || !text || !isName(text)) return null;
  const r = sel.getRangeAt(0);
  const row = rowOf(root, r.startContainer) ?? rowOf(root, r.endContainer);
  if (!row) return null;
  // A double click can start the range at the end of the text node before the name: look from its end.
  const got = r.endContainer instanceof Text ? nameIn(row, r.endContainer, r.endOffset) : r.startContainer instanceof Text ? nameIn(row, r.startContainer, r.startOffset) : null;
  return got?.found.name === text ? got.found : null;
}

/** One place a name is written. A context line of a split diff is drawn twice: one use, two ranges. */
export interface Use {
  key: string;
  ranges: Range[];
}

/** Every place `name` is written in the code `root` shows, in reading order. */
export function usesIn(root: HTMLElement, name: string): Use[] {
  const byKey = new Map<string, Use>();
  for (const row of root.querySelectorAll<HTMLElement>(ROWS)) {
    if (!row.textContent?.includes(name) || row.closest(".guide-note")) continue;
    const { text, nodes } = codeOf(row);
    const num = numbersOf(row);
    for (const col of wordsIn(text, name)) {
      const range = rangeOf(nodes, col, col + name.length);
      if (!range) continue;
      const key = `${num.new !== undefined ? `new:${num.new}` : `old:${num.old}`}:${col}`;
      const u = byKey.get(key);
      if (u) u.ranges.push(range);
      else byKey.set(key, { key, ranges: [range] });
    }
  }
  return [...byKey.values()];
}

export const keyOf = (n: CodeName) => `${n.side}:${n.line}:${n.col}`;

/** Paint the uses with the CSS Custom Highlight API: nothing in the page's DOM changes. */
export function paint(uses: Use[], current?: string): void {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  CSS.highlights.delete("name-use");
  CSS.highlights.delete("name-now");
  if (!uses.length) return;
  CSS.highlights.set("name-use", new Highlight(...uses.filter((u) => u.key !== current).flatMap((u) => u.ranges)));
  const now = new Highlight(...uses.filter((u) => u.key === current).flatMap((u) => u.ranges));
  now.priority = 1;
  CSS.highlights.set("name-now", now);
}
