import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, Download, Keyboard, RotateCcw, TriangleAlert } from "lucide-react";
import { useJob } from "@/lib/api";
import { useProject } from "@/lib/project";
import type { CodeIntel } from "@/lib/lsp/useCodeIntel";
import { Spinner } from "@/components/ui";
import { YamlSchemasButton } from "@/components/YamlSchemas";

const chip = "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px]";

/** In an editor header: is the language server helping, and the one action that fixes it if not. */
export function CodeIntelChip({ intel }: { intel: CodeIntel | null }) {
  const { project } = useProject();
  const qc = useQueryClient();
  const job = useJob();
  if (!intel || intel.server.state === "disabled") return null;
  const { label, server, conn } = intel;

  if (server.state === "installing" || job.busy) {
    return <span className={clsx(chip, "text-muted")}><Spinner className="h-3 w-3" /> Installing {label} support… {job.busy ? `${job.elapsed}s` : ""}</span>;
  }
  if (server.state === "missing") {
    const failed = job.error && <span className={clsx(chip, "text-bad")} title={job.error}><TriangleAlert className="h-3 w-3" /> install failed</span>;
    const how = `Argument hints, docs on hover and go to definition need a ${label} language server. Until then, completions use names from the repo.`;
    if (!server.installable) {
      return <span className={clsx(chip, "text-muted")} title={`${how}\nInstall npm, or set the server's command in Settings.`}>{label}: names only</span>;
    }
    return (
      <>
      {failed}
      <button
        className={clsx(chip, "text-accent hover:bg-accent/10")}
        title={`${how}\nInstalls into cognitune's own folder (~/.cognitune/lsp), about ${server.sizeMb} MB.`}
        onClick={() => job.run(`/projects/${project.id}/lsp/${intel.lang}/install`, {}, () => qc.invalidateQueries({ queryKey: ["lsp", project.id] }))}
      >
        <Download className="h-3 w-3" /> {label} help · {failed ? "Try again" : `Install (${server.sizeMb} MB)`}
      </button>
      </>
    );
  }
  if (!conn || conn.state === "connecting") return <span className={clsx(chip, "text-muted")} title={server.command}><Spinner className="h-3 w-3" /> {label} starting…</span>;
  if (conn.state === "ready") {
    const ok = <span className={clsx(chip, "text-good")} title={`${server.command}\nArgument hints, docs on hover, completions, F12 to go to definition.`}><Check className="h-3 w-3" /> {label}</span>;
    return intel.lang === "yaml" ? <>{ok}<YamlSchemasButton onSaved={intel.restart} /></> : ok;
  }
  return (
    <button className={clsx(chip, "text-warn hover:bg-warn/10")} title={`${conn.reason}\nCompletions use names from the repo meanwhile.`} onClick={intel.restart}>
      <RotateCcw className="h-3 w-3" /> {label} stopped · Restart
    </button>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl+Space", "completions"],
  ["Ctrl+Shift+Space", "argument hints"],
  ["hover a name", "its docs"],
  ["F12", "go to definition"],
  ["Ctrl+/", "comment the line"],
  ["Alt+↑ / Alt+↓", "move the line"],
  ["Ctrl+D", "select the next match"],
  ["Ctrl+F", "find"],
  ["Ctrl+Z / Ctrl+Shift+Z", "undo / redo"],
];

/** The editor's keyboard shortcuts, behind a small button. */
export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button className="rounded p-0.5 text-muted hover:bg-raised hover:text-ink" title="Editor shortcuts" aria-label="Editor shortcuts" onClick={() => setOpen(!open)}>
        <Keyboard className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className="absolute right-0 top-6 z-30 w-[260px] rounded-md border border-line bg-panel p-2 text-[12.5px] shadow-soft">
          {SHORTCUTS.map(([k, what]) => (
            <div key={k} className="flex items-center gap-2 py-0.5">
              <kbd className="shrink-0 rounded border border-line bg-raised px-1 font-mono text-[11px]">{k}</kbd>
              <span className="text-muted">{what}</span>
            </div>
          ))}
          <p className="mt-1 border-t border-line pt-1 text-[11.5px] text-muted">On a Mac, Cmd instead of Ctrl.</p>
        </div>
      )}
    </div>
  );
}
