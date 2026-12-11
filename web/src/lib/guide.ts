import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GUIDE_WEIGHTS, type DiffSpec, type Guide, type GuideDepth, type GuideRead, type GuideFlag, type GuideNote, type GuideWeight } from "@core/types";
import { post, useJob } from "@/lib/api";
import { useProject } from "@/lib/project";
import type { LineRange } from "@/components/AskOnSelect";

/** A guide for the current selection: what the page draws, and how the action panel starts one. */
export interface GuideCtl {
  /**
   * The guide to show: the one for exactly this code, else the newest one for the same selection made
   * before the code changed (then `stale` is set), else null.
   */
  guide: GuideRead | null;
  /**
   * Set when `guide` was made for older code: how many of its notes are hidden because their line changed.
   * `pinned`: a link opened it over a selection that is not exactly its own (some of its files are not ticked).
   */
  stale: { hidden: number; pinned?: boolean } | null;
  loading: boolean;
  busy: boolean;
  elapsed: number;
  error: string | null;
  clearError: () => void;
  /**
   * Make a guide for the selection, replacing the one for this code if any. With `update` (an older
   * guide's id) only the files that changed since go back to the model; the other notes are kept.
   */
  make: (how: GuideHow, update?: string) => void;
  /** The files a new guide would cover. */
  files: string[];
}

/**
 * The page that shows a guide in its own selection: the diff in Changes, or the files in Explore (`asFiles`:
 * a diff guide over its files, when its change is no longer in that diff). `guide=` pins it, so the page
 * shows this guide even when the selection it can rebuild is not exactly the guide's own.
 */
export function guideHref(projectId: string, g: Guide, asFiles = false): string {
  const q = new URLSearchParams();
  for (const f of g.scope.picked ?? g.scope.files) q.append("pick", f);
  q.set("do", "guide");
  q.set("guide", g.id);
  if (g.scope.kind === "files" || asFiles) return `/p/${projectId}/explore?${q}`;
  const d = g.scope.diff;
  if (d.repo) q.set("repo", d.repo);
  q.set("base", d.base);
  q.set("head", d.head);
  return `/p/${projectId}/changes?${q}`;
}

/** How the reader wants a guide written. */
export interface GuideHow {
  steer: string;
  depth: GuideDepth;
}

/** The three depths, as the Guide tab offers them. */
export const DEPTHS: { value: GuideDepth; label: string; title: string }[] = [
  { value: "light", label: "Light", title: "5-8 notes: only the main logic and the risks. For code you know." },
  { value: "standard", label: "Standard", title: "8-15 notes: the main logic, the risks and the places a reader could trip." },
  { value: "thorough", label: "Thorough", title: "15-30 notes: every function touched, and the names and patterns a newcomer would not know." },
];

/**
 * Find the saved guide for these files (of this diff, or as plain files) and offer to make one.
 * `stamp` changes when the code on screen may have changed (the diff was loaded again), so the
 * lookup runs again and a guide for older code stops showing.
 */
