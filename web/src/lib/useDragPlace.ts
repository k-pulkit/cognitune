import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import { screenScale } from "./zoom";

interface Place { left: number; top: number }

/** Kept this far inside the window. */
const EDGE = 8;

function saved(key: string): Place | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "null") as Place | null;
    return p && Number.isFinite(p.left) && Number.isFinite(p.top) ? p : null;
  } catch {
    return null;
  }
}
function save(key: string, p: Place | null) {
  try {
    if (p) localStorage.setItem(key, JSON.stringify(p));
    else localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

/**
 * A fixed box the reader can drag by its handle, kept whole inside the window as it grows or the window
 * shrinks. `style` is empty until it was moved, so its own classes place it; `key` is where the place is
 * kept in this browser. A double click on the handle puts it back.
 */
export function useDragPlace(box: RefObject<HTMLElement>, key: string, open: boolean) {
  const [places, setPlaces] = useState<Record<string, Place | null>>({});
  const place = places[key] === undefined ? saved(key) : places[key];
  const wanted = useRef(place);
  wanted.current = place;
  const set = useCallback((p: Place | null) => setPlaces((all) => ({ ...all, [key]: p })), [key]);
  const moved = !!place;

  const fit = useCallback(() => {
    const el = box.current, p = wanted.current;
    if (!el || !p) return;
    const b = el.getBoundingClientRect(), scale = screenScale();
    el.style.left = `${Math.max(EDGE, Math.min(p.left, window.innerWidth - b.width - EDGE)) / scale}px`;
    el.style.top = `${Math.max(EDGE, Math.min(p.top, window.innerHeight - b.height - EDGE)) / scale}px`;
  }, [box]);
  // Each render: React does not know the numbers `fit` wrote.
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const el = box.current;
    if (!open || !moved || !el) return;
    const size = new ResizeObserver(fit);
    size.observe(el);
    window.addEventListener("resize", fit);
    return () => {
      size.disconnect();
      window.removeEventListener("resize", fit);
      // Back to where its classes put it.
      el.style.left = el.style.top = "";
    };
  }, [box, open, moved, key, fit]);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    const el = box.current;
    if (!el || e.button !== 0) return;
    e.preventDefault(); // no text selection, and the focus stays where it is
    const b = el.getBoundingClientRect(), handle = e.currentTarget;
    const by = { x: e.clientX - b.left, y: e.clientY - b.top }, from = { x: e.clientX, y: e.clientY };
    let last: Place | null = null;
    const move = (m: globalThis.PointerEvent) => {
      if (!last && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 3) return;
      const { width, height } = el.getBoundingClientRect();
      last = { left: Math.max(EDGE, Math.min(m.clientX - by.x, window.innerWidth - width - EDGE)), top: Math.max(EDGE, Math.min(m.clientY - by.y, window.innerHeight - height - EDGE)) };
      set(last);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (last) save(key, last);
    };
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };
  const onDoubleClick = () => {
    save(key, null);
    set(null);
  };
  const style: CSSProperties = moved ? { right: "auto", bottom: "auto", transform: "none", translate: "none" } : {};
  return { style, handle: { onPointerDown, onDoubleClick } };
}
