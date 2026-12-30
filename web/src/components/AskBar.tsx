import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, GripHorizontal, Maximize2, Sparkles, X } from "lucide-react";
import type { FileContent } from "@core/types";
import { get } from "@/lib/api";
import { onAlt } from "@/lib/altTap";
import { setAnswers, showAnswer, useInCode, type CodeAnswer } from "@/lib/codeAnswers";
import { markPiece, pieceLabel, type CodePiece } from "@/lib/codePiece";
import { cardOf, linkCards, splitCards, type AskCard } from "@/lib/askCards";
import { resolveCited } from "@/lib/lines";
import { langOf } from "@/lib/path";
import { useProject } from "@/lib/project";
import { useProjectFiles } from "@/lib/projectFiles";
import { onOpenAsk, reading } from "@/lib/reading";
import { useDragPlace } from "@/lib/useDragPlace";
import { HelpSession, useHelpState } from "@/lib/helpSession";
import { WhereSwitch } from "./CodeAnswerRow";
import { CodeView } from "./CodeView";
import { type CodeLinks, Markdown } from "./Markdown";
import { ErrorNote, Spinner } from "./ui";

/** Lines of code a card shows; the rest is one click away. */
const SNIPPET = 8;
/** In the code a card goes under its last line, or under its first when the part is longer than this. */
const SHORT = 12;

/**
 * Alt twice: a search bar in the middle of the window for a question about the project. The reading helper's
 * agent answers with short cards that point at code and at each other. Opening a card's code moves the bar to
 * the corner, so the answer stays beside the code; so does a click beside the bar. Only Escape, the X or Alt
 * twice again close it. Code selected before Alt twice is what the question is about, and stays marked. With "In code", the cards sit under their lines instead and
 * the corner keeps only the list of them. For exploring: nothing is saved.
 */