export function useGuide(files: string[], diff: DiffSpec | undefined, stamp: unknown, pin?: string | null): GuideCtl {
  const { project } = useProject();
  const base = `/projects/${project.id}`;
  const job = useJob();
  const find = useQuery({
    queryKey: ["guide-find", project.id, files, diff ?? null, stamp, pin ?? null],
    queryFn: () => post<{ key: string; guide: GuideRead | null; older?: { guide: GuideRead; hidden: number; pinned?: boolean } }>(`${base}/guides/find`, { files, diff, pin: pin ?? undefined }),
    enabled: files.length > 0,
    // The last answer stays up while the same selection is looked up again (a refresh, "Make again"),
    // so notes do not blink. Another selection starts empty: its lines are not the ones the old
    // guide's notes were written for.
    placeholderData: (prev, last) => (last && JSON.stringify(last.queryKey.slice(2, 4)) === JSON.stringify([files, diff ?? null]) ? prev : undefined),
  });
  const { run } = job;
  // A finished job refreshes every query (see useJob), this lookup included.
  const make = useCallback(
    (how: GuideHow, update?: string) => void run(`${base}/guides`, { files, diff, steer: how.steer.trim() || undefined, depth: how.depth, update }),
    [run, base, files, diff],
  );
  return {
    guide: files.length ? find.data?.guide ?? find.data?.older?.guide ?? null : null,
    stale: files.length && !find.data?.guide && find.data?.older ? { hidden: find.data.older.hidden, pinned: find.data.older.pinned } : null,
    loading: find.isLoading,
    busy: job.busy,
    elapsed: job.elapsed,
    error: job.error ?? (find.error ? (find.error as Error).message : null),
    // A failed lookup has nothing to dismiss: closing its error tries again.
    clearError: () => {
      job.clearError();
      if (find.error) void find.refetch();
    },
    make,
    files,
  };
}

/** The three weights, in the order the legend shows them. */
export const WEIGHTS: { id: GuideWeight; label: string; means: string }[] = [
  { id: "attention", label: "Attention", means: "A risk, a behaviour change or a thing left out. Check this." },
  { id: "core", label: "Core", means: "The main logic. Read this to understand the change." },
  { id: "minor", label: "Minor", means: "A small or mechanical change. Safe to skim." },
];

export const FLAGS: Record<GuideFlag, { label: string; means: string }> = {
  behavior: { label: "behavior", means: "What the program does changes here" },
  api: { label: "api", means: "A function signature, a route or a data shape changes" },
  data: { label: "data", means: "Stored data or its format is touched" },
  error: { label: "error", means: "An error or failure path" },
  test: { label: "test", means: "A test, or something that is not tested" },
  perf: { label: "perf", means: "Speed or memory" },
  security: { label: "security", means: "Input checks, secrets, access" },
  todo: { label: "todo", means: "Left out on purpose, or unfinished" },
};

/** Which notes are folded. Notes start by weight; a click, a jump or "fold all" overrides that. */
export interface Folds {
  isFolded: (n: GuideNote) => boolean;
  toggle: (n: GuideNote) => void;
  /** Unfold one note (a jump landed on it). */
  open: (n: GuideNote) => void;
  /** Fold or unfold these notes (all of them when not given). */
  setAll: (folded: boolean, notes?: GuideNote[]) => void;
}

const FOLD_KEY = "cognitune.guide-folds";
const FOLD_KEEP = 30;
type FoldMap = Record<string, boolean>;

function readFolds(guideId: string | undefined): FoldMap {
  if (!guideId) return {};
  try {
    const all = JSON.parse(localStorage.getItem(FOLD_KEY) ?? "{}") as Record<string, FoldMap>;
    const m = all[guideId];
    return m && typeof m === "object" ? m : {};
  } catch {
    return {};
  }
}

function writeFolds(guideId: string, map: FoldMap) {
  try {
    const all = JSON.parse(localStorage.getItem(FOLD_KEY) ?? "{}") as Record<string, FoldMap>;
    // Insertion order is age: put this guide last and drop the oldest past the limit.
    delete all[guideId];
    all[guideId] = map;
    const ids = Object.keys(all);
    for (const old of ids.slice(0, Math.max(0, ids.length - FOLD_KEEP))) delete all[old];
    localStorage.setItem(FOLD_KEY, JSON.stringify(all));
  } catch {
    /* private mode, or a full store: the folds then last only while the page is open */
  }
}

/**
 * The fold state of a guide's notes, remembered in the browser per guide. Only the notes the reader
 * changed are stored, so a guide that was never touched follows the start rule: minor notes folded,
 * the rest open. A guide made again has a new id and starts fresh.
 */
