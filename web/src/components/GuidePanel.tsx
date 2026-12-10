import { MessagesSquare, RefreshCw } from "lucide-react";
import type { DiffSpec } from "@core/types";
import type { GuideCtl } from "@/lib/guide";
import { shortPath } from "@/lib/path";
import { useProject } from "@/lib/project";
import { Button, ErrorNote, JobProgress } from "./ui";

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
      {g.busy ? (
        <JobProgress kind="guide" elapsed={g.elapsed} />
      ) : (
        <Button
          variant={g.guide ? "secondary" : "primary"} className="w-full" disabled={n === 0 || g.loading}
          icon={g.guide ? <RefreshCw className="h-4 w-4" /> : <MessagesSquare className="h-4 w-4" />}
          onClick={g.make}
        >
          {g.guide ? "Make again" : `Make guide for ${n === 1 ? "this file" : `these ${n} files`}`}
        </Button>
      )}
      {g.guide && !g.busy && <p className="-mt-2 text-xs text-muted">Make again replaces this guide.</p>}
      {g.error && <ErrorNote error={g.error} onClose={g.clearError} />}
    </>
  );
}
