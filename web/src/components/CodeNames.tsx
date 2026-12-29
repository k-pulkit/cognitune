import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronDown, ChevronUp, CornerDownRight, ListTree, Sparkles, X } from "lucide-react";
import type { DiffSpec, NameUse } from "@core/types";
import { setAnswers, useInCode, type CodeAnswer } from "@/lib/codeAnswers";
import { onAlt } from "@/lib/altTap";
import { get, post } from "@/lib/api";
import { isKeyword, keyOf, nameAtPoint, nameSelected, paint, usesIn, wordsIn, type CodeName, type Use } from "@/lib/codeNames";
import { fileUri } from "@/lib/lsp/workspace";
import { langOf } from "@/lib/path";
import { useReader, type Place } from "@/lib/lsp/useReader";
import { useProject } from "@/lib/project";
import { reading } from "@/lib/reading";
import { splitHelp } from "@/lib/helpNotes";
import { useHelper } from "@/lib/useHelper";
import { screenScale } from "@/lib/zoom";
import { WhereSwitch } from "./CodeAnswerRow";
import { CodeIntelChip } from "./CodeIntelChip";
import { CodeView } from "./CodeView";
import { followCode, LineNotes, rowOfLine } from "./LineNotes";
import { Inline, Markdown } from "./Markdown";
import { ErrorNote, Segmented, Spinner } from "./ui";

/** The pointer rests this long on a name before the card opens. */
const REST_MS = 350;
/** A click waits this long: the strip it opens must not slide under the rest of a double or triple click. */
const CLICK_MS = 250;
/** Time to move from the name into its card. */
const LEAVE_MS = 250;

interface Hovered {
  at: CodeName;
  /** The name's box, in window pixels. */
  box: { left: number; top: number; bottom: number };
}

/**
 * Reading help for the code in `root` (Explore's file, or a diff): click or select a name to light up every
 * use, rest on one for its type and docs, Alt for the agent's explanation, and lists of uses across the
 * project. `text` is the open file as it is on disk; null when only an old version is shown, which a
 * language server and the helper cannot answer about. Draws a strip to place under the code, while a name is picked.
 */