export function useFolds(guide: Guide | null): Folds {
  const id = guide?.id;
  const [state, setState] = useState<{ id: string | undefined; map: FoldMap }>(() => ({ id, map: readFolds(id) }));
  // Another guide came up: take its stored folds in the same render, so no note flips after paint.
  let map = state.map;
  if (state.id !== id) {
    map = readFolds(id);
    setState({ id, map });
  }
  const set = useCallback((next: FoldMap) => {
    setState({ id, map: next });
    if (id) writeFolds(id, next);
  }, [id]);
  return useMemo(() => {
    const isFolded = (n: GuideNote) => map[n.id] ?? n.weight === "minor";
    return {
      isFolded,
      toggle: (n) => set({ ...map, [n.id]: !isFolded(n) }),
      open: (n) => {
        if (isFolded(n)) set({ ...map, [n.id]: false });
      },
      setAll: (folded, notes = guide?.notes ?? []) => set({ ...map, ...Object.fromEntries(notes.map((n) => [n.id, folded])) }),
    };
  }, [map, set, guide]);
}

/** How long the mark stays on a note after a jump. */
const FLASH_MS = 2500;

/** A guide as a page shows it: the notes of the open file, the folds, the switch and the jumps. */
export interface GuideView {
  ctl: GuideCtl;
  folds: Folds;
  /** The Notes switch: off hides every note. */
  shown: boolean;
  setShown: (on: boolean) => void;
  /** The note a jump just landed on; `n` is new for each jump. */
  flash?: { id: string; n: number };
  /** Go to a note: open its file, turn the notes on, unfold it. The note scrolls itself into view. */
  jump: (id: string) => void;
  /** The note last gone to (kept after its mark fades), for ← → in the reading order. */
  current?: string;
  /** A click on a note makes it the current one (no scroll, no flash). */
  setCurrent: (id: string) => void;
  /** Open a file in the code pane (no note needed), at a line when given. */
  open: (file: string, line?: number) => void;
  /** Per file: how many notes, and the highest weight among them. */
  counts: Map<string, { count: number; top: GuideWeight }>;
  /** The legend's filter: show only notes of this weight, or all when null. */
  only: GuideWeight | null;
  setOnly: (w: GuideWeight | null) => void;
  /** How many notes of each weight the guide has. */
  weightCounts: Record<GuideWeight, number>;
  /** The notes to draw in a file, or undefined when there are none to draw. */
  notesIn: (file: string | undefined) => GuideNote[] | undefined;
  /** The notes the filter lets through; fold all and unfold all act on these. */
  visible: GuideNote[];
  anyOpen: boolean;
  anyFolded: boolean;
  /** Questions while reading: on selected lines, or on a note. */
  ask: GuideAsk;
  /** The lines each open asked note in this file is about, for a bar beside them. */
  bars: (file: string | undefined) => LineRange[];
}

/** Asking the guide a question. One question at a time; it runs beside a guide being made. */
export interface GuideAsk {
  /** A guide for exactly this code is on screen (a guide for older code must be updated first). */
  canAsk: boolean;
  busy: boolean;
  elapsed: number;
  error: string | null;
  clearError: () => void;
  /** Ask on lines of a file: the answer becomes a note under the last line, and the page jumps to it. */
  lines: (file: string, lines: LineRange, question: string) => void;
  /** Ask on a note: the answer joins its thread. */
  note: (n: GuideNote, question: string) => void;
}

/**
 * Everything a page needs to show a guide over its own file view. `open` is the page's way to
 * bring a file on screen; the rest is the same wherever notes are drawn.
 */
