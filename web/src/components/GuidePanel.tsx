import { useEffect, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, BookOpen, ListFilter, MessagesSquare, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { DiffSpec, GuideNote, GuideRead } from "@core/types";
import { post, useJob } from "@/lib/api";
import { DEPTHS, WEIGHTS, type GuideCtl, type GuideHow, type GuideView } from "@/lib/guide";
import { shortPath } from "@/lib/path";
import { useProject } from "@/lib/project";
import { useGuideCodeLinks, WEIGHT_TONE } from "./GuideNote";
import { Markdown } from "./Markdown";
import { Button, ErrorNote, JobProgress, Segmented, Spinner } from "./ui";

/** The Guide tab: start one, or the brief, legend, file order and map of the one that is showing. */
export function GuidePanel({ view, diff, onSetFiles }: { view: GuideView; diff?: DiffSpec; onSetFiles?: (paths: string[]) => void }) {
  const g = view.ctl;
  const n = g.files.length;
  // "Use these files" changes the selection, which remounts the form: the steer and depth it was refined for come along.
  const [carried, setCarried] = useState<GuideHow | null>(null);
  const where = diff ? "the diff" : "the files";
  return (
    <>
      {g.guide ? (
        <>
          {g.stale && <StaleNotice guide={g.guide} hidden={g.stale.hidden} ctl={g} />}
          <section data-guide-summary>
            <div className="label">What this {diff ? "change" : "code"} does</div>
            <div className="text-[15px] font-semibold leading-snug">{g.guide.title}</div>
            <Brief view={view} guide={g.guide} />
            {g.guide.steer && <Steer text={g.guide.steer} />}
          </section>
          <Legend view={view} />
          <FileOrder view={view} guide={g.guide} />
          <GuideMap view={view} guide={g.guide} />
        </>
      ) : (
        <section>
          <p className="rounded-lg border border-dashed border-line p-3 text-[14px] text-muted">
            {n === 0
              ? "Tick the files you want explained."
              : `The agent reads ${n === 1 ? "this file" : `these ${n} files`} once and writes short notes under the lines that matter, in ${where} itself. Notes that depend on each other are linked.`}
          </p>
        </section>
      )}
      {/* Keyed by guide, or by selection when there is none: "Make again" starts from how the guide on
          screen was written, and another guide or selection resets the form, while a refetch of the same
          guide keeps what the reader typed. */}
      <MakeForm key={g.guide?.id ?? `none:${g.files.join("\n")}`} g={g} diff={diff} carried={carried}
        onSetFiles={onSetFiles && ((paths, how) => { setCarried(how); onSetFiles(paths); })} />
      {/* Make again replaces only a guide for this same code; an older one is replaced by Update. */}
      {g.guide && !g.busy && !g.stale && <p className="-mt-2 text-xs text-muted">Make again replaces this guide.</p>}
      {g.guide && !g.busy && <LensButton guide={g.guide} />}
      {g.error && <ErrorNote error={g.error} onClose={g.clearError} />}
    </>
  );
}

/** "Make a lens" from the guide, or "Open lens" once the guide has one. */
function LensButton({ guide }: { guide: GuideRead }) {
  const { project } = useProject();
  const nav = useNavigate();
  const job = useJob();
  const p = `/p/${project.id}`;
  if (guide.lensId) {
    return (
      <Button variant="secondary" className="w-full" icon={<BookOpen className="h-4 w-4" />} data-guide-lens onClick={() => nav(`${p}/lens/${guide.lensId}`)}>
        Open lens
      </Button>
    );
  }
  return (
    <section>
      {job.busy ? (
        <JobProgress kind="lens" elapsed={job.elapsed} />
      ) : (
        <Button
          variant="secondary" className="w-full" icon={<BookOpen className="h-4 w-4" />} data-guide-lens
          title="A longer lesson on the same code, told what this guide says. Deleting the guide deletes it too."
          onClick={() => void job.run(`/projects/${project.id}/guides/${guide.id}/lens`, {}, (j) => nav(`${p}/lens/${j.resultId}`))}
        >
          Make a lens
        </Button>
      )}
      {job.error && <ErrorNote error={job.error} onClose={job.clearError} />}
    </section>
  );
}

/** Depth, steer and the make button. Starts from the saved guide's depth and steer, if one is showing. */
function MakeForm({ g, diff, carried, onSetFiles }: {
  g: GuideCtl; diff?: DiffSpec; carried: GuideHow | null; onSetFiles?: (paths: string[], how: GuideHow) => void;
}) {
  const [how, setHow] = useState<GuideHow>(carried ?? { steer: g.guide?.steer ?? "", depth: g.guide?.depth ?? "standard" });
  const n = g.files.length;
  if (g.busy) return <JobProgress kind="guide" elapsed={g.elapsed} />;
  return (
    <>
      {/* Not while the lookup runs: a saved guide found then would remount the form over what was typed. */}
      {n > 0 && !g.loading && (
        <>
          <section>
            <div className="label">Depth</div>
            <Segmented value={how.depth} onChange={(depth) => setHow({ ...how, depth })} options={DEPTHS} />
          </section>
          <section>
            <div className="label">Steer it (optional)</div>
            <textarea
              data-guide-steer
              className="input min-h-[52px] resize-y"
              placeholder="e.g. Focus on the error paths. Explain it for someone new to React."
              maxLength={2000}
              value={how.steer}
              onChange={(e) => setHow({ ...how, steer: e.target.value })}
            />
          </section>
          {n > 1 && onSetFiles && <Refine files={g.files} diff={diff} steer={how.steer} onUse={(paths) => onSetFiles(paths, how)} />}
        </>
      )}
      <Button
        variant={g.guide ? "secondary" : "primary"} className="w-full" disabled={n === 0 || g.loading}
        icon={g.guide ? <RefreshCw className="h-4 w-4" /> : <MessagesSquare className="h-4 w-4" />}
        onClick={() => g.make(how)}
      >
        {g.guide ? "Make again" : `Make guide for ${n === 1 ? "this file" : `these ${n} files`}`}
      </Button>
    </>
  );
}

/**
 * "Refine the selection": the model picks the ticked files that matter for the steer, with a reason each.
 * The reader unticks any, then "Use these files" ticks just those. A plain request: nothing is saved.
 */
function Refine({ files, diff, steer, onUse }: { files: string[]; diff?: DiffSpec; steer: string; onUse: (paths: string[]) => void }) {
  const { project, rel } = useProject();
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<{ files: { file: string; why: string }[]; lines: number; steer: string } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!busy) return;
    const t0 = Date.now();
    const t = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);
  const run = async () => {
    setBusy(true);
    setElapsed(0);
    setError(null);
    try {
      const r = await post<{ files: { file: string; why: string }[]; lines: number }>(`/projects/${project.id}/guides/refine`, { files, diff, steer });
      setPick({ ...r, steer });
      setOff(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const keep = pick?.files.filter((x) => !off.has(x.file)) ?? [];
  // A pick is for the steer it was made with: an edited steer drops it.
  if (pick && pick.steer !== steer) setPick(null);
  if (pick && pick.steer === steer) {
    return (
      <section data-guide-refined className="rounded-md border border-line bg-raised/40 p-2.5">
        <div className="label">Picked for your steer: {pick.files.length} of {files.length} files, {pick.lines.toLocaleString()} {diff ? "changed " : ""}lines</div>
        <ul className="mt-1 space-y-1">
          {pick.files.map((x) => (
            <li key={x.file}>
              <label className="flex cursor-pointer items-start gap-2 text-[13px]" title={rel(x.file)}>
                <input type="checkbox" className="mt-0.5" checked={!off.has(x.file)}
                  onChange={() => setOff((o) => { const n = new Set(o); if (n.has(x.file)) n.delete(x.file); else n.add(x.file); return n; })} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[12.5px]">{shortPath(rel(x.file))}</span>
                  <span className="block text-[12px] text-muted">{x.why}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" variant="primary" disabled={!keep.length} data-guide-refine-use onClick={() => { onUse(keep.map((x) => x.file)); setPick(null); }}>
            Use {keep.length === 1 ? "this file" : `these ${keep.length} files`}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPick(null)}>Keep all {files.length}</Button>
        </div>
      </section>
    );
  }
  return (
    <section>
      <Button
        variant="secondary" className="w-full" icon={busy ? <Spinner className="h-4 w-4" /> : <ListFilter className="h-4 w-4" />}
        disabled={busy || !steer.trim()} data-guide-refine
        title={steer.trim() ? "Let the agent pick the ticked files that matter for your steer; you can change the pick" : "Write a steer first: it says what the files are picked for"}
        onClick={() => void run()}
      >
        {busy ? `Picking files for your steer… ${elapsed}s` : `Refine the ${files.length} files for this steer`}
      </Button>
      {error && <ErrorNote error={error} onClose={() => setError(null)} />}
    </section>
  );
}

/** The guide was made for older code: say so, count the hidden notes, offer to make it again. */
function StaleNotice({ guide, hidden, ctl }: { guide: GuideRead; hidden: number; ctl: GuideCtl }) {
  return (
    <section className="rounded-lg border border-warn/50 bg-warn/10 p-3 text-[13px]" data-guide-stale>
      <div className="flex items-center gap-1.5 font-medium text-warn">
        <AlertTriangle className="h-3.5 w-3.5" /> The code changed since this guide was made
      </div>
      <p className="mt-1 text-muted">
        {hidden === 0 ? "Every note's line is still there." : `${hidden} ${hidden === 1 ? "note is" : "notes are"} hidden because ${hidden === 1 ? "its line" : "their lines"} changed.`}
        {" "}Update keeps the notes in files that did not change and asks the agent only about the rest.
      </p>
      <Button
        size="sm" variant="secondary" className="mt-2" icon={<RefreshCw className="h-3.5 w-3.5" />} disabled={ctl.busy}
        title="Keeps the notes in files that did not change; only the changed files go back to the agent."
        onClick={() => ctl.make({ steer: guide.steer ?? "", depth: guide.depth ?? "standard" }, guide.id)}
      >
        Update
      </Button>
    </section>
  );
}

/** The three weights with their meaning and count. A click shows only that weight; a second click shows all. */
function Legend({ view }: { view: GuideView }) {
  return (
    <section data-guide-legend>
      <div className="label">Notes by weight</div>
      <div className="space-y-0.5">
        {WEIGHTS.map((w) => {
          const on = view.only === w.id;
          const count = view.weightCounts[w.id];
          return (
            <button
              key={w.id} data-weight={w.id} aria-pressed={on} disabled={count === 0 && !on}
              className={clsx("flex w-full items-start gap-2 rounded-md px-2 py-1 text-left hover:bg-raised disabled:opacity-50",
                on && "bg-raised ring-1 ring-line", view.only && !on && "opacity-50")}
              title={on ? "Show every note again" : `Show only ${w.label} notes`}
              onClick={() => view.setOnly(on ? null : w.id)}
            >
              <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", WEIGHT_TONE[w.id].dot)} />
              <span className="min-w-0 flex-1">
                <span className={clsx("text-[13px] font-medium", WEIGHT_TONE[w.id].ink)}>{w.label}</span>
                <span className="ml-1.5 text-[12px] text-muted">{w.means}</span>
              </span>
              <span className="shrink-0 text-[12px] tabular-nums text-muted">{count}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The guide's notes in reading order, each once. */
function inRoute(guide: GuideRead): GuideNote[] {
  const byId = new Map(guide.notes.map((x) => [x.id, x]));
  return guide.route.map((id) => byId.get(id)).filter((x): x is GuideNote => !!x);
}

/**
 * The files numbered in the order to review them, each with why it comes there and a dot per note.
 * Ticked files with no notes come last, greyed. A click opens the file at its first note.
 */
function FileOrder({ view, guide }: { view: GuideView; guide: GuideRead }) {
  const { rel } = useProject();
  const route = inRoute(guide);
  const listed = new Set(guide.order.map((o) => o.file));
  const rest = [...new Set(view.ctl.files)].filter((f) => !listed.has(f));
  // On a big selection the model reads the files itself and may skip some: say how many got nothing.
  const noted = new Set(guide.notes.map((n) => n.file));
  const bare = guide.scope.files.filter((f) => !noted.has(f)).length;
  return (
    <section data-guide-files>
      <div className="label">Files in review order</div>
      <ol className="space-y-0.5">
        {guide.order.map((o, i) => {
          const notes = route.filter((x) => x.file === o.file);
          return (
            <li key={o.file}>
              <button
                className="flex w-full items-start gap-2 rounded-md px-2 py-1 text-left hover:bg-raised disabled:cursor-default disabled:opacity-50"
                disabled={!notes.length} title={rel(o.file)} onClick={() => notes[0] && view.jump(notes[0].id)}
              >
                <span className="w-4 shrink-0 text-right text-[12px] tabular-nums text-muted">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[12.5px]">{shortPath(rel(o.file))}</span>
                  {o.why && <span className="block text-[12px] text-muted">{o.why}</span>}
                  {!notes.length && <span className="block text-[12px] text-muted">no notes</span>}
                </span>
                <span className="mt-1 flex shrink-0 flex-wrap justify-end gap-0.5">
                  {notes.map((x) => (
                    <span key={x.id} className={clsx("h-1.5 w-1.5 rounded-full", WEIGHT_TONE[x.weight].dot, view.only && x.weight !== view.only && "opacity-30")} />
                  ))}
                </span>
              </button>
            </li>
          );
        })}
        {rest.map((f) => (
          <li key={f} className="flex items-center gap-2 px-2 py-1 opacity-50" title={`${rel(f)}: no notes`}>
            <span className="w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{shortPath(rel(f))}</span>
            <span className="shrink-0 text-[12px] text-muted">{guide.scope.files.includes(f) ? "no notes" : "not in this guide"}</span>
          </li>
        ))}
      </ol>
      {bare > 0 && (
        <p data-guide-bare className="mt-1 px-2 text-[12px] text-muted">
          {bare} of {guide.scope.files.length} files got no notes.
        </p>
      )}
    </section>
  );
}

/**
 * The map: the notes in reading order. Where a note links to the next one, the link's label says why
 * to go on there. A click goes to the note.
 */
function GuideMap({ view, guide }: { view: GuideView; guide: GuideRead }) {
  const { rel } = useProject();
  const route = inRoute(guide);
  if (route.length < 2) return null;
  return (
    <section data-guide-map>
      <div className="label">Reading order</div>
      <ol>
        {route.map((x, i) => {
          const prev = route[i - 1];
          const why = prev?.links.find((l) => l.to === x.id)?.label;
          return (
            <li key={x.id}>
              {why && <div className="ml-[22px] border-l border-line py-0.5 pl-3 text-[11.5px] italic text-muted">{why}</div>}
              <button
                className={clsx("flex w-full items-start gap-2 rounded-md px-2 py-1 text-left hover:bg-raised", view.only && x.weight !== view.only && "opacity-40")}
                title={`${rel(x.file)}:${x.line}`} onClick={() => view.jump(x.id)} data-map-note={x.id}
              >
                <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", WEIGHT_TONE[x.weight].dot)} />
                <span className="min-w-0 flex-1 text-[13px] leading-snug">{x.title}</span>
                <span className="shrink-0 font-mono text-[11px] text-muted">{shortPath(rel(x.file)).split("/").pop()}:{x.line}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The brief, as markdown: `code`, bold and links render, and a cited file or line is a link (see useGuideCodeLinks). */
function Brief({ view, guide }: { view: GuideView; guide: GuideRead }) {
  const code = useGuideCodeLinks(view);
  return <Markdown className="guide-brief mt-1.5 text-[14px] leading-relaxed text-muted" code={code}>{guide.summary}</Markdown>;
}

/** The steer the guide was made with: two lines, with "Show more" when it is longer. */
function Steer({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 140 || text.includes("\n");
  return (
    <div className="mt-1.5 text-[13px] text-muted" data-guide-steer-shown>
      <p className={clsx("whitespace-pre-wrap break-words", long && !open && "line-clamp-2")}>
        <span className="font-medium">Steer:</span> {text}
      </p>
      {long && (
        <button type="button" className="mt-0.5 text-[12.5px] font-medium text-accent hover:underline" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