export function AskBar() {
  const { project, rel, openFile, setOpenFile } = useProject();
  const nav = useNavigate();
  const [mode, setMode] = useState<"closed" | "center" | "corner">("closed");
  const [question, setQuestion] = useState("");
  const [inCode, setInCode] = useInCode();
  /** The card last opened, as "turn:card" (cards count from 1). */
  const [active, setActive] = useState("");
  /** The selected code the questions are about. */
  const [piece, setPiece] = useState<CodePiece | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useDragPlace(box, `cognitune.askPlace.${mode === "corner" ? "corner" : "center"}`, mode !== "closed");
  const about = useRef({ openFile, piece });
  about.current = { openFile, piece };
  const [session] = useState(() => new HelpSession(project.id, () => ({ project: true, file: reading.file ?? about.current.openFile ?? undefined, piece: about.current.piece ?? undefined })));
  useEffect(() => () => session.stop(), [session]);
  const h = useHelpState(session);
  const files = useProjectFiles(project.id, mode !== "closed");

  useEffect(() => {
    // A new selection replaces the last one; a bar opened again without one is about the whole project.
    const open = (p: CodePiece | null) => {
      if (mode !== "center") setPiece((old) => p ?? (mode === "corner" ? old : null));
      setMode("center");
    };
    const off = [onAlt({ double: () => (mode === "center" ? setMode("closed") : open(reading.tapped)) }), onOpenAsk(() => open(reading.selected?.() ?? null))];
    return () => off.forEach((f) => f());
  }, [mode]);
  useEffect(() => markPiece("ask", mode === "closed" ? null : piece), [mode, piece]);
  useEffect(() => () => markPiece("ask", null), []);
  useEffect(() => {
    if (mode === "center") input.current?.select();
  }, [mode]);
  useEffect(() => {
    if (mode === "closed") return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      // In the corner, an answer about a name or a picked name closes first, unless the reader is in the bar.
      if (mode === "corner" && !(e.target as HTMLElement).closest?.("[data-ask-bar]") && reading.closeTop?.()) return;
      setMode("closed");
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [mode]);
  // A new question goes to the end of the list: show it.
  useEffect(() => {
    scroll.current?.lastElementChild?.scrollIntoView({ block: "start" });
  }, [h.turns.length]);

  const turns = useMemo(() => h.turns.map((t) => ({ ...t, ...splitCards(t.text) })), [h.turns]);
  const jump = (path: string, line: number) => {
    setMode("corner");
    if (reading.go) return reading.go(path, line);
    setOpenFile(path, line);
    nav(`/p/${project.id}/explore`);
  };
  const resolve = (p: string, near?: string) => resolveCited(p, files, project.root, near);

  // ---- cards in the code: those of the newest question
  const newest = turns.length - 1;
  const cards = turns[newest]?.cards;
  const by = turns[newest]?.by;
  const show = (i: number, n: number) => {
    const c = turns[i]?.cards[n - 1];
    const path = c?.path && resolve(c.path);
    if (!c?.from || !path) return;
    setActive(`${i}:${n}`);
    jump(path, c.from);
    if (inCode && i === newest) showAnswer(`ask:${n}`);
  };
  const latest = useRef(show);
  latest.current = show;
  const drawn = mode !== "closed" && inCode;
  useEffect(() => {
    if (!drawn || !cards) return setAnswers("ask", []);
    const list = cards.flatMap((c, j): CodeAnswer[] => {
      const path = c.path && resolveCited(c.path, files, project.root);
      if (!path || !c.from) return [];
      const n = j + 1;
      const near = (by: number) => { for (let k = n + by; k >= 1 && k <= cards.length; k += by) if (cards[k - 1].from) return k; return 0; };
      const go = (k: number) => latest.current(newest, k);
      const code: CodeLinks = {
        resolve: (p) => resolveCited(p, files, project.root, path), current: path, step: true,
        title: (r) => cards[(cardOf(r.file) ?? 0) - 1]?.title,
        open: (r) => { const k = cardOf(r.file); if (k) go(k); else (reading.go ?? setOpenFile)(r.file, r.from); },
      };
      const arrow = "rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-30";
      return [{ id: `ask:${n}`, file: path, line: c.to! - c.from >= SHORT ? c.from : c.to!, node: (
        <>
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 font-semibold">{c.title}</span>
            <span className="shrink-0 text-[12px] text-muted">{c.to! > c.from ? `lines ${c.from}-${c.to}` : `line ${c.from}`} · {n} of {cards.length}</span>
            <button className={arrow} disabled={!near(-1)} onClick={() => go(near(-1))} aria-label="Previous card"><ChevronLeft className="h-4 w-4" /></button>
            <button className={arrow} disabled={!near(1)} onClick={() => go(near(1))} aria-label="Next card"><ChevronRight className="h-4 w-4" /></button>
          </div>
          {c.text && <Markdown className="name-docs mt-1" code={code}>{linkCards(c.text, cards.length)}</Markdown>}
          {by && <p className="mt-1 text-right text-[11px] text-muted" data-ask-by>{by}</p>}
        </>
      ) }];
    });
    setAnswers("ask", list);
  }, [drawn, cards, by, files, project.root, newest, setOpenFile]);
  useEffect(() => () => setAnswers("ask", []), []);
  // Go to the first card once it is whole, one time per question.
  const went = useRef(-1);
  const firstReady = !!cards?.[0]?.from && (cards.length > 1 || !h.busy) && files.length > 0;
  useEffect(() => {
    if (!drawn || !firstReady || went.current === newest) return;
    went.current = newest;
    latest.current(newest, 1);
  }, [drawn, firstReady, newest]);

  if (mode === "closed") return null;
  const center = mode === "center";
  const submit = () => {
    const q = question.trim();
    if (!q || h.busy) return;
    setQuestion("");
    setActive("");
    if (inCode) setMode("corner");
    void session.ask(q, h.turns[h.turns.length - 1]?.text);
  };

  return createPortal(
    <>
      {center && <div className="fixed inset-0 z-40 bg-black/25" onPointerDown={() => setMode("corner")} data-ask-dim />}
      <div ref={box} style={drag.style} data-ask-bar={mode} role="dialog" aria-label="Ask about this project"
        className={clsx("app-zoom fixed z-50 flex flex-col overflow-hidden rounded-xl border border-line bg-panel text-[13.5px] shadow-2xl",
          center ? "left-1/2 top-[14vh] max-h-[72vh] w-[min(700px,92vw)] -translate-x-1/2" : "bottom-10 right-4 max-h-[56vh] w-[min(340px,80vw)]")}>
        <div {...drag.handle} data-ask-grip title="Drag to move. Double click to put it back." className="flex h-4 shrink-0 cursor-grab touch-none items-center justify-center text-muted hover:bg-raised hover:text-ink active:cursor-grabbing"><GripHorizontal className="h-3.5 w-3.5" /></div>
        <div className={clsx("flex shrink-0 items-center gap-3", center ? "px-4 pb-3 pt-1" : "px-3 pb-2 pt-0.5")}>
          {h.busy ? <Spinner className="h-4 w-4 shrink-0" /> : <Sparkles className="h-4 w-4 shrink-0 text-accent" />}
          <input ref={input} className={clsx("min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted", center ? "text-[17px]" : "text-[13.5px]")} autoFocus={center} maxLength={1000}
            placeholder={piece ? "Ask about the selected code" : h.turns.length ? "Ask more" : "Ask about this project"} value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && submit()} />
          {!center && <button className="text-muted hover:text-ink" onClick={() => setMode("center")} aria-label="Back to the middle" title="Back to the middle (Alt twice)"><Maximize2 className="h-3.5 w-3.5" /></button>}
          <button className="text-muted hover:text-ink" onClick={() => setMode("closed")} aria-label="Close" title="Close (Esc). The answers stay until you leave the project."><X className="h-4 w-4" /></button>
        </div>
        {piece && (
          <div className={clsx("flex shrink-0 items-center gap-1.5 pb-2 text-[12px] text-muted", center ? "px-4" : "px-3")} data-ask-piece>
            <button className="codeline min-w-0 truncate" title="Show the selected code" onClick={() => jump(piece.file, piece.from)}>{piece.file.split("/").pop()} {pieceLabel(piece)}</button>
            <button className="hover:text-ink" onClick={() => setPiece(null)} aria-label="Ask about the whole project instead" title="Ask about the whole project instead"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}
        {(turns.length > 0 || h.error) && (
          <div ref={scroll} className={clsx("min-h-0 flex-1 space-y-4 overflow-auto border-t border-line", center ? "px-4 py-3" : "px-3 py-2")}>
            {turns.map((t, i) => {
              const code: CodeLinks = {
                resolve: (p) => resolve(p),
                title: (r) => { const n = cardOf(r.file); return n ? t.cards[n - 1]?.title : undefined; },
                open: (r) => {
                  const n = cardOf(r.file);
                  if (!n) return jump(r.file, r.from);
                  if (inCode && i === newest) return show(i, n);
                  setActive(`${i}:${n}`);
                  scroll.current?.querySelector(`[data-ask-card="${i}:${n}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                },
              };
              return (
                <div key={i} data-ask-turn={i}>
                  {t.question && <p className="mb-1 font-medium text-accent">{t.question}{t.about && <span className="ml-2 text-[12px] font-normal text-muted">{t.about}</span>}</p>}
                  {t.intro ? <Markdown className="name-docs" code={code}>{linkCards(t.intro, t.cards.length)}</Markdown> : !t.cards.length && h.busy && <p className="text-muted">Looking through the code…</p>}
                  <ol className={clsx("mt-2", inCode && !center ? "space-y-0.5" : "space-y-2")}>
                    {t.cards.map((c, j) => inCode && !center ? (
                      <li key={j} data-ask-card={`${i}:${j + 1}`}>
                        <button className={clsx("flex w-full items-baseline gap-2 rounded px-2 py-1 text-left hover:bg-raised", active === `${i}:${j + 1}` && "bg-accent/12")} title="Show in the code" disabled={!c.from} onClick={() => show(i, j + 1)}>
                          <span className="text-[12px] text-muted">{j + 1}</span><span className="min-w-0 flex-1">{c.title}</span>
                          {c.path && <span className="max-w-[45%] shrink-0 truncate font-mono text-[11.5px] text-muted">{c.path.split("/").pop()}:{c.from}</span>}
                        </button>
                      </li>
                    ) : (
                      <Card key={j} n={j + 1} id={`${i}:${j + 1}`} card={c} code={code} count={t.cards.length} on={active === `${i}:${j + 1}`} snippet={center && !(h.busy && i === turns.length - 1 && j === t.cards.length - 1)}
                        path={c.path && resolve(c.path)} resolve={resolve} rel={rel} onOpen={() => show(i, j + 1)} />
                    ))}
                  </ol>
                  {t.by && <p className="mt-1 text-right text-[11px] text-muted">{t.by}</p>}
                </div>
              );
            })}
            {h.error && <ErrorNote error={h.error} />}
          </div>
        )}
        <div className={clsx("flex shrink-0 items-center gap-3 border-t border-line py-1.5 text-[12px] text-muted", center ? "px-4" : "px-3")}>
          <span className="min-w-0 flex-1">{center && !turns.length ? "Short cards that open the code. Nothing is saved: make a Lens or a Guide to keep an explanation." : "Not saved"}</span>
          <WhereSwitch value={inCode} onChange={setInCode} />
        </div>
      </div>
    </>,
    document.body,
  );
}

function Card({ n, id, card, code, count, on, snippet, path, resolve, rel, onOpen }: {
  n: number; id: string; card: AskCard; code: CodeLinks; count: number; on: boolean; snippet: boolean; path?: string; resolve: (p: string, near?: string) => string | undefined; rel: (p: string) => string; onOpen: () => void;
}) {
  return (
    <li data-ask-card={id} className={clsx("rounded-lg border px-3 py-2", on ? "border-accent/60 bg-accent/8" : "border-line")}>
      <div className="flex items-baseline gap-2">
        <span className="text-[12px] text-muted">{n}</span>
        <span className="min-w-0 flex-1 font-semibold">{card.title}</span>
        {path && card.from && (
          <button className="codeline max-w-[55%] shrink-0 truncate font-mono text-[12px]" title="Open in the code" onClick={onOpen}>{rel(path)}:{card.from}{card.to! > card.from ? `-${card.to}` : ""}</button>
        )}
      </div>
      {card.text && <Markdown className="name-docs mt-1" code={{ ...code, resolve: (p) => resolve(p, path), current: path, step: true }}>{linkCards(card.text, count)}</Markdown>}
      {snippet && path && card.from && <Snippet path={path} from={card.from} to={card.to!} />}
    </li>
  );
}

function Snippet({ path, from, to }: { path: string; from: number; to: number }) {
  const { project } = useProject();
  const q = useQuery({ queryKey: ["file", project.id, path], queryFn: () => get<FileContent>(`/projects/${project.id}/file?path=${encodeURIComponent(path)}`), staleTime: 60_000, retry: false });
  const part = useMemo(() => q.data?.text.split(/\r?\n/).slice(from - 1, Math.min(to, from + SNIPPET - 1)).join("\n"), [q.data, from, to]);
  if (!part?.trim()) return null;
  return <div className="mt-2 overflow-auto rounded border border-line bg-bg" data-ask-snippet><CodeView text={part} lang={langOf(path)} firstLine={from} /></div>;
}