export function useGuideView(files: string[], diff: DiffSpec | undefined, stamp: unknown, open: (file: string, line?: number) => void, pin?: string | null): GuideView {
  const ctl = useGuide(files, diff, stamp, pin);
  const guide = ctl.guide;
  const folds = useFolds(guide);
  const [shown, setShown] = useState(true);
  const [only, setOnly] = useState<GuideWeight | null>(null);
  // A filter is about one guide: another guide (or Make again) shows every note again.
  const [filterOf, setFilterOf] = useState(guide?.id);
  if (filterOf !== guide?.id) {
    setFilterOf(guide?.id);
    setOnly(null);
  }
  const [flash, setFlash] = useState<{ id: string; n: number }>();
  const [current, setCurrent] = useState<string>();
  useEffect(() => {
    if (!flash) return;
    // The mark is a pointer, not a state: it goes away again.
    const off = setTimeout(() => setFlash(undefined), FLASH_MS);
    return () => clearTimeout(off);
  }, [flash]);
  const counts = useMemo(() => {
    const rank = (w: GuideWeight) => GUIDE_WEIGHTS.indexOf(w);
    const m = new Map<string, { count: number; top: GuideWeight }>();
    for (const n of guide?.notes ?? []) {
      const c = m.get(n.file);
      m.set(n.file, { count: (c?.count ?? 0) + 1, top: c && rank(c.top) >= rank(n.weight) ? c.top : n.weight });
    }
    return m;
  }, [guide]);
  const weightCounts = useMemo(() => {
    const c: Record<GuideWeight, number> = { minor: 0, core: 0, attention: 0 };
    for (const n of guide?.notes ?? []) c[n.weight]++;
    return c;
  }, [guide]);
  const visible = useMemo(() => (guide?.notes ?? []).filter((n) => !only || n.weight === only), [guide, only]);
  const byFile = useMemo(() => {
    const m = new Map<string, GuideNote[]>();
    for (const n of visible) m.set(n.file, [...(m.get(n.file) ?? []), n]);
    return m;
  }, [visible]);
  const jump = (id: string) => {
    const n = guide?.notes.find((x) => x.id === id);
    if (!n) return;
    setShown(true);
    // A jump must land on a drawn note.
    if (only && n.weight !== only) setOnly(null);
    folds.open(n);
    open(n.file);
    setFlash({ id, n: Date.now() });
    setCurrent(id);
  };
  const { project } = useProject();
  const askJob = useJob();
  // The notes before a question on lines: the new asked note is the one not among them.
  const before = useRef<Set<string> | null>(null);
  // The job ends before the guide is fetched again, so wait for a guide that has the new note.
  useEffect(() => {
    const was = before.current;
    const neu = was && guide?.notes.find((n) => !was.has(n.id) && n.asked?.lines);
    if (!neu) return;
    before.current = null;
    jump(neu.id);
  }, [guide]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (askJob.error) before.current = null;
  }, [askJob.error]);
  const canAsk = !!guide && !ctl.stale;
  const ask: GuideAsk = {
    canAsk,
    busy: askJob.busy,
    elapsed: askJob.elapsed,
    error: askJob.error,
    clearError: askJob.clearError,
    lines: (file, l, question) => {
      if (!guide || !canAsk) return;
      before.current = new Set(guide.notes.map((n) => n.id));
      void askJob.run(`/projects/${project.id}/guides/${guide.id}/ask`, { file, side: l.side, from: l.from, to: l.to, question });
    },
    note: (n, question) => {
      if (!guide || !canAsk) return;
      void askJob.run(`/projects/${project.id}/guides/${guide.id}/notes/${encodeURIComponent(n.id)}/ask`, { question });
    },
  };
  const bars = (file: string | undefined): LineRange[] =>
    !shown || !file ? [] : visible.filter((n) => n.file === file && n.asked?.lines && !folds.isFolded(n)).map((n) => ({ side: n.side, from: n.asked!.lines![0], to: n.asked!.lines![1] }));
  return {
    ask, bars,
    ctl, folds, shown, setShown, flash, jump, current, setCurrent, open, counts, only, setOnly, weightCounts,
    notesIn: (file) => (shown && file ? byFile.get(file) : undefined),
    visible,
    anyOpen: visible.some((n) => !folds.isFolded(n)),
    anyFolded: visible.some((n) => folds.isFolded(n)),
  };
}
