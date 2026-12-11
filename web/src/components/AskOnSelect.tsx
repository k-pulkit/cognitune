import { useState, type RefObject } from "react";
import { MessageCircleQuestion } from "lucide-react";
import { Button } from "@/components/ui";
import { ReviseToast } from "@/components/Revise";
import { SelectionBox, SelectionButton } from "@/components/SelectionPopover";
import { useSelectionPopover } from "@/lib/useSelectionPopover";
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
  const [text, setText] = useState("");
  // Every close (the X, sending, a click outside, Escape) clears the draft.
  const pop = useSelectionPopover(root, pickLines, enabled, () => setText(""));
  const close = pop.close;
  const picked = pop.picked;
  if (!picked) return null;
  const { lines: got, text: chosen } = picked.value;
  const lines = "error" in got ? null : got;
  const problem = "error" in got ? got.error
    : got.to - got.from + 1 > ASK_MAX_LINES ? `Select at most ${ASK_MAX_LINES} lines` : null;
  const where = lines ? `${lines.from === lines.to ? `line ${lines.from}` : `lines ${lines.from}-${lines.to}`}${lines.side === "old" ? " (before)" : ""}` : "";
  const send = () => {
    if (!lines || problem || !text.trim() || busy) return;
    onAsk(lines, text.trim());
    close();
    window.getSelection()?.removeAllRanges();
  };

  if (!pop.open) {
    return (
      <SelectionButton at={picked.at} icon={<MessageCircleQuestion className="h-3.5 w-3.5" />} data={{ "data-ask-lines": "" }}
        disabled={busy || !!problem} onOpen={() => pop.setOpen(true)}
        title={problem ?? (busy ? "Wait for the current question to be answered" : `Ask a question about ${where}`)}>
        {problem ?? "Ask about these lines"}
      </SelectionButton>
    );
  }
  return (
    <SelectionBox at={picked.at} box={pop.box} tall={280} onClose={close} data={{ "data-ask-box": "" }}
      icon={<MessageCircleQuestion className="h-3.5 w-3.5 text-accent" />} title={`Ask about ${where}`}>
      <pre className="mt-2 max-h-24 overflow-hidden whitespace-pre-wrap border-l-2 border-line pl-2 font-mono text-[11.5px] text-muted">{chosen.trim()}</pre>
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
    </SelectionBox>
  );
}

/** The code lines a selection covers (or why it cannot be asked about), with its text. */
function pickLines(sel: Selection, root: HTMLElement) {
  const lines = linesOf(sel, root);
  return lines ? { lines, text: sel.toString() } : null;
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
