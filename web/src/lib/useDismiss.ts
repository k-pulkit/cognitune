import { useEffect, useRef, type RefObject } from "react";

/**
 * Close a popover on a mouse press outside it (outside every element in `inside`) and, with `escape`, on the
 * Escape key. Listens only while `open`. The elements are refs, read at the time of the press.
 */
export function useDismiss(open: boolean, close: () => void, inside: RefObject<HTMLElement | null>[], { escape = true } = {}) {
  const latest = useRef(close);
  latest.current = close;
  const refs = useRef(inside);
  refs.current = inside;
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!refs.current.some((r) => r.current?.contains(e.target as Node))) latest.current();
    };
    const key = (e: KeyboardEvent) => {
      if (escape && e.key === "Escape") latest.current();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, escape]);
}
