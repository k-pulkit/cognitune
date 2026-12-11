import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

/**
 * Back and forward through the places visited: a page, and on Explore or Changes the file open there.
 * The browser's own history knows only pages (an open file is not in the URL), and inside VS Code there
 * is no back button, so the app keeps its own list.
 */
interface Spot {
  path: string;
  file: string | null;
}

const MAX = 100;
const KEY = "cognitune.history";
// Kept for the tab's life, so a reload (the VS Code panel reloads when its server restarts) keeps the list.
let { spots, at } = ((): { spots: Spot[]; at: number } => {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { spots?: Spot[]; at?: number } | null;
    if (v && Array.isArray(v.spots) && typeof v.at === "number" && v.at < v.spots.length) return { spots: v.spots, at: v.at };
  } catch {
    /* ignore */
  }
  return { spots: [], at: -1 };
})();
/**
 * While back/forward restores a spot: `restoring` holds it until its file is open (so that file is not a new
 * visit), and `skipPage` until the page visit it causes is seen (so that page is not one either).
 */
let restoring: Spot | null = null;
let skipPage = false;
/** A new number per back/forward, so the page's restore runs even when only the file changes. */
let restoreTick = 0;
const listeners = new Set<() => void>();
let snapshot = { back: at > 0, forward: at < spots.length - 1 };

function changed() {
  snapshot = { back: at > 0, forward: at < spots.length - 1 };
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ spots, at }));
  } catch {
    /* ignore */
  }
  for (const l of listeners) l();
}

function push(s: Spot) {
  const top = spots[at];
  if (top && top.path === s.path && top.file === s.file) return;
  spots = [...spots.slice(0, at + 1), s].slice(-MAX);
  at = spots.length - 1;
  changed();
}

/** A page reports the file open on it (Explore's open file, Changes' active file). */
export function useReportFile(file: string | null | undefined) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!file) return;
    const top = spots[at];
    // The file back/forward just opened (or the page came back with it already open).
    if (top && top.file === file && top.path.split("?")[0] === pathname) return;
    // The first file on a page belongs to that page's visit; a later one is a new place.
    if (top && top.path.split("?")[0] === pathname && top.file === null) {
      spots[at] = { ...top, file };
      changed();
    } else push({ path: top && top.path.split("?")[0] === pathname ? top.path : pathname, file });
  }, [file, pathname]);
}

/**
 * The file back/forward wants open on this page, once: the page opens it (Explore: setOpenFile, Changes:
 * its active file). Undefined when there is nothing to restore.
 */
export function useRestoreFile(open: (file: string) => void) {
  const { pathname } = useLocation();
  const tick = useSyncExternalStore(subscribe, () => restoreTick);
  useEffect(() => {
    if (!restoring?.file || restoring.path.split("?")[0] !== pathname) return;
    const file = restoring.file;
    restoring = null;
    open(file);
  }, [tick, pathname]); // eslint-disable-line react-hooks/exhaustive-deps
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Records page visits. Mount once, inside the router. */
export function useHistoryRecorder() {
  const { pathname, search } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    const path = pathname + search;
    if (skipPage) {
      skipPage = false;
      return;
    }
    restoring = null; // a new visit: a file still waiting to be restored is not wanted any more
    const top = spots[at];
    // A page that tidies its own URL (drops ?pick= after using it) is the same visit.
    if (type === "REPLACE" && top && top.path.split("?")[0] === pathname) {
      spots[at] = { ...top, path };
      changed();
      return;
    }
    push({ path, file: null });
  }, [pathname, search, type]);
}

export function useHistoryNav() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const state = useSyncExternalStore(subscribe, () => snapshot);
  const go = useCallback(
    (dir: -1 | 1) => {
      const i = at + dir;
      if (i < 0 || i >= spots.length) return;
      at = i;
      const s = spots[i];
      restoring = s.file ? s : null;
      restoreTick++;
      changed();
      // Same page (only the file differs): no page visit will come to skip.
      if (s.path !== pathname + search) {
        skipPage = true;
        navigate(s.path);
      }
    },
    [navigate, pathname, search],
  );
  // Alt+← and Alt+→, as in VS Code and browsers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      // In a text box Alt+arrows move the caret by word (macOS): leave them to it.
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable=true], .cm-editor")) return;
      if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);
  return { ...state, go };
}
