import { Fragment, isValidElement, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import type { GuideNote } from "@core/types";
import { shiki } from "@/lib/shiki";
import { useCodeThemes } from "@/lib/theme";
import type { CodeAnswer } from "@/lib/codeAnswers";
import { CodeAnswerRow } from "./CodeAnswerRow";
import { GuideNoteRow } from "./GuideNote";
import type { LineRange } from "./AskOnSelect";

/** Plain-text fallback above this size; shiki gets slow on huge diffs. */
const MAX_HIGHLIGHT_LINES = 4000;

interface Row {
  kind: "ctx" | "add" | "del" | "hunk";
  left?: number;
  right?: number;
  text: string;
}

/** Parse a unified diff into rows with old/new line numbers. File headers are dropped. */
export function parsePatch(patch: string): Row[] {
  const rows: Row[] = [];
  let l = 0;
  let r = 0;
  let inHunk = false;
  for (const line of patch.split("\n")) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (h) {
      l = Number(h[1]);
      r = Number(h[2]);
      inHunk = true;
      rows.push({ kind: "hunk", text: line });
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("+")) rows.push({ kind: "add", right: r++, text: line.slice(1) });
    else if (line.startsWith("-")) rows.push({ kind: "del", left: l++, text: line.slice(1) });
    else if (line.startsWith("\\")) continue;
    else if (line.startsWith(" ") || line === "") rows.push({ kind: "ctx", left: l++, right: r++, text: line.slice(1) });
  }
  // A trailing "" from the split is not a real context line.
  if (rows.length && rows[rows.length - 1].kind === "ctx" && rows[rows.length - 1].text === "") rows.pop();
  return rows;
}

/** Pair deletes with following adds so a changed line shows left and right on one row. */
function splitRows(rows: Row[]): { left?: Row; right?: Row; hunk?: string }[] {
  const out: { left?: Row; right?: Row; hunk?: string }[] = [];
  for (let i = 0; i < rows.length; ) {
    const row = rows[i];
    if (row.kind === "hunk") {
      out.push({ hunk: row.text });
      i++;
    } else if (row.kind === "ctx") {
      out.push({ left: row, right: row });
      i++;
    } else {
      const dels: Row[] = [];
      const adds: Row[] = [];
      while (i < rows.length && rows[i].kind === "del") dels.push(rows[i++]);
      while (i < rows.length && rows[i].kind === "add") adds.push(rows[i++]);
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) out.push({ left: dels[k], right: adds[k] });
    }
  }
  return out;
}

const num = "w-12 shrink-0 select-none pr-3 text-right text-muted/60";
/** Long lines wrap at spaces (inside a word only when one word is wider than the column). */
const TEXT = "min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] pr-4";

/** Highlighted html per line number, for the old side and the new side. */
interface SideLines {
  old: Map<number, string>;
  new: Map<number, string>;
}

/**
 * Syntax-colours both sides of a diff. `rows` should hold the whole file as context (a patch made
 * with full context): each side is then highlighted as the real file, so a docstring or string
 * that starts above a change is still read as one. With only the changed parts, a lone `"""`
 * would turn everything after it into a string. Lines are keyed by line number, so the colours
 * fit any view of the same file (only the changes, or all of it).
 */
