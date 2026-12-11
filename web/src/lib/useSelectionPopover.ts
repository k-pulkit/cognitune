import { useEffect, useRef, useState, type RefObject } from "react";
import { useDismiss } from "./useDismiss";

/** Where the button sits: just under the selection, in viewport pixels, kept on screen. */
export interface At {
  x: number;
  y: number;
}

/** The nearest element (from `el` up) that scrolls its content; the window when there is none. */
function scrollParent(el: HTMLElement): HTMLElement | Window {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const { overflowY } = getComputedStyle(n);
    if (overflowY === "auto" || overflowY === "scroll") return n;
  }
  return window;
}

/**
 * A selection inside `root`, turned into a value by `pick` (null: no button), with the place for its button.
 * Read after the mouse or keyboard finishes the selection (not on every change while dragging), and again,
 * once per frame, when the page scrolls, so the fixed button follows the selection. While the box is open
 * nothing is read; a press outside `box`, or Escape, closes it. `onClose` runs on every close (clear a draft).
 */
export function useSelectionPopover<T>(
  root: RefObject<HTMLElement>, pick: (sel: Selection, root: HTMLElement) => T | null, enabled = true, onClose?: () => void,
) {
  const [picked, setPicked] = useState<{ value: T; at: At } | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pickNow = useRef(pick);
  pickNow.current = pick;
  const closed = useRef(onClose);
  closed.current = onClose;

  useEffect(() => {
    const el = root.current;
    if (!el || !enabled) return setPicked(null);
    const read = () => {
      if (open) return;
      const sel = window.getSelection();
      const value = sel && !sel.isCollapsed && sel.rangeCount ? pickNow.current(sel, el) : null;
      if (!sel || value === null) return setPicked(null);
      const r = sel.getRangeAt(0).getBoundingClientRect();
      setPicked({ value, at: { x: Math.min(window.innerWidth - 410, Math.max(12, r.left)), y: Math.min(window.innerHeight - 60, r.bottom + 8) } });
    };
    const later = () => setTimeout(read, 0);
    let frame = 0;
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; read(); });
    };
    el.addEventListener("mouseup", later);
    el.addEventListener("keyup", later);
    // The scrolling container, and the window too (a page can scroll around the container).
    const scrollers = [...new Set([scrollParent(el), window])];
    for (const s of scrollers) s.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("mouseup", later);
      el.removeEventListener("keyup", later);
      for (const s of scrollers) s.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [root, open, enabled]);

  const close = () => {
    setOpen(false);
    setPicked(null);
    closed.current?.();
  };
  useDismiss(open, close, [box]);
  return { picked: enabled ? picked : null, open, setOpen, close, box };
}
