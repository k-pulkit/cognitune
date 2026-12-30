import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { CornerUpLeft, Sparkles, X } from "lucide-react";
import { resolveCited } from "@core/answer/cites";
import { joinNotes, splitHelp, type LineNote } from "@core/answer/notes";
import { setAnswers, showAnswer, useInCode, type CodeAnswer } from "@/lib/codeAnswers";
import { keyOf, usesIn } from "@/lib/codeNames";
import { boxOfPiece } from "@/lib/codePiece";
import { followCode } from "@/lib/codeRows";
import { type HelpSession, type HelpState, useHelpState } from "@/lib/helpSession";
import type { CardAt } from "@/lib/openAnswer";
import { useProject } from "@/lib/project";
import { useProjectFiles } from "@/lib/projectFiles";
import { screenScale } from "@/lib/zoom";
import { WhereSwitch } from "../CodeAnswerRow";
import { LineNotes } from "../LineNotes";
import { type CodeLinks, Inline, Markdown } from "../Markdown";
import { Steps } from "../Steps";
import { ErrorNote, Spinner } from "../ui";

/**
 * The card at a name: the language server's docs, then the agent's part. That part is a hint until Alt starts
 * it; then the answer, short notes on the lines that matter, and a box for a question.
 */
export function NameCard({ root, card, open, at: { at, file, lines, piece, box: first }, session, docs: loaded, onHelp, onClose, onGo }: {
  root: RefObject<HTMLElement>; card: RefObject<HTMLDivElement>;
  /** The file on screen: not the name's own after a link led to another. */
  open: string;
  at: CardAt; session: HelpSession | null; docs: string;
  onHelp: () => void; onClose: () => void; onGo: (path: string, line: number) => void;
}) {
  const { project, rel } = useProject();
  const [docs, setDocs] = useState(loaded);
  if (loaded && loaded !== docs) setDocs(loaded);
  const h = useHelpState(session);
  const helping = !!session;
  const [inCode] = useInCode();
  const embed = helping && inCode;
  const turns = useMemo(() => h.turns.map((t, i) => ({ ...t, ...splitHelp(t.text, piece ? 0 : at.line, lines, !h.busy || i < h.turns.length - 1) })), [h.turns, h.busy, at.line, piece, lines]);
  // `tables.py:53` and "line 53" in an answer open that line; a bare line or this file's own name means this file.
  const files = useProjectFiles(project.id, helping);
  const code = useMemo((): CodeLinks => ({
    resolve: (p) => resolveCited(p, files, project.root, file), current: file, step: true, open: (r) => follow.current(r.file, r.from),
  }), [files, project.root, file]);
  const follow = useRef(onGo);
  follow.current = onGo;
  // Those in a file that is not in the project have no place to go.
  const notes = useMemo(() => joinNotes(turns.map((t) => t.notes.flatMap((n) => {
    const path = n.file && resolveCited(n.file, files, project.root, file);
    return n.file && !path ? [] : [{ ...n, file: path === file ? undefined : path || undefined }];
  }))), [turns, files, project.root, file]);
  const here = useMemo(() => notes.filter((n) => (n.file ?? file) === open), [notes, file, open]);

  // Above the name, or below it when there is no room; the side stays as the code scrolls.
  const [box, setBox] = useState<CardAt["box"]>(first);
  /** The corner of the code, while the name is out of view: how far from the window's right and bottom edges. */
  const [dock, setDock] = useState<{ right: number; bottom: number } | null>(null);
  const [place] = useState(() => {
    const scale = screenScale();
    const room = { above: first.top / scale - 12, below: (window.innerHeight - first.bottom) / scale - 12 };
    const above = room.above >= 220 || room.above > room.below;
    return { above, height: Math.min(380, above ? room.above : room.below) };
  });
  useEffect(() => {
    const el = root.current;
    if (!helping || !el) return;
    return followCode(el, () => {
      const view = el.getBoundingClientRect();
      const seen = (r?: { top: number; bottom: number }) => !!r && r.bottom > view.top && r.top < view.bottom;
      const b = open !== file ? undefined : piece ? boxOfPiece(el, piece) ?? undefined : usesIn(el, at.name).find((u) => u.key === keyOf(at))?.ranges[0].getBoundingClientRect();
      const inView = seen(b) || (embed && seen(el.querySelector('[data-code-answer="name"]')?.getBoundingClientRect()));
      if (seen(b)) setBox((o) => (o.left === b!.left && o.top === b!.top && o.bottom === b!.bottom ? o : { left: b!.left, top: b!.top, bottom: b!.bottom }));
      const to = { right: window.innerWidth - view.right + 16, bottom: window.innerHeight - view.bottom + 12 };
      setDock((o) => (inView ? null : o && o.right === to.right && o.bottom === to.bottom ? o : to));
    });
  }, [helping, embed, root, at, piece, open, file]);
  const scale = screenScale();
  const [left, setLeft] = useState(first.left / scale);
  useLayoutEffect(() => {
    setLeft(Math.max(8, Math.min(box.left / scale, window.innerWidth / scale - (card.current?.offsetWidth ?? 0) - 8)));
  }, [box, card, scale, helping, docs]);

  // The answer, then its notes: the arrows of a note go to the one before and after it.
  const visit = useRef((_: number) => {});
  visit.current = (i) => {
    const n = notes[i - 1];
    follow.current(n?.file ?? file, n?.line ?? piece?.from ?? at.line);
    if (embed) showAnswer(n ? noteId(n) : "name");
  };
  const back = (
    <button className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted hover:text-ink" onClick={() => visit.current(0)} title={`${rel(file)}:${piece?.from ?? at.line}`} data-name-back>
      <CornerUpLeft className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">Back to <span className="font-mono">{at.name}</span>{piece ? (open === file ? "" : `, ${file.split("/").pop()}`) : `, ${open === file ? "" : `${file.split("/").pop()} `}line ${at.line}`}</span>
    </button>
  );

  // In the code: the explanation under the name's line, each note under its own.
  useEffect(() => {
    if (!embed) return setAnswers("name", []);
    setAnswers("name", [
      { id: "name", file, line: at.line, node: <HelpTurns about={piece && at.name} h={h} ask={session!.ask} turns={turns} code={code} onClose={onClose} /> },
      ...notes.map((n, i): CodeAnswer => ({ id: noteId(n), file: n.file ?? file, line: n.line, node: (
        <div className="flex items-start gap-2">
          <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-accent" />
          <span className="min-w-0 flex-1"><Inline code={n.file ? { ...code, current: n.file, resolve: (p) => resolveCited(p, files, project.root, n.file) } : code}>{n.text}</Inline></span>
          <span className="flex shrink-0 items-center gap-1 text-[12px] text-muted">
            {i + 1} of {notes.length}
            <Steps back={i ? "Previous note" : "Back to the answer"} next="Next note" onBack={() => visit.current(i)} onNext={i === notes.length - 1 ? undefined : () => visit.current(i + 2)} />
          </span>
        </div>
      ) })),
    ]);
    // Of `h`, only `busy` and `error` are drawn; its turns are in `turns`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embed, file, files, project.root, at.line, at.name, piece, turns, notes, code, h.busy, h.error, session, onClose]);
  useEffect(() => () => setAnswers("name", []), []);
  if (embed) return dock && createPortal(
    <div ref={card} className="app-zoom fixed z-40 flex max-w-[min(420px,80vw)] items-center gap-3 rounded-md border border-line bg-panel px-3 py-1.5 shadow-soft" style={{ right: dock.right / scale, bottom: dock.bottom / scale }}>
      {back}
      <button className="text-muted hover:text-ink" onClick={onClose} aria-label="Close the answer" title="Close the answer (Esc)"><X className="h-3.5 w-3.5" /></button>
    </div>,
    document.body,
  );

  return (
    <>
      {createPortal(
        <div ref={card} data-name-card className={clsx("app-zoom fixed z-40 w-max max-w-[min(560px,92vw)] overflow-auto overscroll-contain rounded-md border border-line bg-panel px-3 py-2 text-[13px] shadow-soft")} data-docked={dock ? "" : undefined}
          style={dock ? { right: dock.right / scale, bottom: dock.bottom / scale, maxHeight: "50vh" }
            : { left, maxHeight: place.height, ...(place.above ? { bottom: (window.innerHeight - box.top) / scale + 4 } : { top: box.bottom / scale + 4 }) }}>
          {dock && <div className="mb-2 border-b border-line pb-1.5">{back}</div>}
          {docs && !dock && <Markdown className="name-docs">{docs}</Markdown>}
          <div className={clsx(docs && !dock && "mt-2 border-t border-line pt-1.5")}>
            {!helping
              ? <button className="flex w-full items-center gap-1.5 text-left text-[12px] text-muted hover:text-ink" onClick={onHelp} data-name-help-start><Sparkles className="h-3 w-3" /> Press Alt to have your agent explain it</button>
              : <HelpTurns about={piece && at.name} h={h} ask={session!.ask} turns={turns} code={code} onClose={onClose} />}
          </div>
        </div>,
        document.body,
      )}
      <LineNotes root={root} notes={here} />
    </>
  );
}

const noteId = (n: LineNote) => `name:${n.file ? `${n.file}:` : ""}${n.line}`;

type Shown = HelpState["turns"][number] & ReturnType<typeof splitHelp>;

function HelpTurns({ about, h, ask, turns, code, onClose }: { about?: string; h: HelpState; ask: HelpSession["ask"]; turns: Shown[]; code: CodeLinks; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [inCode, setInCode] = useInCode();
  const last = turns[turns.length - 1];
  return (
    <div className={inCode ? "" : "w-[min(480px,86vw)]"} data-name-help>
      {about && <p className="mb-1 text-[12px] text-muted" data-name-help-piece>Selected code, {about}</p>}
      {turns.map((t, i) => (
        <div key={i} className={clsx(i > 0 && "mt-2")}>
          {t.question && <p className="text-[12.5px] font-medium text-accent">{t.question}</p>}
          {t.text ? <Markdown className="name-docs" code={code}>{t.text}</Markdown> : h.busy && <span className="flex items-center gap-1.5 text-muted"><Spinner className="h-3 w-3" /> {i ? "Thinking…" : "Asking your agent…"}</span>}
          {t.notes.length > 0 && !inCode && (
            <ul className="mt-1.5 space-y-0.5 text-[12.5px]" data-name-help-notes>{t.notes.map((n) => ({ ...n, path: n.file ? code.resolve(n.file) : code.current })).filter((n) => n.path).map((n) => (
              <li key={`${n.path}:${n.line}`} className="flex gap-2"><button className="codeline shrink-0" title="Show the line" onClick={(e) => code.open({ file: n.path!, from: n.line, to: n.line }, e)}>{n.path === code.current ? "line " : `${n.path!.split("/").pop()}:`}{n.line}</button><Inline code={code}>{n.text}</Inline></li>
            ))}</ul>
          )}
        </div>
      ))}
      {h.error && <ErrorNote error={h.error} />}
      {!h.busy && last?.text && (
        <input className="input mt-2 py-1 text-[13px]" placeholder="Ask more about it, then Enter" value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !question.trim()) return;
            void ask(question.trim(), last.text);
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
