import { useMemo, useSyncExternalStore, type ReactNode } from "react";

/**
 * Answers drawn inside the code, each under the line it is about. The ask bar and a name's explanation put
 * them here; Explore's file and the diff draw the ones for their file. Never saved.
 */
export interface CodeAnswer {
  id: string;
  file: string;
  /** A line of the current file; the block goes under it. */
  line: number;
  node: ReactNode;
}
type Source = "ask" | "name";

const EMPTY: CodeAnswer[] = [];
const by: Record<Source, CodeAnswer[]> = { ask: EMPTY, name: EMPTY };
let all: CodeAnswer[] = EMPTY;
let inCode = false;
try {
  inCode = localStorage.getItem("cognitune.answersInCode") === "1";
} catch {
  /* private mode */
}
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const changed = () => listeners.forEach((f) => f());

export function setAnswers(source: Source, list: CodeAnswer[]): void {
  if (!list.length && !by[source].length) return;
  by[source] = list;
  all = [...by.name, ...by.ask];
  changed();
}

/** The answers to draw in `file`; none when `file` is missing (a diff that is not of the files as they are now). */
export function useCodeAnswers(file: string | null | undefined): CodeAnswer[] {
  const list = useSyncExternalStore(subscribe, () => all);
  return useMemo(() => (file ? list.filter((a) => a.file === file) : EMPTY), [list, file]);
}

/** Whether answers go in the code or in their own pane; kept in this browser. */
export function useInCode(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => inCode);
  return [on, setInCode];
}
function setInCode(on: boolean) {
  inCode = on;
  try {
    localStorage.setItem("cognitune.answersInCode", on ? "1" : "0");
  } catch {
    /* private mode */
  }
  changed();
}

/** Bring an answer into view once it is drawn: its file may still be loading. */
export function showAnswer(id: string): void {
  const until = Date.now() + 4000;
  let seen = 0;
  const look = () => {
    const el = document.querySelector(`[data-code-answer="${CSS.escape(id)}"]`);
    if (el) el.scrollIntoView({ block: "center", behavior: seen ? "auto" : "smooth" });
    // Twice: the page scrolls to the line on its own, and the code above may still grow as it is coloured.
    if (el && ++seen > 1) return;
    if (Date.now() < until) setTimeout(look, el ? 350 : 80);
  };
  look();
}
