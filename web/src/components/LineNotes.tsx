import { useLayoutEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Sparkles } from "lucide-react";
import { numbersOf } from "@/lib/codeNames";
import type { LineNote } from "@/lib/helpNotes";
import { screenScale } from "@/lib/zoom";

const GAP = 20;
/** A character of note text, and the icon and padding around it: enough to tell whether a note fits. */
const CHAR = 6.6, AROUND = 34;

/** `left` when the whole note fits after its line; else only `right`, for a marker at the pane's edge. */
interface Placed extends LineNote { left?: number; right: number; top: number; height: number; width: number }

/** The drawn row of a current-file line (the right half of a split diff). */
export function rowOfLine(root: HTMLElement, line: number): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>("[data-line], [data-new]")) if (numbersOf(el).new === line) return el;
  return null;
}

/** Call `f` now and whenever the code moves or is drawn again, at most once a frame. */
export function followCode(root: HTMLElement, f: () => void): () => void {
  let frame = 0;
  const soon = () => { frame ||= requestAnimationFrame(() => { frame = 0; f(); }); };
  const seen = new MutationObserver(soon);
  seen.observe(root, { childList: true, subtree: true });
  const size = new ResizeObserver(soon);
  size.observe(root);
  document.addEventListener("scroll", soon, true);
  window.addEventListener("resize", soon);
  f();
  return () => {
    cancelAnimationFrame(frame);
    seen.disconnect();
    size.disconnect();
    document.removeEventListener("scroll", soon, true);
    window.removeEventListener("resize", soon);
  };
}

/**
 * The helper's notes, after the end of their lines. They float over the code, so no line moves; where a note
 * would cover code there is a marker instead, which opens under the pointer.
 */
export function LineNotes({ root, notes }: { root: RefObject<HTMLElement>; notes: LineNote[] }) {
  const [placed, setPlaced] = useState<Placed[]>([]);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !notes.length) return setPlaced([]);
    return followCode(el, () => {
      const box = el.getBoundingClientRect();
      const right = box.left + el.clientWidth * (box.width / (el.offsetWidth || 1)) - 8;
      const scale = screenScale();
      setPlaced(notes.flatMap((n) => {
        const row = rowOfLine(el, n.line);
        if (!row) return [];
        const end = endOfText(row);
        const { top, bottom, height } = end ?? row.getBoundingClientRect();
        if (top < box.top - 1 || bottom > box.bottom + 1) return [];
        const text = end?.right ?? row.getBoundingClientRect().left;
        const fits = (right - text) / scale - GAP >= n.text.length * CHAR + AROUND;
        return [{ ...n, left: fits ? text / scale + GAP : undefined, right: (window.innerWidth - right) / scale, top: top / scale, height: height / scale, width: Math.min(420, box.width / scale - 16) }];
      }));
    });
  }, [root, notes]);
  if (!placed.length) return null;
  return createPortal(placed.map((n) => (
    <div key={n.line} data-line-note={n.line} className="app-zoom group fixed z-30 flex" style={{ ...(n.left !== undefined ? { left: n.left } : { right: n.right }), top: n.top, minHeight: n.height, maxWidth: n.width }}>
      <span className="flex min-w-0 items-center gap-1.5 rounded border border-accent/30 bg-panel px-1.5 text-[12px] leading-[1.35] text-accent shadow-soft">
        <Sparkles className="h-3 w-3 shrink-0" />
        <span className={n.left !== undefined ? "whitespace-nowrap" : "hidden group-hover:inline"}>{n.text.replace(/`/g, "")}</span>
      </span>
    </div>
  )), document.body);
}

/** Where a line's text ends: rows are often as wide as the pane. */
function endOfText(row: HTMLElement): DOMRect | null {
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    if (t.data.trim() && !t.parentElement?.closest(".select-none, .guide-note")) last = t;
  }
  if (!last) return null;
  const r = document.createRange();
  r.selectNodeContents(last);
  const all = r.getClientRects();
  return all.length ? all[all.length - 1] : null;
}
