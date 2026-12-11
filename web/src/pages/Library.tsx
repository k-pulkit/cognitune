import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookA, Bug, Compass, MessagesSquare, Target, Download, Footprints, GraduationCap, Hammer, Layers, ListChecks, MessageCircleQuestion, PauseCircle, PlayCircle, Search,
  StickyNote, Trash2, X,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { Card, GlossaryTerm, GuideRead, Hunt, Lens, Misconception, Note, Practice, Quiz, Teachback, Thread, Walk } from "@core/types";
import { del, get, patch, relTime, useJob } from "@/lib/api";
import { useProject } from "@/lib/project";
import { shortPath } from "@/lib/path";
import { CardDialog } from "@/components/CardDialog";
import { GuideTile } from "@/components/GuideTile";
import { ShelvedList } from "@/components/Shelves";
import { Badge, Button, Empty, ErrorNote, JobProgress, Score, Tabs, untilText } from "@/components/ui";

type Tab = "lenses" | "guides" | "quizzes" | "practice" | "teachbacks" | "walks" | "hunts" | "threads" | "cards" | "weak" | "glossary" | "notes";
const TABS: Tab[] = ["lenses", "guides", "quizzes", "practice", "teachbacks", "walks", "hunts", "threads", "cards", "weak", "glossary", "notes"];
const FROM: Record<string, string> = { quiz: "quiz miss", teachback: "teach-back", walk: "walk check", hunt: "bug hunt" };

/** One collection of the project, as the server lists it. */
function useList<T>(pid: string, name: string) {
  return useQuery({ queryKey: [name, pid], queryFn: () => get<T[]>(`/projects/${pid}/${name}`) });
}

/** What an empty tab says: how to make the first one. With a file filter, the title says so instead. */
const EMPTY: Record<Tab, { icon: ReactNode; title: string; text: string }> = {
  lenses: { icon: <Compass className="h-6 w-6" />, title: "No lenses yet", text: "Open Explore, pick files, choose a lens." },
  guides: { icon: <MessagesSquare className="h-6 w-6" />, title: "No guides yet", text: "Tick files in Changes or Explore and pick Guide." },
  quizzes: { icon: <ListChecks className="h-6 w-6" />, title: "No quizzes yet", text: "Quiz yourself from Explore, Changes, or the end of a lens." },
  teachbacks: { icon: <GraduationCap className="h-6 w-6" />, title: "No teach-backs yet", text: "In Explore, pick Teach and explain the code in your own words." },
  walks: { icon: <Footprints className="h-6 w-6" />, title: "No walkthroughs yet", text: "Open a file in Explore and pick Walk." },
  practice: { icon: <Hammer className="h-6 w-6" />, title: "No practice yet", text: "Open a file in Explore and pick Practice." },
  hunts: { icon: <Bug className="h-6 w-6" />, title: "No bug hunts yet", text: "Open a file in Explore and pick Bug hunt." },
  threads: { icon: <MessageCircleQuestion className="h-6 w-6" />, title: "No tutor chats yet", text: "Ask the tutor from Explore or from a missed quiz question." },
  cards: { icon: <Layers className="h-6 w-6" />, title: "No cards yet", text: "Quiz misses become cards on their own. You can also make one from a lens concept or a code line." },
  weak: { icon: <Target className="h-6 w-6" />, title: "No weak spots", text: "Wrong answers in quizzes, teach-backs and walks show up here as the belief behind them." },
  glossary: { icon: <BookA className="h-6 w-6" />, title: "No terms yet", text: "Every lens adds the concepts it explains here." },
  notes: { icon: <StickyNote className="h-6 w-6" />, title: "No notes yet", text: "In Explore, click a line and add a note from the Notes tab." },
};

/** A tile that opens one item: a row of badges and the date, then a title, a text and the files. */
function Tile({ to, onClick, badges, at, title, text, children }: {
  to: string; onClick?: () => void; badges: ReactNode; at: string; title?: ReactNode; text?: string; children?: ReactNode;
}) {
  return (
    <Link to={to} onClick={onClick} className="card block p-4 transition hover:-translate-y-0.5 hover:border-accent/40">
      <div className="flex items-center gap-2">
        {badges}
        <span className="ml-auto text-[12px] text-muted">{relTime(at)}</span>
      </div>
      {title && <div className="mt-2 font-medium leading-snug">{title}</div>}
      {text && <p className="mt-1 line-clamp-2 text-[14px] text-muted">{text}</p>}
      {children}
    </Link>
  );
}