function useHighlightedLines(rows: Row[], lang: string): SideLines {
  const [lines, setLines] = useState<SideLines>({ old: new Map(), new: new Map() });
  const themes = useCodeThemes();
  useEffect(() => {
    const oldSide = rows.filter((r) => r.kind === "ctx" || r.kind === "del");
    const newSide = rows.filter((r) => r.kind === "ctx" || r.kind === "add");
    if (lang === "text" || Math.max(oldSide.length, newSide.length) > MAX_HIGHLIGHT_LINES) {
      setLines({ old: new Map(), new: new Map() });
      return;
    }
    let live = true;
    shiki()
      .then(async (s) => {
        if (!(lang in s.bundledLanguages)) return;
        const side = async (part: Row[], num: (r: Row) => number | undefined) => {
          const out = new Map<number, string>();
          if (!part.length) return out;
          const html = await s.codeToHtml(part.map((r) => r.text).join("\n"), { lang, themes, defaultColor: false });
          const found = new DOMParser().parseFromString(html, "text/html").querySelectorAll(".line");
          part.forEach((r, i) => {
            const n = num(r);
            if (found[i] && n !== undefined) out.set(n, found[i].innerHTML);
          });
          return out;
        };
        const next = { old: await side(oldSide, (r) => r.left), new: await side(newSide, (r) => r.right) };
        if (live) setLines(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [rows, lang, themes]);
  return lines;
}

/** After a jump to a line, the time its file has to finish drawing. */
const SETTLE_MS = 2000;

/**
 * GitHub-style diff: split (before | after) for changes, one column for new or deleted files.
 * `fullPatch` is the same diff with the whole file as context: it gives the colours, and with
 * `whole` it is what is shown.
 */
export function DiffView({ patch, fullPatch, whole = false, mode, lang = "text", notes, flash, onJump, isFolded, onToggle, bars, onAsk, askBusy, focus, answers }: {
  /** The helper's answers, under their lines of the new side. */
  answers?: CodeAnswer[];
  /** A line (new side) a code link went to: scrolled to and marked once it is drawn; `n` is new per click. */
  focus?: { line: number; n: number };
  patch: string; fullPatch?: string; whole?: boolean; mode: "split" | "unified"; lang?: string;
  /** Guide notes for this file; each is drawn under its line. */
  notes?: GuideNote[];
  /** The note to mark (the one just jumped to). */
  flash?: { id: string; n: number };
  onJump?: (id: string) => void;
  /** Whether a note shows only its header; without it every note is open. */
  isFolded?: (n: GuideNote) => boolean;
  onToggle?: (n: GuideNote) => void;
  /** Line ranges to mark with a bar (the lines an open asked note is about). */
  bars?: LineRange[];
  /** Ask a question on a note; the answer joins its thread. */
  onAsk?: (n: GuideNote, question: string) => void;
  askBusy?: boolean;
}) {
  const changed = useMemo(() => parsePatch(patch), [patch]);
  const full = useMemo(() => (fullPatch ? parsePatch(fullPatch) : null), [fullPatch]);
  const rows = whole && full ? full : changed;
  const lines = useHighlightedLines(full ?? changed, lang);
  // The whole file may still be loading when a link asks for a line: try again each time the rows change. Colours
  // that come just after may wrap the lines above differently, so then once more.
  const done = useRef({ n: 0, at: 0 });
  useEffect(() => {
    if (!focus || (done.current.n === focus.n && Date.now() - done.current.at > SETTLE_MS)) return;
    const row = [...document.querySelectorAll<HTMLElement>(`[data-new="${focus.line}"]`)].find((e) => !e.closest(".guide-note"));
    if (!row) return;
    if (done.current.n !== focus.n) done.current = { n: focus.n, at: Date.now() };
    row.scrollIntoView({ block: "center" });
    row.classList.add("focus-flash");
    const t = setTimeout(() => row.classList.remove("focus-flash"), 1800);
    return () => {
      clearTimeout(t);
      row.classList.remove("focus-flash");
    };
  }, [focus, rows, lines]);
  const html = (r: Row) => (r.kind === "del" ? lines.old.get(r.left!) : lines.new.get(r.right!));
  // shiki's defaultColor:false output needs a ".shiki" ancestor for its light/dark CSS vars to
  // turn into an actual text color (see index.css); extracting just a line's innerHTML drops the
  // <pre class="shiki"> wrapper that would normally provide it, so put the class back here.
  const rowText = (r: Row) => {
    const h = html(r);
    return h ? <span className="shiki" dangerouslySetInnerHTML={{ __html: h }} /> : r.text;
  };
  // New or deleted file: only one side has lines, so a split view would be half empty.
  const allOneSide = !rows.some((r) => r.kind === "ctx") && (!rows.some((r) => r.kind === "add") || !rows.some((r) => r.kind === "del"));

  // Notes by the row they sit under: "new" notes by new line number, "old" notes by old line number.
  const noteMap = useMemo(() => {
    const m = new Map<string, GuideNote[]>();
    for (const n of notes ?? []) {
      const k = `${n.side}:${n.line}`;
      m.set(k, [...(m.get(k) ?? []), n]);
    }
    return m;
  }, [notes]);
  const notesAt = (r: Row | undefined): GuideNote[] => {
    if (!r || r.kind === "hunk" || !noteMap.size) return [];
    return [
      ...(r.kind !== "add" && r.left !== undefined ? noteMap.get(`old:${r.left}`) ?? [] : []),
      ...(r.kind !== "del" && r.right !== undefined ? noteMap.get(`new:${r.right}`) ?? [] : []),
    ];
  };
  const cards = (list: GuideNote[]) => list.map((n) => <GuideNoteRow key={n.id} note={n} folded={isFolded?.(n) ?? false} flash={flash?.id === n.id ? flash.n : undefined} onToggle={onToggle && (() => onToggle(n))} onJump={onJump} onAsk={onAsk && ((q) => onAsk(n, q))} askBusy={askBusy} />);
  const saidAt = (r: Row | undefined) => (r && r.kind !== "del" && r.kind !== "hunk" ? (answers ?? []).filter((a) => a.line === r.right).map((a) => <CodeAnswerRow key={a.id} answer={a} />) : []);
  const barred = (r: Row) => !!bars?.some((b) => {
    const n = b.side === "old" ? (r.kind !== "add" ? r.left : undefined) : (r.kind !== "del" ? r.right : undefined);
    return n !== undefined && n >= b.from && n <= b.to;
  });

  if (!rows.length) return <div className="p-6 text-sm text-muted">No text changes (a rename only, a binary file or a mode change).</div>;

  if (mode === "unified" || allOneSide) {
    return (
      <div className="code-text min-h-full py-1">
        {rows.map((r, i) =>
          r.kind === "hunk" ? (
            <div key={i} className="diff-hunk px-4">{r.text}</div>
          ) : (
            <Fragment key={i}>
              <div className={clsx("flex", r.kind === "add" && "diff-add", r.kind === "del" && "diff-del", barred(r) && "asked-bar")} data-old={r.left} data-new={r.right}>
                <span className={num}>{r.left ?? ""}</span>
                <span className={num}>{r.right ?? ""}</span>
                <span className="w-4 shrink-0 select-none text-muted">{r.kind === "add" ? "+" : r.kind === "del" ? "-" : ""}</span>
                <span className={TEXT}>{rowText(r)}</span>
              </div>
              {cards(notesAt(r))}
              {saidAt(r)}
            </Fragment>
          ),
        )}
      </div>
    );
  }

  // In a pair, a context row is the same row on both sides: take its notes once.
  const pairNotes = (p: Pair) => [...cards(p.left && p.left === p.right ? notesAt(p.left) : [...notesAt(p.left), ...notesAt(p.right)]), ...saidAt(p.right)];
  return <SplitDiff rows={splitRows(rows)} text={rowText} under={pairNotes} barred={barred} />;
}

type Pair = { left?: Row; right?: Row; hunk?: string };

/**
 * Before | after as one grid: each row holds both sides, so a wrapped long line makes the whole
 * row taller and the two sides stay lined up. The divider spans the full height and drags
 * (double-click centres it).
 */
function SplitDiff({ rows, text, under, barred }: { rows: Pair[]; text: (r: Row) => ReactNode; under: (p: Pair) => ReactNode[]; barred: (r: Row) => boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [pct, setPct] = useState(() => {
    try {
      return Number(localStorage.getItem("cognitune.diff.split")) || 50;
    } catch {
      return 50;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("cognitune.diff.split", String(pct));
    } catch {
      /* ignore */
    }
  }, [pct]);

  const startDrag = (e: React.PointerEvent) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    const move = (ev: PointerEvent) => setPct(Math.min(85, Math.max(15, ((ev.clientX - rect.left) / rect.width) * 100)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // A context row's left cell is the same line as its right one: a selection there asks on the new side.
  const cell = (r: Row | undefined, side: 0 | 1, key: string) => (
    <div key={key} className={clsx("flex min-w-0", r?.kind === "del" && "diff-del", r?.kind === "add" && "diff-add", !r && "bg-raised/60", r && barred(r) && "asked-bar")}
      data-old={side === 0 ? r?.left : undefined} data-new={side === 1 || r?.kind === "ctx" ? r?.right : undefined}>
      <span className={num}>{r ? (side === 0 ? r.left : r.right) : ""}</span>
      <span className={TEXT}>{r ? text(r) : ""}</span>
    </div>
  );

  return (
    <div ref={box} className="code-text relative min-h-full">
      <div className="grid py-1" style={{ gridTemplateColumns: `${pct}% ${100 - pct}%` }}>
        {rows.map((s, i) =>
          s.hunk ? (
            <div key={i} className="diff-hunk diff-hunk-solid relative z-20 col-span-2 whitespace-pre-wrap [overflow-wrap:anywhere] px-4">{s.hunk}</div>
          ) : (
            [
              cell(s.left, 0, `${i}l`), cell(s.right, 1, `${i}r`),
              // Above the divider (z-10), on the panel colour, so the note reads as one block across both sides.
              ...under(s).map((n, k) => <div key={`${i}n${isValidElement(n) ? n.key : k}`} className="relative z-20 col-span-2 bg-panel">{n}</div>),
            ]
          ),
        )}
      </div>
      <div
        className="group absolute inset-y-0 z-10 w-px cursor-col-resize bg-line"
        style={{ left: `${pct}%` }}
        onPointerDown={startDrag}
        onDoubleClick={() => setPct(50)}
        title="Drag to move, double-click to centre"
      >
        <div className="absolute inset-y-0 -left-1.5 -right-1.5 transition group-hover:bg-accent/30" />
      </div>
    </div>
  );
}