export function CodeNames({ root, file, text, diff, onGo }: {
  root: RefObject<HTMLElement>;
  file: string | null | undefined;
  text: string | null | undefined;
  /** Set when the code is a diff: the helper is told what changed. */
  diff?: DiffSpec;
  onGo: (path: string, line: number) => void;
}) {
  const { project } = useProject();
  const { reader, intel } = useReader(file ?? null, text);
  const lines = useMemo(() => (typeof text === "string" ? text.split(/\r?\n/) : null), [text]);
  /** The name is in the current file, at this very place: the server and the helper can be asked. */
  const live = useCallback((n: CodeName | null | undefined) => !!n && n.side === "new" && lines?.[n.line - 1] === n.text, [lines]);

  useEffect(() => {
    reading.file = file ?? null;
    reading.diff = diff ?? null;
    reading.go = onGo;
    return () => {
      reading.file = null;
      reading.diff = null;
      reading.go = null;
    };
  }, [file, diff, onGo]);

  // ---- the picked name and its uses here
  const [picked, setPicked] = useState<{ at: CodeName; file: string } | null>(null);
  const [uses, setUses] = useState<Use[]>([]);
  const [now, setNow] = useState("");
  const [list, setList] = useState<"uses" | "definition" | null>(null);
  const [library, setLibrary] = useState<Place | null>(null);
  const [problem, setProblem] = useState("");
  const pick = useCallback((at: CodeName | null) => {
    setPicked(at && file ? { at, file } : null);
    setNow(at ? keyOf(at) : "");
    setList(null);
    setLibrary(null);
    setProblem("");
  }, [file]);
  // Another file: the pick goes, unless a use in its list led there.
  const went = useRef<string | null>(null);
  useEffect(() => {
    if (went.current !== file) pick(null);
    went.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const name = picked?.at.name;
  // The code is drawn again after a click, a theme change, a note opened: find the uses again each time.
  useEffect(() => {
    const el = root.current;
    if (!el || !name) return setUses([]);
    let frame = 0;
    const find = () => {
      frame = 0;
      setUses(usesIn(el, name));
    };
    find();
    const seen = new MutationObserver(() => { frame ||= requestAnimationFrame(find); });
    seen.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [root, name, file]);
  useEffect(() => paint(uses, now), [uses, now]);
  useEffect(() => () => paint([]), []);

  const step = (by: number) => {
    if (!uses.length) return;
    const i = uses.findIndex((u) => u.key === now);
    const next = uses[(i + by + uses.length) % uses.length];
    setNow(next.key);
    next.ranges[0].startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  // ---- go to definition
  const go = useCallback((path: string, line: number) => {
    went.current = path;
    onGo(path, line);
    if (path === file) went.current = null;
  }, [onGo, file]);
  const inProject = useCallback((path: string) => [project.root, ...project.contexts].some((r) => path.startsWith(`${r}/`)), [project]);
  const define = useCallback(async (at: CodeName) => {
    setProblem("");
    if (!reader || !live(at)) return setProblem(reader ? "Only for the current version of the file" : "Needs a language server");
    try {
      const all = await reader.definition(at.line, at.col);
      const to = all.find((p) => inProject(p.path)) ?? all[0];
      if (!to) return setProblem("No definition found");
      // Already on it: what is left to know is who uses it.
      if (to.path === file && to.line === at.line && to.col === at.col) return setList("uses");
      if (inProject(to.path)) return go(to.path, to.line);
      setLibrary(to);
      setList("definition");
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [reader, live, inProject, go, file]);

  // ---- pointer and keys
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [helping, setHelping] = useState(false);
  const pinned = useRef(false);
  const hide = useCallback(() => {
    setHovered(null);
    setHelping(false);
    pinned.current = false;
  }, []);
  useEffect(hide, [file, hide]);
  const latest = useRef({ pick, define, picked, hovered, live });
  latest.current = { pick, define, picked, hovered, live };
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let leave: ReturnType<typeof setTimeout> | undefined;
    let picking: ReturnType<typeof setTimeout> | undefined;
    let last = { x: 0, y: 0 };
    const open = (x: number, y: number, help: boolean) => {
      const hit = nameAtPoint(el, x, y);
      if (!hit || (isKeyword(hit.found.name) && !help) || !latest.current.live(hit.found)) return false;
      clearTimeout(leave);
      const cur = latest.current.hovered;
      if (!cur || keyOf(cur.at) !== keyOf(hit.found)) {
        const b = [...hit.range.getClientRects()].find((r) => y >= r.top - 2 && y <= r.bottom + 2) ?? hit.range.getBoundingClientRect();
        setHovered({ at: hit.found, box: { left: b.left, top: b.top, bottom: b.bottom } });
        setHelping(help);
        pinned.current = help;
      } else if (help) {
        setHelping(true);
        pinned.current = true;
      }
      return true;
    };
    const later = () => {
      clearTimeout(leave);
      // An open explanation stays until a click elsewhere, Escape, or Alt on another name.
      if (!pinned.current) leave = setTimeout(hide, LEAVE_MS);
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      clearTimeout(rest);
      if (e.buttons || pinned.current || e.pointerType === "touch") return;
      const cur = latest.current.hovered;
      const hit = cur && nameAtPoint(el, e.clientX, e.clientY);
      if (cur && hit && keyOf(hit.found) === keyOf(cur.at)) return clearTimeout(leave);
      if (cur) later();
      rest = setTimeout(() => open(last.x, last.y, false), REST_MS);
    };
    const out = () => {
      clearTimeout(rest);
      last = { x: -1, y: -1 };
      if (latest.current.hovered) later();
    };
    // On the card, to read or scroll it: it stays. Off it, the same short wait as off the name.
    const onCard = (t: EventTarget | null) => t instanceof Node && !!card.current?.contains(t);
    const over = (e: PointerEvent) => { if (onCard(e.target)) clearTimeout(leave); };
    const offCard = (e: PointerEvent) => {
      // A pressed button: dragging the scrollbar, or selecting text in it.
      if (onCard(e.target) && !onCard(e.relatedTarget) && !e.buttons) later();
    };
    const down = (e: PointerEvent) => {
      clearTimeout(picking);
      const t = e.target as HTMLElement;
      if (card.current?.contains(t) || (pinned.current && t.closest("[data-code-answer]"))) return;
      // An explanation and its notes stay while the reader scrolls or works elsewhere; a click in the code ends them.
      if (pinned.current && (!el.contains(t) || (t === el && (e.offsetX >= el.clientWidth || e.offsetY >= el.clientHeight)))) return;
      clearTimeout(rest);
      hide();
    };
    const scroll = (e: Event) => { if (!pinned.current && !onCard(e.target) && !card.current?.matches(":hover")) hide(); };
    const click = (e: MouseEvent) => {
      const { pick, define } = latest.current;
      const target = e.target as HTMLElement;
      if (target.closest("button, a, textarea, input, .guide-note")) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        const chosen = nameSelected(el, sel);
        if (chosen) picking = setTimeout(() => pick(chosen), CLICK_MS);
        return;
      }
      const hit = nameAtPoint(el, e.clientX, e.clientY)?.found;
      const name = hit && !isKeyword(hit.name) ? hit : null;
      if (name && (e.metaKey || e.ctrlKey)) {
        pick(name);
        void define(name);
      } else picking = setTimeout(() => pick(name), CLICK_MS);
    };
    const key = (e: KeyboardEvent) => {
      const { pick, define, picked, hovered } = latest.current;
      if ((e.target as HTMLElement).closest?.("textarea, input, [contenteditable]")) {
        if (e.key === "Escape" && (e.target as HTMLElement).closest("[data-name-help]")) hide();
        return;
      }
      if (e.key === "Escape") {
        if (hovered) hide();
        else if (picked) pick(null);
      } else if (e.key === "F12" && (hovered || picked)) {
        const at = hovered?.at ?? picked!.at;
        e.preventDefault();
        pick(at);
        if (e.shiftKey) setList("uses");
        else void define(at);
      }
    };
    // On the name under the pointer, or the card's own.
    const offAlt = onAlt({
      tap: () => {
        if (open(last.x, last.y, true) || !latest.current.hovered || !card.current?.matches(":hover")) return;
        setHelping(true);
        pinned.current = true;
      },
      double: hide, // the ask bar opens
    });
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", out);
    el.addEventListener("click", click);
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", offCard);
    document.addEventListener("pointerdown", down);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(rest);
      clearTimeout(leave);
      clearTimeout(picking);
      offAlt();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", out);
      el.removeEventListener("click", click);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", offCard);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("keydown", key);
    };
  }, [root, hide]);

  const docs = useQuery({
    queryKey: ["name-docs", project.id, file, text, hovered && keyOf(hovered.at)],
    queryFn: () => reader!.hover(hovered!.at.line, hovered!.at.col),
    enabled: !!hovered && !!reader && !isKeyword(hovered.at.name),
    staleTime: Infinity, gcTime: 60_000, retry: false,
  });

  const i = uses.findIndex((u) => u.key === now);
  const canAsk = live(picked?.at);
  return (
    <>
      {hovered && file && (docs.data || helping) && (
        <NameCard key={keyOf(hovered.at)} root={root} card={card} file={file} lines={lines?.length ?? 0} at={hovered.at} box={hovered.box} docs={docs.data ?? ""}
          helping={helping} onHelp={() => { setHelping(true); pinned.current = true; }} onClose={hide} />
      )}
      {picked && (
        <div className="shrink-0 border-t border-line bg-side text-[13px]" data-name-strip={picked.at.name}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
            <span className="min-w-0 truncate font-mono font-semibold">{picked.at.name}</span>
            <span className="text-muted" data-name-count title="Whole-word matches in the code shown here">{uses.length ? `${i >= 0 ? `${i + 1} of ` : ""}${uses.length} here` : "not in this code"}</span>
            <span className="flex">
              <button className="rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-40" disabled={uses.length < 2} onClick={() => step(-1)} aria-label="Previous use" title="Previous use"><ChevronUp className="h-4 w-4" /></button>
              <button className="rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-40" disabled={uses.length < 2} onClick={() => step(1)} aria-label="Next use" title="Next use"><ChevronDown className="h-4 w-4" /></button>
            </span>
            <StripButton on={list === "uses"} icon={<ListTree className="h-3.5 w-3.5" />} onClick={() => setList(list === "uses" ? null : "uses")} title="Every use in the project (Shift+F12)">Where used</StripButton>
            {reader && canAsk && <StripButton on={list === "definition"} icon={<CornerDownRight className="h-3.5 w-3.5" />} onClick={() => void define(picked.at)} title="Go to the definition (F12, or Ctrl/Cmd+click)">Definition</StripButton>}
            {problem && <span className="text-warn">{problem}</span>}
            <span className="ml-auto flex items-center gap-2">
              {intel?.conn?.state !== "ready" && <CodeIntelChip intel={intel} />}
              <button className="text-muted hover:text-ink" onClick={() => pick(null)} aria-label="Clear the highlight" title="Clear (Escape)"><X className="h-4 w-4" /></button>
            </span>
          </div>
          {list === "uses" && <UsesList key={`${picked.file}:${keyOf(picked.at)}`} picked={picked} reader={canAsk || picked.file !== file ? reader : null} open={file} onGo={go} />}
          {list === "definition" && library && <LibraryPeek at={library} />}
        </div>
      )}
    </>
  );
}

function StripButton({ on, icon, children, ...rest }: { on: boolean; icon: ReactNode; children: ReactNode; onClick: () => void; title: string }) {
  return <button {...rest} className={clsx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-raised", on ? "bg-accent/12 text-accent" : "text-muted hover:text-ink")}>{icon} {children}</button>;
}

/**
 * The card at a name: the language server's docs, then the agent's part. That part is a hint until Alt starts
 * it; then the answer, short notes on nearby lines of the code, and a box for a question.
 */
function NameCard({ root, card, file, lines, at, box: first, docs, helping, onHelp, onClose }: {
  root: RefObject<HTMLElement>; card: RefObject<HTMLDivElement>; file: string; lines: number; at: CodeName; box: Hovered["box"]; docs: string;
  helping: boolean; onHelp: () => void; onClose: () => void;
}) {
  const { project } = useProject();
  const h = useHelper(project.id, useMemo(() => ({ file, name: at.name, line: at.line }), [file, at.name, at.line]));
  const { ask } = h;
  const [inCode] = useInCode();
  const embed = helping && inCode;
  useEffect(() => {
    if (helping) void ask();
  }, [helping, ask]);
  const turns = useMemo(() => h.turns.map((t, i) => ({ ...t, ...splitHelp(t.text, at.line, lines, !h.busy || i < h.turns.length - 1) })), [h.turns, h.busy, at.line, lines]);
  // A later answer may leave notes too: the newest set shows.
  const notes = useMemo(() => [...turns].reverse().find((t) => t.notes.length)?.notes ?? [], [turns]);

  // Above the name, or below it when there is no room; the side stays as the code scrolls.
  const [box, setBox] = useState<Hovered["box"] | null>(first);
  const [place] = useState(() => {
    const scale = screenScale();
    const room = { above: first.top / scale - 12, below: (window.innerHeight - first.bottom) / scale - 12 };
    const above = room.above >= 220 || room.above > room.below;
    return { above, height: Math.min(380, above ? room.above : room.below) };
  });
  useEffect(() => {
    const el = root.current;
    if (!helping || embed || !el) return;
    return followCode(el, () => {
      const b = usesIn(el, at.name).find((u) => u.key === keyOf(at))?.ranges[0].getBoundingClientRect();
      const view = el.getBoundingClientRect();
      setBox(b && b.bottom > view.top && b.top < view.bottom ? { left: b.left, top: b.top, bottom: b.bottom } : null);
    });
  }, [helping, embed, root, at]);
  const scale = screenScale();
  const [left, setLeft] = useState(first.left / scale);
  useLayoutEffect(() => {
    if (box) setLeft(Math.max(8, Math.min(box.left / scale, window.innerWidth / scale - (card.current?.offsetWidth ?? 0) - 8)));
  }, [box, card, scale, helping, docs]);

  // In the code: the explanation under the name's line, each note under its own.
  useEffect(() => {
    if (!embed) return setAnswers("name", []);
    setAnswers("name", [
      { id: "name", file, line: at.line, node: <HelpTurns root={root} h={h} turns={turns} onClose={onClose} /> },
      ...notes.map((n): CodeAnswer => ({ id: `name:${n.line}`, file, line: n.line, node: <span className="flex items-baseline gap-2"><Sparkles className="h-3 w-3 shrink-0 self-center text-accent" /><Inline>{n.text}</Inline></span> })),
    ]);
    // `h` is new each render; what it holds is in `turns`, `busy` and `error`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embed, file, at.line, root, turns, notes, h.busy, h.error, onClose]);
  useEffect(() => () => setAnswers("name", []), []);
  if (embed) return null;

  return (
    <>
      {createPortal(
        <div ref={card} data-name-card className={clsx("app-zoom fixed z-40 w-max max-w-[min(560px,92vw)] overflow-auto overscroll-contain rounded-md border border-line bg-panel px-3 py-2 text-[13px] shadow-soft", !box && "hidden")}
          style={{ left, maxHeight: place.height, ...(place.above ? { bottom: (window.innerHeight - (box ?? first).top) / scale + 4 } : { top: (box ?? first).bottom / scale + 4 }) }}>
          {docs && <Markdown className="name-docs">{docs}</Markdown>}
          <div className={clsx(docs && "mt-2 border-t border-line pt-1.5")}>
            {!helping
              ? <button className="flex w-full items-center gap-1.5 text-left text-[12px] text-muted hover:text-ink" onClick={onHelp} data-name-help-start><Sparkles className="h-3 w-3" /> Press Alt to have your agent explain it</button>
              : <HelpTurns root={root} h={h} turns={turns} onClose={onClose} />}
          </div>
        </div>,
        document.body,
      )}
      <LineNotes root={root} notes={notes} />
    </>
  );
}

type Shown = ReturnType<typeof useHelper>["turns"][number] & ReturnType<typeof splitHelp>;

function HelpTurns({ root, h, turns, onClose }: { root: RefObject<HTMLElement>; h: ReturnType<typeof useHelper>; turns: Shown[]; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [inCode, setInCode] = useInCode();
  const last = turns[turns.length - 1];
  const show = (line: number) => (root.current && rowOfLine(root.current, line))?.scrollIntoView({ block: "center", behavior: "smooth" });
  return (
    <div className={inCode ? "" : "w-[min(480px,86vw)]"} data-name-help>
      {turns.map((t, i) => (
        <div key={i} className={clsx(i > 0 && "mt-2")}>
          {t.question && <p className="text-[12.5px] font-medium text-accent">{t.question}</p>}
          {t.text ? <Markdown className="name-docs">{t.text}</Markdown> : h.busy && <span className="flex items-center gap-1.5 text-muted"><Spinner className="h-3 w-3" /> {i ? "Thinking…" : "Asking your agent…"}</span>}
          {t.notes.length > 0 && !inCode && (
            <ul className="mt-1.5 space-y-0.5 text-[12.5px]" data-name-help-notes>{t.notes.map((n) => (
              <li key={n.line} className="flex gap-2"><button className="codeline shrink-0" title="Show the line" onClick={() => show(n.line)}>line {n.line}</button><Inline>{n.text}</Inline></li>
            ))}</ul>
          )}
        </div>
      ))}
      {h.error && <ErrorNote error={h.error} />}
      {!h.busy && last?.text && (
        <input className="input mt-2 py-1 text-[13px]" placeholder="Ask more about it, then Enter" value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !question.trim()) return;
            void h.ask(question.trim(), last.text);
            setQuestion("");
          }} />
      )}
      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-muted">
        <WhereSwitch value={inCode} onChange={setInCode} />
        <button className="ml-auto hover:text-ink" onClick={onClose}>Close (Esc)</button>
        {last?.by && <span data-name-help-by>{last.by}</span>}
      </div>
    </div>
  );
}

type Found = { uses: NameUse[]; more: boolean };

/** Every use in the project: from the language server when it knows the name, or a whole-word search. */
function UsesList({ picked, reader, open, onGo }: {
  picked: { at: CodeName; file: string }; reader: ReturnType<typeof useReader>["reader"]; open: string | null | undefined; onGo: (path: string, line: number) => void;
}) {
  const { project, rel } = useProject();
  const { at, file } = picked;
  const [how, setHow] = useState<"server" | "text">(reader ? "server" : "text");
  // Kept while the list leads to other files: the server answers about the place first picked.
  const [server] = useState(reader);
  const q = useQuery({
    queryKey: ["name-uses", project.id, how, file, at.name, how === "server" ? keyOf(at) : ""],
    queryFn: async (): Promise<Found> => {
      if (how === "text") return get<Found>(`/projects/${project.id}/uses?${new URLSearchParams({ name: at.name, from: file })}`);
      const places = await server!.references(at.line, at.col);
      return post<Found>(`/projects/${project.id}/uses`, { at: places });
    },
    retry: false, staleTime: 30_000,
  });
  const groups = useMemo(() => {
    const m = new Map<string, NameUse[]>();
    for (const u of q.data?.uses ?? []) m.set(u.path, [...(m.get(u.path) ?? []), u]);
    return [...m].sort(([a], [b]) => Number(b === file) - Number(a === file) || a.localeCompare(b));
  }, [q.data, file]);
  const n = q.data?.uses.length ?? 0;
  return (
    <div className="border-t border-line" data-name-uses={how}>
      <div className="flex items-center gap-2 px-3 py-1 text-[12px] text-muted">
        {q.isFetching ? <Spinner className="h-3 w-3" /> : !q.error && <span>{n}{q.data?.more ? "+" : ""} {n === 1 ? "use" : "uses"} in {groups.length} {groups.length === 1 ? "file" : "files"}</span>}
        {server && <span className="ml-auto"><Segmented value={how} onChange={setHow} options={[
          { value: "server", label: server.label, title: "This very name, as the language server resolves it" },
          { value: "text", label: "Text", title: "Every place the word is written, whatever it refers to" },
        ]} /></span>}
        {!server && <span className="ml-auto">by text: may include other things with the same name</span>}
      </div>
      <div className="max-h-[34vh] overflow-auto pb-1">
        {q.error && <div className="p-2"><ErrorNote error={(q.error as Error).message} /></div>}
        {groups.map(([path, list]) => (
          <div key={path}>
            <div className="sticky top-0 truncate bg-side px-3 py-0.5 font-mono text-[12px] text-muted" title={path}>{rel(path)}{path === open ? " (open)" : ""} · {list.length}</div>
            {list.map((u) => (
              <button key={`${u.line}:${u.col}`} className="flex w-full gap-3 px-3 py-0.5 text-left font-mono text-[12.5px] hover:bg-raised" onClick={() => onGo(path, u.line)}>
                <span className="w-10 shrink-0 text-right text-muted">{u.line}</span>
                <span className="min-w-0 truncate">{marked(u.text, at.name)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function marked(text: string, name: string): ReactNode[] {
  const out: ReactNode[] = [];
  let from = 0;
  for (const i of wordsIn(text, name)) {
    out.push(from ? text.slice(from, i) : text.slice(0, i).trimStart(), <mark key={i} className="rounded-sm bg-accent/25 text-inherit">{name}</mark>);
    from = i + name.length;
  }
  return [...out, from ? text.slice(from) : text.trimStart()];
}

/** A definition outside the project (a library, a stub): a few lines around it, here. */
function LibraryPeek({ at }: { at: Place }) {
  const { project } = useProject();
  const q = useQuery({
    queryKey: ["lsp-file", project.id, at.path],
    queryFn: () => get<{ text: string }>(`/projects/${project.id}/lsp/file?uri=${encodeURIComponent(fileUri(at.path))}`),
    retry: false,
  });
  const first = Math.max(1, at.line - 3);
  const part = useMemo(() => q.data?.text.split(/\r?\n/).slice(first - 1, at.line + 30).join("\n"), [q.data, first, at.line]);
  return (
    <div className="border-t border-line" data-name-library>
      <div className="truncate px-3 py-1 font-mono text-[12px] text-muted" title={at.path}>{at.path.split("/").slice(-3).join("/")}:{at.line} (outside the project)</div>
      <div className="max-h-[34vh] overflow-auto bg-panel">
        {q.isLoading && <div className="p-3"><Spinner /></div>}
        {q.error && <p className="px-3 pb-2 text-muted">This file cannot be shown here.</p>}
        {part !== undefined && <CodeView text={part} lang={langOf(at.path)} firstLine={first} focusLine={at.line} />}
      </div>
    </div>
  );
}
