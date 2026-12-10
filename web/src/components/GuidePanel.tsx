import { useState } from "react";
import { BookOpen, MessagesSquare, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { DiffSpec, GuideRead } from "@core/types";
import { useJob } from "@/lib/api";
import { DEPTHS, type GuideCtl, type GuideHow } from "@/lib/guide";
import { shortPath } from "@/lib/path";
import { useProject } from "@/lib/project";
import { Button, ErrorNote, JobProgress, Segmented } from "./ui";

/** The Guide tab: start one, or the summary of the one that is showing. */
export function GuidePanel({ guide: g, diff, onJump }: { guide: GuideCtl; diff?: DiffSpec; onJump?: (id: string) => void }) {
  const { rel } = useProject();
  const n = g.files.length;
  const where = diff ? "the diff" : "the files";
  const perFile = new Map<string, number>();
  for (const note of g.guide?.notes ?? []) perFile.set(note.file, (perFile.get(note.file) ?? 0) + 1);
  return (
    <>
      {g.guide ? (
        <section data-guide-summary>
          <div className="label">What this {diff ? "change" : "code"} does</div>
          <div className="text-[15px] font-semibold leading-snug">{g.guide.title}</div>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{g.guide.summary}</p>
          {g.guide.steer && <p className="mt-1.5 text-[13px] text-muted"><span className="font-medium">Steer:</span> {g.guide.steer}</p>}
          <div className="label mt-4">{g.guide.notes.length} notes in {where}</div>
          <div className="space-y-1">
            {[...perFile].map(([file, count]) => {
              const first = g.guide!.route.map((id) => g.guide!.notes.find((x) => x.id === id)).find((x) => x?.file === file);
              return (
                <button key={file} className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-raised" onClick={() => first && onJump?.(first.id)} title={rel(file)}>
                  <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{shortPath(rel(file))}</span>
                  <span className="shrink-0 text-[12px] text-accent">{count} {count === 1 ? "note" : "notes"}</span>
                </button>
              );
            })}
          </div>
        </section>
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
      <MakeForm key={g.guide?.id ?? `none:${g.files.join("\n")}`} g={g} />
      {g.guide && !g.busy && <p className="-mt-2 text-xs text-muted">Make again replaces this guide.</p>}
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
function MakeForm({ g }: { g: GuideCtl }) {
  const [how, setHow] = useState<GuideHow>({ steer: g.guide?.steer ?? "", depth: g.guide?.depth ?? "standard" });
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
