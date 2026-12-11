import clsx from "clsx";
import { useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { PenLine, Undo2, X } from "lucide-react";
import { Button, Spinner } from "@/components/ui";
import { SelectionBox, SelectionButton } from "@/components/SelectionPopover";
import { useSelectionPopover } from "@/lib/useSelectionPopover";

/** A selection inside one revisable block (an element with `data-block`). */
interface Picked {
  block: string;
  text: string;
}

/** The block under a DOM node, if the node sits inside one. */
function blockOf(n: Node | null): HTMLElement | null {
  const el = n instanceof HTMLElement ? n : n?.parentElement;
  return el?.closest<HTMLElement>("[data-block]") ?? null;
}

/** The block a selection sits in: both ends in the same block of `root`, at least a few characters, not in a text box. */
function pickBlock(sel: Selection, root: HTMLElement): Picked | null {
  const words = sel.toString().trim();
  const a = blockOf(sel.anchorNode);
  if (words.length < 3 || !a || a !== blockOf(sel.focusNode) || !root.contains(a)) return null;
  if (sel.anchorNode?.parentElement?.closest("textarea, input")) return null;
  return { block: a.dataset.block!, text: words };
}

/**
 * Select text inside a block of `root`, and a small "Revise" button appears under it. Clicking it opens a box
 * for an instruction. Only the block that holds the selection is rewritten; a selection that spans two blocks,
 * or sits in a text box, is ignored.
 */
export function ReviseOnSelect({ root, label, busy, onRevise }: {
  root: RefObject<HTMLElement>;
  /** A block id as the reader would say it ("Step 3", "The answer"). */
  label: (block: string) => string;
  busy: boolean;
  onRevise: (block: string, selection: string, instruction: string) => void;
}) {
  const [text, setText] = useState("");
  // Every close (the X, sending, a click outside, Escape) clears the draft.
  const pop = useSelectionPopover(root, pickBlock, true, () => setText(""));
  const close = pop.close;
  const picked = pop.picked;
  if (!picked) return null;
  const { block, text: chosen } = picked.value;
  const send = () => {
    if (!text.trim() || busy) return;
    onRevise(block, chosen, text.trim());
    close();
    window.getSelection()?.removeAllRanges();
  };
  const icon = <PenLine className="h-3.5 w-3.5" />;
  if (!pop.open) {
    return (
      <SelectionButton at={picked.at} icon={icon} disabled={busy} onOpen={() => pop.setOpen(true)}
        title={busy ? "Wait for the current rewrite to finish" : `Rewrite ${label(block)} with an instruction`}>
        Revise {label(block).toLowerCase()}
      </SelectionButton>
    );
  }
  return (
    <SelectionBox at={picked.at} box={pop.box} tall={260} onClose={close} icon={<PenLine className="h-3.5 w-3.5 text-accent" />} title={`Revise ${label(block).toLowerCase()}`}>
      <p className="mt-2 line-clamp-3 border-l-2 border-line pl-2 text-[12.5px] italic text-muted">{chosen}</p>
      <textarea
        className="input mt-2 min-h-[72px] resize-y text-[13.5px]"
        placeholder="e.g. Show this with real numbers. Shorter. Explain the term first.  Ctrl+Enter to send."
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" variant="primary" icon={<PenLine className="h-3.5 w-3.5" />} disabled={!text.trim() || busy} onClick={send}>Rewrite</Button>
        <span className="text-[12px] text-muted">Only this part changes; you can undo it.</span>
      </div>
    </SelectionBox>
  );
}

/** Bottom-right note while a rewrite runs, then what changed, with Undo. */
export function ReviseToast({ busy, elapsed, what, done, error, onUndo, onClose, verb = "Rewriting", hint }: {
  busy: boolean;
  /** One short line under the running work: what happens when it is done. */
  hint?: string;
  /** The word for the running work, before `what`. */
  verb?: string;
  elapsed: number;
  what?: string;
  done?: string;
  error?: string | null;
  onUndo?: () => void;
  onClose: () => void;
}) {
  if (!busy && !done && !error) return null;
  return createPortal(
    // Fixed on the outside: .shimmer sets position: relative, so it goes on the inner box.
    <div data-revise-toast className="app-zoom fixed bottom-9 right-4 z-40 max-w-[420px] rounded-md shadow-soft">
    <div
      className={clsx(
        "flex items-center gap-3 rounded-md border border-line border-l-[3px] bg-panel py-2.5 pl-3 pr-3.5 text-[13.5px]",
        busy ? "shimmer border-l-accent" : error ? "border-l-bad" : "border-l-good",
      )}
    >
      {busy ? (
        <>
          <Spinner className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-ink">{verb} {what?.toLowerCase()}…</span>
            {hint && <span className="block text-[12px] text-muted">{hint}</span>}
          </span>
          <span className="shrink-0 rounded-sm bg-raised px-1.5 py-0.5 font-mono text-[11.5px] tabular-nums text-muted">{elapsed}s</span>
        </>
      ) : error ? (
        <span className="text-bad">{error}</span>
      ) : (
        <>
          <span>{done}</span>
          {onUndo && (
            <button className="inline-flex items-center gap-1 text-accent hover:underline" onClick={onUndo}><Undo2 className="h-3.5 w-3.5" /> Undo</button>
          )}
        </>
      )}
      {!busy && <button className="ml-1 text-muted hover:text-ink" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>}
    </div>
    </div>,
    document.body,
  );
}
