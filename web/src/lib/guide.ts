import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DiffSpec, Guide, GuideFlag, GuideNote, GuideWeight } from "@core/types";
import { post, useJob } from "@/lib/api";
import { useProject } from "@/lib/project";

/** A guide for the current selection: what the page draws, and how the action panel starts one. */
export interface GuideCtl {
  /** The saved guide for exactly this code, or null (none yet, or the code changed since). */
  guide: Guide | null;
  loading: boolean;
  busy: boolean;
  elapsed: number;
  error: string | null;
  clearError: () => void;
  make: () => void;
  /** The files a new guide would cover. */
  files: string[];
}

/**
 * Find the saved guide for these files (of this diff, or as plain files) and offer to make one.
 * `stamp` changes when the code on screen may have changed (the diff was loaded again), so the
 * lookup runs again and a guide for older code stops showing.
 */
export function useGuide(files: string[], diff: DiffSpec | undefined, stamp: unknown): GuideCtl {
  const { project } = useProject();
  const base = `/projects/${project.id}`;
  const job = useJob();
  const find = useQuery({
    queryKey: ["guide-find", project.id, files, diff ?? null, stamp],
    queryFn: () => post<{ key: string; guide: Guide | null }>(`${base}/guides/find`, { files, diff }),
    enabled: files.length > 0,
    // The last answer stays up while the same selection is looked up again (a refresh, "Make again"),
    // so notes do not blink. Another selection starts empty: its lines are not the ones the old
    // guide's notes were written for.
    placeholderData: (prev, last) => (last && JSON.stringify(last.queryKey.slice(2, 4)) === JSON.stringify([files, diff ?? null]) ? prev : undefined),
  });
  const { run } = job;
  // A finished job refreshes every query (see useJob), this lookup included.
  const make = useCallback(() => void run(`${base}/guides`, { files, diff }), [run, base, files, diff]);
  return {
    guide: files.length ? find.data?.guide ?? null : null,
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
  setAll: (folded: boolean) => void;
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
      setAll: (folded) => set(Object.fromEntries((guide?.notes ?? []).map((n) => [n.id, folded]))),
    };
  }, [map, set, guide]);
}
