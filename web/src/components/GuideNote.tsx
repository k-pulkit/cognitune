import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ArrowRight, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Focus, MessageCircleQuestion } from "lucide-react";
import { GUIDE_THREAD_MAX, type GuideNote, type GuideWeight } from "@core/types";
import { FLAGS, WEIGHTS, type GuideView } from "@/lib/guide";
import { Button, Segmented } from "./ui";
import { type CodeLinks, Markdown } from "./Markdown";
import { embedded, toEditor } from "@/lib/embed";
import { resolveCited } from "@/lib/lines";
import { useProject } from "@/lib/project";

/** The DOM id of a note, so a link or the map can scroll to it. */
export const noteDomId = (id: string) => `guide-note-${id}`;

/** The colour of each weight: the bar and tint of a note, its label, and a dot or badge elsewhere. */
export const WEIGHT_TONE: Record<GuideWeight, { box: string; ink: string; dot: string; badge: string }> = {
  attention: { box: "bg-warn/10", ink: "text-warn", dot: "bg-warn", badge: "bg-warn/15 text-warn" },
  core: { box: "bg-accent/8", ink: "text-accent", dot: "bg-accent", badge: "bg-accent/12 text-accent" },
  minor: { box: "bg-muted/8", ink: "text-muted", dot: "bg-muted/60", badge: "bg-muted/15 text-muted" },
};

/**
 * Cited files and lines (`app.ts:42`) in a guide's brief and notes, as links. A click goes to the note
 * nearest that line, or opens the file when it has none; a file the guide does not cover opens in the
 * editor inside VS Code, else in Explore. Ctrl/Cmd-click in VS Code always opens the editor.
 */
export function useGuideCodeLinks(view: GuideView): CodeLinks | undefined {
  const { project } = useProject();
  const nav = useNavigate();
  const guide = view.ctl.guide;
  return useMemo<CodeLinks | undefined>(() => guide ? ({
    resolve: (p) => resolveCited(p, guide.scope.files, project.root),
    current: guide.scope.files.length === 1 ? guide.scope.files[0] : undefined,
    open: (ref, e) => {
      if (embedded && (e.ctrlKey || e.metaKey)) return toEditor({ type: "reveal", path: ref.file, line: ref.from });
      // A note on (or right by) the cited line: go to the note. Else the line itself, so the code it means shows.
      const near = guide.notes
        .filter((x) => x.file === ref.file && !x.asked && Math.abs(x.line - ref.from) <= 2)
        .sort((a, b) => Math.abs(a.line - ref.from) - Math.abs(b.line - ref.from))[0];
      if (near) return view.jump(near.id);
      if (guide.scope.files.includes(ref.file)) return view.open(ref.file, ref.from);
      if (embedded) return toEditor({ type: "reveal", path: ref.file, line: ref.from });
      nav(`/p/${project.id}/explore?${new URLSearchParams({ open: ref.file, line: String(ref.from) })}`);
    },
  }) : undefined, [guide, project.root, project.id, view, nav]);
}

/** The guide's code links for the notes drawn inside the code (set by the page, read by each note). */
export const GuideLinks = createContext<CodeLinks | undefined>(undefined);
/** The note last gone to (a jump, ← →, a link): it keeps a glow so it is clear which note you are on. */
export const GuideFocus = createContext<{ id?: string; set?: (id: string) => void }>({});

