import { useState } from "react";
import { ListFilter } from "lucide-react";
import type { DiffSpec } from "@core/types";
import { post, useElapsed } from "@/lib/api";
import { shortPath } from "@/lib/path";
import { useProject } from "@/lib/project";
import { Button, ErrorNote, Spinner } from "./ui";

/**
 * "Refine the selection": the model picks the ticked files that matter for the steer, with a reason each.
 * The reader unticks any, then "Use these files" ticks just those. A plain request: nothing is saved.
 */
export function Refine({ files, diff, steer, onUse }: { files: string[]; diff?: DiffSpec; steer: string; onUse: (paths: string[]) => void }) {
  const { project, rel } = useProject();
  const [started, setStarted] = useState<string | null>(null);
  const busy = !!started;
  const elapsed = useElapsed(started);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<{ files: { file: string; why: string }[]; lines: number; steer: string } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const run = async () => {
    setStarted(new Date().toISOString());
    setError(null);
    try {
      const r = await post<{ files: { file: string; why: string }[]; lines: number }>(`/projects/${project.id}/guides/refine`, { files, diff, steer });
      setPick({ ...r, steer });
      setOff(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarted(null);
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
