import { numbersOf } from "./codeNames";

/** Lines of one file on one side of a diff (plain files are always "new"). */
export interface LineRange {
  side: "old" | "new";
  from: number;
  to: number;
}

/** The drawn row of a current-file line (the right half of a split diff). */
export function rowOfLine(root: HTMLElement, line: number): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>("[data-line], [data-new]")) if (numbersOf(el).new === line) return el;
  return null;
}

/** Whether the range holds some of the element's text (not just touches its edge, as a triple click's end does). */
function holdsText(r: Range, el: HTMLElement): boolean {
  if (!r.intersectsNode(el)) return false;
  const part = document.createRange();
  part.selectNodeContents(el);
  if (r.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(r.startContainer, r.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(r.endContainer, r.endOffset);
  // Only code counts: a triple click that ends past a row's line numbers (the select-none gutter) has not
  // selected that row, though the numbers are text inside the range.
  let code = false;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    if (!t.data || t.parentElement?.closest(".select-none")) continue;
    code = true;
    if (!part.intersectsNode(t)) continue;
    const from = t === part.startContainer ? part.startOffset : 0;
    const to = t === part.endContainer ? part.endOffset : t.data.length;
    if (to > from) return true;
  }
  if (code) return false;
  // A blank line has no code text: it counts when the selection runs past the start of its code cell
  // (the last child that is not gutter), so a range ending right at that start still does not take it.
  const cell = [...el.children].filter((c) => !c.classList.contains("select-none")).pop() ?? el;
  const at = document.createRange();
  at.setStart(cell, 0);
  return r.compareBoundaryPoints(Range.START_TO_START, at) <= 0 && r.compareBoundaryPoints(Range.END_TO_END, at) > 0;
}

/** The code rows of `root` a selection holds some text of, or null when there are none. */
export function rowsOf(sel: Selection, root: HTMLElement): HTMLElement[] | null {
  if (sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) return null;
  const r = sel.getRangeAt(0);
  // One end in the code is enough: a triple click on a last row ends in the pane divider beyond it.
  if (!root.contains(r.startContainer) && !root.contains(r.endContainer)) return null;
  const box = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest("textarea, input");
  if (box(r.startContainer) || box(r.endContainer)) return null;
  const rows = [...root.querySelectorAll<HTMLElement>("[data-line], [data-old], [data-new]")]
    .filter((el) => !el.closest(".guide-note") && holdsText(r, el));
  return rows.length ? rows : null;
}

/**
 * The lines a selection covers in a code view or a diff, or null when it holds no code line of `root`
 * (only note text, a text box, outside `root`). A line counts only when some of its text is selected, so a
 * selection that ends at the start of the next line does not take that line. The first and last lines set
 * the side: new when both have a new number, else old; a selection from a deleted to an added line is refused.
 */
export function linesOf(sel: Selection, root: HTMLElement): LineRange | { error: string } | null {
  const rows = rowsOf(sel, root);
  if (!rows) return null;
  const a = numbersOf(rows[0]), b = numbersOf(rows[rows.length - 1]);
  const side = a.new !== undefined && b.new !== undefined ? "new" : a.old !== undefined && b.old !== undefined ? "old" : null;
  if (!side) return { error: "Select lines on one side of the diff" };
  const x = a[side]!, y = b[side]!;
  return { side, from: Math.min(x, y), to: Math.max(x, y) };
}

/** Call `f` now and whenever the code is drawn again (a click, a theme, a note opened), at most once a frame. */
export function onRedraw(root: HTMLElement, f: () => void): () => void {
  return watch(root, f, false);
}

/** The same, and whenever it moves in the window. */
export function followCode(root: HTMLElement, f: () => void): () => void {
  return watch(root, f, true);
}

function watch(root: HTMLElement, f: () => void, moves: boolean): () => void {
  let frame = 0;
  const soon = () => { frame ||= requestAnimationFrame(() => { frame = 0; f(); }); };
  const seen = new MutationObserver(soon);
  seen.observe(root, { childList: true, subtree: true, characterData: true });
  const size = new ResizeObserver(soon);
  if (moves) {
    size.observe(root);
    document.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
  }
  f();
  return () => {
    cancelAnimationFrame(frame);
    seen.disconnect();
    size.disconnect();
    document.removeEventListener("scroll", soon, true);
    window.removeEventListener("resize", soon);
  };
}