/** Everything made for this project, newest first, plus the glossary and your notes. */
export function LibraryPage() {
  const { project, rel, setOpenFile } = useProject();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get("tab") as Tab) ? params.get("tab") : "lenses") as Tab;
  // ?file=<path>: only what was made for that file (the Library button beside an open file).
  const forFile = params.get("file");
  const setTab = (t: Tab) => setParams(forFile ? { tab: t, file: forFile } : { tab: t }, { replace: true });
  const [q, setQ] = useState("");
  const [card, setCard] = useState<Partial<Card> | null>(null);
  const base = `/projects/${project.id}`;
  const p = `/p/${project.id}`;
  const lenses = useList<Lens>(project.id, "lenses");
  const guides = useList<GuideRead>(project.id, "guides");
  const quizzes = useList<Quiz>(project.id, "quizzes");
  const practice = useList<Practice>(project.id, "practice");
  const teach = useList<Teachback>(project.id, "teachbacks");
  const walks = useList<Walk>(project.id, "walks");
  const hunts = useList<Hunt>(project.id, "hunts");
  const threads = useList<Thread>(project.id, "threads");
  const cards = useList<Card>(project.id, "cards");
  const notes = useList<Note>(project.id, "notes");
  const weak = useList<Misconception>(project.id, "misconceptions");
  const nav = useNavigate();
  const job = useJob();
  const [quizzing, setQuizzing] = useState<string | null>(null);
  const quizWeak = (ids: string[], key: string) => {
    setQuizzing(key);
    job.run(`${base}/quizzes`, { files: [], weak: true, weakIds: ids }, (j) => nav(`${p}/quiz/${j.resultId}`));
  };
  const dismiss = async (id: string) => {
    await del(`${base}/misconceptions/${id}`);
    qc.invalidateQueries({ queryKey: ["misconceptions", project.id] });
    qc.invalidateQueries({ queryKey: ["today", project.id] });
  };
  const glossary =useQuery({ queryKey: ["glossary", project.id], queryFn: () => get<GlossaryTerm[]>(`${base}/glossary`), enabled: tab === "glossary" });

  const only = <T,>(xs: T[] | undefined, files: (x: T) => (string | undefined)[]) => (forFile ? xs?.filter((x) => files(x).includes(forFile)) : xs);
  // A lens made from a guide is shown inside its guide's tile, not on its own.
  const guideIds = new Set((guides.data ?? []).map((g) => g.id));
  const lensById = new Map((lenses.data ?? []).map((l) => [l.id, l]));
  const deleteGuide = async (id: string) => {
    await del(`${base}/guides/${id}`);
    void qc.invalidateQueries({ queryKey: ["guides", project.id] });
    void qc.invalidateQueries({ queryKey: ["lenses", project.id] });
    void qc.invalidateQueries({ queryKey: ["shelves", project.id] });
  };
  const D = {
    // Until the guides have loaded, a lens with a guide is taken as still linked, so it does not flash up here.
    lenses: only(lenses.data?.filter((l) => !l.guideId || (guides.data && !guideIds.has(l.guideId))), (l) => l.files),
    guides: only(guides.data, (g) => g.scope.files),
    quizzes: only(quizzes.data, (x) => x.files),
    practice: only(practice.data, (x) => [x.file, ...(x.files ?? []).map((f) => f.path)]),
    teach: only(teach.data, (t) => t.files),
    walks: only(walks.data, (w) => [w.file]),
    hunts: only(hunts.data, (h) => [h.file]),
    threads: only(threads.data, (t) => t.files),
    cards: only(cards.data, (c) => [c.file]),
    notes: only(notes.data, (n) => [n.file]),
    weak: only(weak.data, (m) => [m.file]),
    glossary: only(glossary.data, (t) => t.files),
  };

  const match = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (...hay: (string | undefined)[]) => {
      const h = hay.join(" ").toLowerCase();
      return words.every((w) => h.includes(w));
    };
  }, [q]);

  const files = (list: string[]) => (
    <div className="mt-2 truncate font-mono text-[12px] text-muted">
      {list.slice(0, 3).map((f) => shortPath(rel(f), 28)).join(" · ")}
      {list.length > 3 && ` +${list.length - 3}`}
    </div>
  );
  const fileName = (f: string) => <div className="mt-2 truncate font-mono text-sm">{rel(f)}</div>;
  const when = (iso: string) => <span className="ml-auto text-[12px] text-muted">{relTime(iso)}</span>;

  /** The tab's list after the file filter (not the search), to tell an empty tab from a search with no hits. */
  const shown = (t: Tab) => ({ ...D, teachbacks: D.teach } as Record<string, unknown[] | undefined>)[t];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line bg-panel px-8 pt-6">
        <div className="mx-auto max-w-[72rem]">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <h1 className="text-xl font-semibold tracking-tight">Library</h1>
            <p className="text-sm text-muted">Everything made in {project.name}.</p>
          </div>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted" />
            <input className="input h-8 pl-8 text-[14px]" placeholder="Search this tab" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <a href={`/api${base}/export`} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-muted hover:bg-raised hover:text-ink" title="Everything for this project as one JSON file">
            <Download className="h-3.5 w-3.5" /> Export all
          </a>
        </div>
        {forFile && (
          <div className="mt-3 flex items-center gap-2 text-[13.5px]">
            <span className="text-muted">Only what was made for</span>
            <span className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-[12.5px]">{rel(forFile)}</span>
            <button className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => setParams({ tab }, { replace: true })}>
              <X className="h-3.5 w-3.5" /> Show everything
            </button>
          </div>
        )}
        {/* 12 tabs: no icons so they fit one row at normal widths; a narrow window wraps rather than scrolls. */}
        <Tabs
          className="-mx-2 mt-3 border-b-0"
          wrap
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "lenses", label: "Lenses", count: D.lenses?.length },
            { value: "guides", label: "Guides", count: D.guides?.length },
            { value: "quizzes", label: "Quizzes", count: D.quizzes?.length },
            { value: "teachbacks", label: "Teach-backs", count: D.teach?.length },
            { value: "walks", label: "Walks", count: D.walks?.length },
            { value: "practice", label: "Practice", count: D.practice?.length },
            { value: "hunts", label: "Bug hunts", count: D.hunts?.length },
            { value: "threads", label: "Tutor", count: D.threads?.length },
            { value: "cards", label: "Cards", count: D.cards?.length },
            { value: "weak", label: "Weak spots", count: D.weak?.length },
            { value: "glossary", label: "Glossary" },
            { value: "notes", label: "Notes", count: D.notes?.length },
          ]}
        />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-8">
        <div className="mx-auto max-w-[72rem]">
        {tab === "weak" && !!D.weak?.length && (
          <div className="mb-4">
            <div className="flex items-center gap-3">
              <p className="flex-1 text-[14px] text-muted">
                Wrong beliefs picked up from your answers. Answer a question on one correctly and it goes away; dismiss one the grader got wrong.
              </p>
              <Button size="sm" variant="primary" icon={<Target className="h-3.5 w-3.5" />} disabled={job.busy} onClick={() => quizWeak(D.weak!.slice(0, 6).map((m) => m.id), "all")}>
                Quiz me on {D.weak.length > 6 ? "the top 6" : "all of them"}
              </Button>
            </div>
            {job.busy && job.job && quizzing === "all" && <div className="mt-3"><JobProgress kind="quiz" elapsed={job.elapsed} /></div>}
            {job.error && <div className="mt-3"><ErrorNote error={job.error} onClose={job.clearError} /></div>}
          </div>
        )}
        {tab === "lenses" && !!D.lenses?.length && (
          <ShelvedList
            kind="lenses"
            items={D.lenses.filter((l) => match(l.title, l.summary, l.kind, l.question, ...l.files))}
            filesOf={(l) => l.files}
            render={(l) => (
              <Tile key={l.id} to={`${p}/lens/${l.id}`} at={l.createdAt} title={l.title} text={l.summary}
                badges={<><Badge tone="accent">{l.kind}</Badge>{l.diff && <Badge tone="warn">change</Badge>}{l.sketch && <Badge>your take first</Badge>}</>}>
                {files(l.files)}
              </Tile>
            )}
          />
        )}
        {tab === "guides" && !!D.guides?.length && (
          <ShelvedList
            kind="guides"
            items={D.guides.filter((g) => match(g.title, g.summary, g.steer, ...g.scope.files, ...g.notes.map((n) => n.title)))}
            filesOf={(g) => g.scope.files}
            render={(g) => <GuideTile key={g.id} guide={g} lens={g.lensId ? lensById.get(g.lensId) : undefined} onDelete={() => deleteGuide(g.id)} />}
          />
        )}
        {tab === "quizzes" && !!D.quizzes?.length && (
          <ShelvedList kind="quizzes" items={D.quizzes.filter((x) => match(x.title, ...x.files))} filesOf={(x) => x.files}
            render={(x) => {
            const best = x.attempts.length ? Math.max(...x.attempts.map((a) => a.score)) : null;
            return (
              <Tile key={x.id} to={`${p}/quiz/${x.id}`} at={x.createdAt} title={x.title}
                badges={<><Badge>{x.questions.length} questions</Badge>{best === null ? <Badge tone="warn">not taken</Badge> : <span className="text-xs text-muted">best <Score score={best} size="sm" /> · {x.attempts.length} tries</span>}</>}>
                {files(x.files)}
              </Tile>
            );
          }} />
        )}
        {tab === "teachbacks" && !!D.teach?.length && (
          <ShelvedList kind="teachbacks" items={D.teach.filter((t) => match(t.text, ...t.files))} filesOf={(t) => t.files}
            render={(t) => (
            <Tile key={t.id} to={`${p}/teach/${t.id}`} at={t.createdAt}
              badges={t.grade && <Badge tone={t.grade.score >= 4 ? "good" : t.grade.score >= 3 ? "warn" : "bad"}>{t.grade.score}/5</Badge>}>
              <p className="mt-2 line-clamp-3 text-[14px]">{t.text}</p>
              {files(t.files)}
            </Tile>
          )} />
        )}
        {tab === "walks" && !!D.walks?.length && (
          <ShelvedList kind="walks" items={D.walks.filter((w) => match(w.file, ...w.blocks.map((b) => b.title)))} filesOf={(w) => [w.file]}
            render={(w) => {
            const done = w.blocks.filter((b) => b.verdict).length;
            return (
              <Tile key={w.id} to={`${p}/walk/${w.id}`} at={w.createdAt} badges={<Badge tone={done === w.blocks.length ? "good" : "warn"}>{done}/{w.blocks.length} checked</Badge>}>
                {fileName(w.file)}
              </Tile>
            );
          }} />
        )}
        {tab === "practice" && !!D.practice?.length && (
          <ShelvedList kind="practice" items={D.practice.filter((x) => match(x.file))} filesOf={(x) => [x.file]}
            render={(x) => {
            const right = x.review?.holes.filter((h) => h.verdict === "right").length;
            return (
              <Tile key={x.id} to={`${p}/practice/${x.id}`} at={x.createdAt}
                badges={<><Badge tone="accent">level {x.level}</Badge><Badge>{x.holes.length} holes</Badge>{x.review ? <Badge tone={right === x.holes.length ? "good" : "warn"}>{right}/{x.holes.length} right</Badge> : <Badge tone="warn">open</Badge>}</>}>
                {fileName(x.file)}
              </Tile>
            );
          }} />
        )}
        {tab === "hunts" && !!D.hunts?.length && (
          <ShelvedList kind="hunts" items={D.hunts.filter((h) => match(h.file))} filesOf={(h) => [h.file]}
            render={(h) => (
            <Tile key={h.id} to={`${p}/hunt/${h.id}`} at={h.createdAt}
              badges={<><Badge tone="bad">{["", "easy", "medium", "hard"][h.level]}</Badge>{h.grade ? <span className="text-xs text-muted"><Score score={h.grade.score} size="sm" /></span> : <Badge tone="warn">open</Badge>}</>}>
              {fileName(h.file)}
            </Tile>
          )} />
        )}
        {tab === "threads" && !!D.threads?.length && (
          <ShelvedList kind="threads" items={D.threads.filter((t) => match(t.title, ...t.messages.map((m) => m.text)))} filesOf={(t) => t.files}
            render={(t) => (
            <Tile key={t.id} to={`${p}/tutor/${t.id}`} at={t.createdAt} badges={<Badge>{t.messages.length} messages</Badge>}
              title={<span className="line-clamp-2">{t.title}</span>}>
              {files(t.files)}
            </Tile>
          )} />
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {tab === "cards" && D.cards?.filter((c) => match(c.front, c.back, c.file)).map((c) => (
            <div key={c.id} className="card group p-4">
              <div className="flex items-center gap-2">
                <Badge tone={c.kind === "miss" ? "bad" : c.kind === "concept" ? "accent" : "muted"}>{c.kind}</Badge>
                {c.suspended ? <Badge>paused</Badge> : <span className="text-[12px] text-muted">due in {untilText(c.fsrs.due)}</span>}
                <span className="ml-auto flex gap-1 opacity-0 transition group-hover:opacity-100">
                  <button className="text-muted hover:text-ink" title={c.suspended ? "Resume" : "Pause"}
                    onClick={async () => { await patch(`${base}/cards/${c.id}`, { suspended: !c.suspended }); qc.invalidateQueries({ queryKey: ["cards", project.id] }); }}>
                    {c.suspended ? <PlayCircle className="h-3.5 w-3.5" /> : <PauseCircle className="h-3.5 w-3.5" />}
                  </button>
                  <button className="text-muted hover:text-bad" title="Archive"
                    onClick={async () => { await del(`${base}/cards/${c.id}`); qc.invalidateQueries({ queryKey: ["cards", project.id] }); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
              <div className="mt-2 text-[14.5px] font-medium leading-snug">{c.front}</div>
              <p className="mt-1 line-clamp-2 text-[14px] text-muted">{c.back}</p>
              {c.file && <div className="mt-2 truncate font-mono text-[12px] text-muted">{rel(c.file)}{c.line ? `:${c.line}` : ""}</div>}
            </div>
          ))}
          {tab === "weak" && D.weak?.filter((m) => match(m.text, m.file)).map((m) => (
            <div key={m.id} className="card flex flex-col p-4">
              <div className="flex items-center gap-2">
                <Badge tone="bad">{FROM[m.from] ?? m.from}</Badge>
                {m.seen > 1 && <Badge tone="warn">seen {m.seen}×</Badge>}
                {when(m.createdAt)}
              </div>
              <p className="mt-2 text-[14.5px] leading-snug">{m.text}</p>
              {m.file && (
                <Link to={`${p}/explore`} onClick={() => setOpenFile(m.file!, m.line)} className="mt-2 truncate font-mono text-[12px] text-muted hover:text-accent">
                  {rel(m.file)}{m.line ? `:${m.line}` : ""}
                </Link>
              )}
              <div className="mt-3 flex items-center gap-2 pt-1">
                <Button size="sm" icon={<Target className="h-3.5 w-3.5" />} disabled={job.busy} onClick={() => quizWeak([m.id], m.id)}>Quiz me on this</Button>
                <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => dismiss(m.id)} title="The grader got this wrong, or it no longer applies">Dismiss</Button>
              </div>
              {job.busy && job.job && quizzing === m.id && <div className="mt-3"><JobProgress kind="quiz" elapsed={job.elapsed} /></div>}
            </div>
          ))}
          {tab === "notes" && D.notes?.filter((n) => match(n.text, n.file)).map((n) => (
            <Tile key={n.id} to={`${p}/explore`} onClick={() => n.file && setOpenFile(n.file, n.line)} at={n.createdAt}
              badges={n.file && <span className="truncate font-mono text-[12px] text-accent">{rel(n.file)}{n.line ? `:${n.line}` : ""}</span>}>
              <p className="mt-2 whitespace-pre-wrap text-[14.5px]">{n.text}</p>
            </Tile>
          ))}
        </div>

        {tab === "glossary" && (
          <div className="divide-y divide-line">
            {D.glossary?.filter((t) => match(t.term, ...t.explains.map((e) => e.text))).map((t) => (
              <div key={t.term} className="group py-3">
                <div className="flex items-center gap-2">
                  <div className="text-[16px] font-semibold">{t.term}</div>
                  <span className="text-[12px] text-muted">{t.files.slice(0, 3).map((f) => shortPath(rel(f), 24)).join(" · ")}</span>
                  <button className="ml-auto text-muted opacity-0 transition hover:text-accent group-hover:opacity-100" title="Make a review card"
                    onClick={() => setCard({ kind: "concept", front: `What is "${t.term}" here, and why does it matter?`, back: t.explains[0]?.text ?? "", file: t.files[0] })}>
                    <Layers className="h-3.5 w-3.5" />
                  </button>
                </div>
                {t.explains.map((e, i) => (
                  <p key={i} className="mt-1 text-[14.5px] text-ink/85">
                    {e.text} <Link to={`${p}/lens/${e.lensId}`} className="text-[12px] text-muted hover:text-accent">({e.lensTitle})</Link>
                  </p>
                ))}
              </div>
            ))}
            {D.glossary?.length === 0 && <Empty icon={EMPTY.glossary.icon} title={forFile ? "Nothing made for this file yet" : EMPTY.glossary.title}>{EMPTY.glossary.text}</Empty>}
          </div>
        )}

        {shown(tab)?.length === 0 && tab !== "glossary" && (
          <Empty icon={EMPTY[tab].icon} title={forFile ? "Nothing made for this file yet" : EMPTY[tab].title}>{EMPTY[tab].text}</Empty>
        )}
        </div>
      </div>
      {card && <CardDialog initial={card} onClose={() => setCard(null)} />}
    </div>
  );
}