/** "Fade other notes": while a note is in focus, the others fade back (hover brings one up). Kept per browser. */
const FADE_KEY = "cognitune.guide-fade";
const fadeListeners = new Set<() => void>();
const readFade = () => {
  try {
    return localStorage.getItem(FADE_KEY) === "1";
  } catch {
    return false;
  }
};
let fadeOn = readFade();
export function useFadeOthers(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore((l) => {
    fadeListeners.add(l);
    return () => void fadeListeners.delete(l);
  }, () => fadeOn);
  const set = (v: boolean) => {
    fadeOn = v;
    try {
      localStorage.setItem(FADE_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
    for (const l of fadeListeners) l();
  };
  return [on, set];
}

const LABEL = Object.fromEntries(WEIGHTS.map((w) => [w.id, w])) as Record<GuideWeight, (typeof WEIGHTS)[number]>;

/**
 * One agent note, drawn under its line like a review comment. Folded, it is one row: the weight,
 * the title and the flags. Unfolded, it also shows the text and the links to other notes.
 */
export function GuideNoteRow({ note, folded, flash, onToggle, onJump, onAsk, askBusy }: {
  note: GuideNote; folded: boolean;
  /** Ask a question on this note (the answer joins its thread); no box without it. */
  onAsk?: (question: string) => void;
  askBusy?: boolean;
  /** Set when a jump landed here; a new number for each jump, so the same note can be jumped to again. */
  flash?: number;
  onToggle?: () => void; onJump?: (id: string) => void;
}) {
  const tone = WEIGHT_TONE[note.weight];
  // A bare line in a note means the note's own file.
  const links = useContext(GuideLinks);
  const focus = useContext(GuideFocus);
  const focused = focus.id === note.id;
  const [fade] = useFadeOthers();
  const faded = fade && !!focus.id && !focused;
  const code = useMemo(() => links && { ...links, current: note.file }, [links, note.file]);
  const Mark = folded ? ChevronRight : ChevronDown;
  const box = useRef<HTMLDivElement>(null);
  // Also runs when the row is drawn anew (another file opened, the whole file loaded), so the
  // note is in view however long its rows took to come.
  useEffect(() => {
    if (flash) box.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [flash]);
  return (
    <div
      ref={box}
      id={noteDomId(note.id)}
      data-guide-note={note.id}
      data-weight={note.weight}
      data-folded={folded ? "1" : "0"}
      // A flat tinted card; the weight is the dot and label in the header. The note you are on lifts (.note-focus).
      className={clsx("guide-note my-1 ml-10 mr-4 rounded-lg border border-transparent font-sans text-[12px] leading-snug transition-[box-shadow,background-color,border-color] duration-200", tone.box, focused && "note-focus", flash && "note-flash", faded && "note-faded")}
      data-focused={focused ? "1" : undefined}
      onClickCapture={() => focus.set?.(note.id)}
    >
      <button
        type="button" aria-expanded={!folded} onClick={onToggle}
        title={folded ? "Show this note" : "Fold this note"}
        className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 px-2 py-1 text-left"
      >
        <Mark className={clsx("h-3 w-3 shrink-0", tone.ink)} />
        <span className={clsx("h-[7px] w-[7px] shrink-0 rounded-full", tone.dot)} aria-hidden />
        <span className={clsx("shrink-0 text-[10.5px] font-semibold uppercase tracking-wider", tone.ink)} title={LABEL[note.weight].means}>{LABEL[note.weight].label}</span>
        {/* At least 8rem: in a narrow pane the flags wrap below rather than squeeze the title. */}
        {note.asked && <span data-asked className="shrink-0 rounded-sm bg-accent/12 px-1 text-[10.5px] font-semibold text-accent" title={`You asked: ${note.asked.question}`}>you asked</span>}
        <span className={clsx("min-w-[8rem] flex-1 basis-0 font-medium text-ink", folded && "truncate")}>{note.title}</span>
        {!!note.thread?.length && <span data-thread-count className="shrink-0 text-[11px] text-muted" title="Questions asked on this note">{note.thread.length} {note.thread.length === 1 ? "question" : "questions"}</span>}
        {note.flags.map((f) => (
          <span key={f} data-flag={f} title={FLAGS[f].means} className="shrink-0 rounded-sm border border-line bg-panel px-1 font-mono text-[10.5px] text-muted">{FLAGS[f].label}</span>
        ))}
      </button>
      {!folded && (
        <div className="guide-note-body px-2 pb-1.5 pl-[26px]">
          {note.asked && (
            <p className="mb-1 text-muted"><span className="font-medium">You asked{note.asked.lines ? ` about ${note.asked.lines[0] === note.asked.lines[1] ? `line ${note.asked.lines[0]}` : `lines ${note.asked.lines[0]}-${note.asked.lines[1]}`}` : ""}:</span> {note.asked.question}</p>
          )}
          <Markdown className="guide-note-text" code={code}>{note.text}</Markdown>
          <Links links={note.links} onJump={onJump} />
          <Thread thread={note.thread ?? []} code={code} onJump={onJump} onAsk={onAsk} askBusy={!!askBusy} />
        </div>
      )}
    </div>
  );
}

/**
 * The questions asked on a note. With two or more, the rest can be folded so only the first stays; the
 * ask box shows with the whole thread. A new answer opens the thread, so it is seen.
 */
function Thread({ thread, code, onJump, onAsk, askBusy }: {
  thread: NonNullable<GuideNote["thread"]>; code?: CodeLinks; onJump?: (id: string) => void; onAsk?: (q: string) => void; askBusy: boolean;
}) {
  const [open, setOpen] = useState(true);
  const seen = useRef(thread.length);
  useEffect(() => {
    if (thread.length > seen.current) setOpen(true);
    seen.current = thread.length;
  }, [thread.length]);
  const more = thread.length - 1;
  const shown = open || more < 1 ? thread : thread.slice(0, 1);
  return (
    <>
      {shown.map((r, i) => (
        <div key={i} data-thread-reply className="mt-1.5 border-t border-line/60 pt-1.5">
          <p className="font-medium text-ink">Q: {r.question}</p>
          <Markdown className="guide-note-text" code={code}>{r.answer}</Markdown>
          <Links links={r.links ?? []} onJump={onJump} />
        </div>
      ))}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        {more > 0 && (
          <button type="button" data-thread-toggle className="inline-flex items-center gap-1 text-muted hover:text-accent" onClick={() => setOpen(!open)}>
            {open ? <><ChevronsDownUp className="h-3 w-3" /> Fold the thread</> : <><ChevronsUpDown className="h-3 w-3" /> {more} more {more === 1 ? "answer" : "answers"}, continue the thread</>}
          </button>
        )}
        {onAsk && (open || more < 1) && <AskNote count={thread.length} busy={askBusy} onAsk={onAsk} />}
      </div>
    </>
  );
}

function Links({ links, onJump }: { links: { to: string; label: string }[]; onJump?: (id: string) => void }) {
  if (!links.length || !onJump) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
      {links.map((l) => (
        <button key={l.to} type="button" className="inline-flex items-center gap-1 font-medium text-accent hover:underline" onClick={() => onJump(l.to)}>
          {l.label} <ArrowRight className="h-3 w-3" />
        </button>
      ))}
    </div>
  );
}

/** "Ask about this" under an open note: a link that opens a small box for the question. */
function AskNote({ count, busy, onAsk }: { count: number; busy: boolean; onAsk: (q: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const full = count >= GUIDE_THREAD_MAX;
  const send = () => {
    if (!text.trim() || busy || full) return;
    onAsk(text.trim());
    setText("");
    setOpen(false);
  };
  if (!open) {
    return (
      <button type="button" data-ask-note className="inline-flex items-center gap-1 text-muted enabled:hover:text-accent disabled:opacity-60" disabled={busy || full}
        title={full ? `This note has ${GUIDE_THREAD_MAX} questions; select its lines to ask more` : busy ? "Wait for the current question to be answered" : "Ask a question about this note"}
        onClick={() => setOpen(true)}>
        <MessageCircleQuestion className="h-3 w-3" /> Ask about this
      </button>
    );
  }
  return (
    <div className="w-full">
      <textarea
        data-ask-note-box
        className="input min-h-[52px] resize-y text-[12.5px]"
        placeholder="Your question.  Ctrl+Enter to send, Esc to close."
        value={text} maxLength={1000} autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
          if (e.key === "Escape") setOpen(false);
        }}
      />
      <div className="mt-1 flex items-center gap-2">
        <Button size="sm" variant="primary" disabled={!text.trim() || busy} onClick={send}>Ask</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}

/** The guide's buttons for a file header: fold all, unfold all, and the Notes switch. Nothing without a guide. */
export function GuideControls({ view }: { view: GuideView }) {
  if (!view.ctl.guide) return null;
  const stale = view.ctl.stale;
  const [fade, setFade] = useFadeOthers();
  return (
    <>
      {stale && (
        <span className="text-[12px] text-warn" data-guide-stale-line title="This guide was made for older code. Update it from the Guide tab.">
          Code changed since this guide{stale.hidden > 0 && ` · ${stale.hidden} hidden`}
        </span>
      )}
      {view.shown && (
        <>
          <Button size="sm" variant="ghost" disabled={!view.anyOpen} icon={<ChevronsDownUp className="h-3.5 w-3.5" />} title="Fold all notes" onClick={() => view.folds.setAll(true, view.visible)} />
          <Button size="sm" variant="ghost" className={clsx(fade && "bg-accent/12 text-accent")} aria-pressed={fade} data-fade-notes
            icon={<Focus className="h-3.5 w-3.5" />} title={fade ? "Fading other notes: click to show all at full strength" : "Fade other notes while one is in focus"} onClick={() => setFade(!fade)} />
          <Button size="sm" variant="ghost" disabled={!view.anyFolded} icon={<ChevronsUpDown className="h-3.5 w-3.5" />} title="Unfold all notes" onClick={() => view.folds.setAll(false, view.visible)} />
        </>
      )}
      <Segmented value={view.shown ? "on" : "off"} onChange={(v) => view.setShown(v === "on")} options={[
        { value: "on", label: "Notes", title: "Show the guide's notes under their lines" },
        { value: "off", label: "Off", title: "Hide the notes" },
      ]} />
    </>
  );
}

/** A file's note count for the file tree, coloured by its most important note. */
export function NoteCount({ view, file }: { view: GuideView; file: string }) {
  const c = view.counts.get(file);
  if (!c) return null;
  return <span data-note-count className={clsx("rounded px-1 text-[11px] font-medium", WEIGHT_TONE[c.top].badge)} title="Guide notes in this file">{c.count}</span>;
}
