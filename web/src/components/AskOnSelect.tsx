import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MessageCircleQuestion, X } from "lucide-react";
import { Button } from "@/components/ui";
import { ReviseToast } from "@/components/Revise";
import type { GuideView } from "@/lib/guide";

/** Lines of one file on one side of a diff (plain files are always "new"). */
export interface LineRange {
  side: "old" | "new";
  from: number;
  to: number;
}

/** At most this many lines in one question (the server refuses more). */
export const ASK_MAX_LINES = 80;

/** The old and new line numbers of a code line element (a CodeView line, or a diff row or cell). */
function numbersOf(el: HTMLElement): { old?: number; new?: number } {
  if (el.dataset.line !== undefined) {
    const view = el.closest<HTMLElement>("[data-first-line]");
    return { new: Number(el.dataset.line) + Number(view?.dataset.firstLine ?? 1) - 1 };
  }
  const num = (v?: string) => (v ? Number(v) : undefined);
  return { old: num(el.dataset.old), new: num(el.dataset.new) };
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

/**
 * The lines a selection covers in a code view or a diff, or null when it holds no code line of `root`
 * (only note text, a text box, outside `root`). A line counts only when some of its text is selected, so a
 * selection that ends at the start of the next line does not take that line. The first and last lines set
 * the side: new when both have a new number, else old; a selection from a deleted to an added line is refused.
 */
export function linesOf(sel: Selection, root: HTMLElement): LineRange | { error: string } | null {
  if (sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) return null;
  const r = sel.getRangeAt(0);
  // One end in the code is enough: a triple click on a last row ends in the pane divider beyond it.
  if (!root.contains(r.startContainer) && !root.contains(r.endContainer)) return null;
  const box = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest("textarea, input");
  if (box(r.startContainer) || box(r.endContainer)) return null;
  const rows = [...root.querySelectorAll<HTMLElement>("[data-line], [data-old], [data-new]")]
    .filter((el) => !el.closest(".guide-note") && holdsText(r, el));
  if (!rows.length) return null;
  const a = numbersOf(rows[0]), b = numbersOf(rows[rows.length - 1]);
  const side = a.new !== undefined && b.new !== undefined ? "new" : a.old !== undefined && b.old !== undefined ? "old" : null;
  if (!side) return { error: "Select lines on one side of the diff" };
  const x = a[side]!, y = b[side]!;
  return { side, from: Math.min(x, y), to: Math.max(x, y) };
}

/**
 * Select lines of code inside `root` and an "Ask about these lines" button appears under them; it opens a
 * box for the question. The same pattern as the lens's Revise button (see Revise.tsx).
 */
export function AskOnSelect({ root, enabled, busy, onAsk }: {
  root: RefObject<HTMLElement>;
  /** False when there is no guide for this code (or it was made for older code): no button. */
  enabled: boolean;
  busy: boolean;
  onAsk: (lines: LineRange, question: string) => void;
}) {
  const [picked, setPicked] = useState<{ lines: LineRange | { error: string }; text: string; x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || !enabled) return setPicked(null);
    const read = () => {
      if (open) return;
      const sel = window.getSelection();
      const lines = sel && linesOf(sel, el);
      if (!sel || !lines) return setPicked(null);
      const r = sel.getRangeAt(0).getBoundingClientRect();
      setPicked({ lines, text: sel.toString(), x: Math.min(window.innerWidth - 380, Math.max(12, r.left)), y: Math.min(window.innerHeight - 60, r.bottom + 8) });
    };
    const later = () => setTimeout(read, 0);
    el.addEventListener("mouseup", later);
    el.addEventListener("keyup", later);
    const scroller = el.closest(".overflow-auto") ?? el;
    scroller.addEventListener("scroll", read, { passive: true });
    return () => {
      el.removeEventListener("mouseup", later);
      el.removeEventListener("keyup", later);
      scroller.removeEventListener("scroll", read);
    };
  }, [root, open, enabled]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setPicked(null);
    setText("");
  };
  if (!picked || !enabled) return null;
  const lines = "error" in picked.lines ? null : picked.lines;
  const problem = "error" in picked.lines ? picked.lines.error
    : picked.lines.to - picked.lines.from + 1 > ASK_MAX_LINES ? `Select at most ${ASK_MAX_LINES} lines` : null;
  const where = lines ? `${lines.from === lines.to ? `line ${lines.from}` : `lines ${lines.from}-${lines.to}`}${lines.side === "old" ? " (before)" : ""}` : "";
  const send = () => {
    if (!lines || problem || !text.trim() || busy) return;
    onAsk(lines, text.trim());
    close();
    window.getSelection()?.removeAllRanges();
  };

  if (!open) {
    return createPortal(
      <button
        data-ask-lines
        className="fixed z-40 inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[13px] shadow-soft enabled:hover:border-accent/50 enabled:hover:text-accent disabled:text-muted"
        style={{ left: picked.x, top: picked.y }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(true)}
        disabled={busy || !!problem}
        title={problem ?? (busy ? "Wait for the current question to be answered" : `Ask a question about ${where}`)}
      >
        <MessageCircleQuestion className="h-3.5 w-3.5" /> {problem ?? "Ask about these lines"}
      </button>,
      document.body,
    );
  }
  return createPortal(
    <div ref={box} data-ask-box className="fixed z-40 w-[360px] rounded-md border border-line bg-panel p-3 shadow-soft"
      style={{ left: picked.x, top: Math.min(picked.y, window.innerHeight - 280) }}>
      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
        <MessageCircleQuestion className="h-3.5 w-3.5 text-accent" /> Ask about {where}
        <button className="ml-auto text-muted hover:text-ink" onClick={close} aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      <pre className="mt-2 max-h-24 overflow-hidden whitespace-pre-wrap border-l-2 border-line pl-2 font-mono text-[11.5px] text-muted">{picked.text.trim()}</pre>
      <textarea
        className="input mt-2 min-h-[72px] resize-y text-[13.5px]"
        placeholder="e.g. Why is this check here? Where does this value come from?  Ctrl+Enter to send."
        value={text}
        maxLength={1000}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" variant="primary" icon={<MessageCircleQuestion className="h-3.5 w-3.5" />} disabled={!text.trim() || busy} onClick={send}>Ask</Button>
        <span className="text-[12px] text-muted">The answer becomes a note under these lines.</span>
      </div>
    </div>,
    document.body,
  );
}

/** The ask parts of a page that shows a guided file: the button on a selection in `root`, and the toast. */
export function GuideAskLayer({ view, root, file }: { view: GuideView; root: RefObject<HTMLElement>; file: string | undefined }) {
  const a = view.ask;
  return (
    <>
      {/* Only on a file the guide covers: the server refuses the others. */}
      <AskOnSelect root={root} enabled={a.canAsk && view.shown && !!file && !!view.ctl.guide?.scope.files.includes(file)} busy={a.busy} onAsk={(l, q) => file && a.lines(file, l, q)} />
      <ReviseToast busy={a.busy} elapsed={a.elapsed} verb="Asking" what="your question" hint="Keep reading: the answer appears as a note in the code." error={a.error} onClose={a.clearError} />
    </>
  );
}
