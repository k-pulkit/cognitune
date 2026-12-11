import { useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * Text sizes, kept per browser in localStorage. App zoom (like Ctrl+/- in VS Code) scales the whole app as CSS
 * zoom on #root, so popovers portalled to <body> keep their screen positions. Code and notes also have their
 * own size: the pixels on screen at 100% zoom, which zoom then scales with everything else.
 */
/** 50% to 200%: 1% steps between 90% and 110% for fine tuning, 5% steps outside. */
export const ZOOM_STEPS = [...new Set([
  ...Array.from({ length: 9 }, (_, i) => 50 + i * 5), // 50..90
  ...Array.from({ length: 21 }, (_, i) => 90 + i), // 90..110
  ...Array.from({ length: 19 }, (_, i) => 110 + i * 5), // 110..200
])].map((p) => p / 100);
/** What "100%" renders at: the app's small labels read like VS Code's text only slightly enlarged. */
export const UI_BASE = 1.1;
export const SIZE_RANGE = { code: [10, 24], notes: [11, 20] } as const;
const DEFAULTS = { code: 13.5, notes: 13 };

type Kind = keyof typeof DEFAULTS;
export interface Sizes {
  zoom: number;
  code: number;
  notes: number;
  /** False when the size follows its default (for code: the editor's font size, in VS Code). */
  own: Record<Kind, boolean>;
}

function stored(key: string): number {
  try {
    return Number(localStorage.getItem(`cognitune.${key}`));
  } catch {
    return 0;
  }
}

function save(key: string, v: number | null) {
  try {
    if (v === null) localStorage.removeItem(`cognitune.${key}`);
    else localStorage.setItem(`cognitune.${key}`, String(v));
  } catch {
    /* ignore */
  }
}

const clamp = (kind: Kind, v: number) => Math.min(SIZE_RANGE[kind][1], Math.max(SIZE_RANGE[kind][0], v));

function read(): Sizes {
  const z = stored("zoom");
  const code = stored("codeSize");
  const notes = stored("notesSize");
  return {
    zoom: ZOOM_STEPS.includes(z) ? z : 1,
    code: clamp("code", code || stored("editorSize") || DEFAULTS.code),
    notes: clamp("notes", notes || DEFAULTS.notes),
    own: { code: !!code, notes: !!notes },
  };
}

let sizes = read();
const listeners = new Set<() => void>();

/** vh and vw inside #root grow with it too: CSS that sizes by the window divides by --app-zoom. */
/** CSS pixels inside the app per screen pixel: divide a mouse distance (clientX) by it before using it as a size. */
export const screenScale = () => Math.round(sizes.zoom * UI_BASE * 1000) / 1000;

function apply() {
  const root = document.getElementById("root");
  if (!root) return;
  root.style.zoom = String(screenScale());
  // For popovers portalled to <body> (outside #root): .app-zoom gives them the app's scale.
  document.documentElement.style.setProperty("--app-zoom", String(screenScale()));
  // Divided by the base, so at 100% these are exactly the chosen pixels on screen.
  const px = (n: number) => `${n / UI_BASE}px`;
  root.style.setProperty("--code-size", px(sizes.code));
  root.style.setProperty("--code-line", px(Math.round(sizes.code * 1.35)));
  root.style.setProperty("--notes-size", px(sizes.notes));
  root.style.setProperty("--read-scale", String(sizes.notes / DEFAULTS.notes / UI_BASE));
}

function refresh() {
  sizes = read();
  apply();
  for (const l of listeners) l();
}

// Before React renders, so the first paint is at the saved sizes.
apply();

export function setZoom(z: number) {
  save("zoom", z);
  refresh();
}

/** A code or notes size in pixels; null goes back to the default. */
export function setSize(kind: Kind, px: number | null) {
  save(`${kind}Size`, px === null ? null : clamp(kind, Math.round(px * 10) / 10));
  refresh();
}

/** VS Code's editor.fontSize: the code size until the user picks one here. */
export function setEditorSize(px: number) {
  if (px === stored("editorSize")) return;
  save("editorSize", Math.round(px * 10) / 10);
  refresh();
}

export function stepZoom(dir: 1 | -1) {
  const i = ZOOM_STEPS.indexOf(sizes.zoom);
  setZoom(ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, i + dir))]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useSizes() {
  return useSyncExternalStore(subscribe, () => sizes);
}

/** The status bar's zoom, with its keys. Mount once. */
export function useZoom() {
  const { zoom } = useSizes();
  // Ctrl/Cmd + = (or +) zooms in, Ctrl/Cmd + - zooms out, Ctrl/Cmd + 0 resets. Inside VS Code the panel is an
  // iframe, so these keys reach the app first and VS Code's own window zoom is left alone.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === "=" || e.key === "+") stepZoom(1);
      else if (e.key === "-" || e.key === "_") stepZoom(-1);
      else if (e.key === "0") setZoom(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const step = useCallback(stepZoom, []);
  return { zoom, setZoom, step };
}
