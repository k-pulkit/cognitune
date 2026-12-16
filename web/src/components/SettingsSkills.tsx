import { useFeatures } from "@/lib/features";
import { useState } from "react";
import clsx from "clsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, ChevronDown, ChevronUp } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import type { PathStatus, SkillStatus } from "@core/types";
import { del, put } from "@/lib/api";
import { GUIDE_SKILL, SKILL_HINT_KEY, useSkills } from "@/lib/skills";
import { Button, ErrorNote } from "@/components/ui";

/**
 * The skills that let a coding agent (Claude Code, Codex, Copilot) write into cognitune itself: guides, lenses,
 * review cards. Each installs on its own, and one install writes a copy in each folder those agents read. For you
 * (every project) or, opened from a project, for that project only. Remove moves it to the cognitune archive.
 */
export function AgentSkillsCard({ available }: { available: Record<string, boolean> }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const pid = params.get("project") ?? undefined;
  const skills = useSkills(pid);
  const reviewOn = useFeatures().on("review");
  const [open, setOpen] = useState(() => localStorage.getItem(SKILLS_OPEN_KEY));
  const act = useMutation({
    mutationFn: async ({ list, remove }: { list: SkillStatus[]; remove?: boolean }) => {
      for (const s of list) {
        const path = `/skills/${s.scope}?skill=${s.name}${pid ? `&project=${pid}` : ""}`;
        await (remove ? del<SkillStatus>(path) : put<SkillStatus>(path, {}));
      }
    },
    // Stays open while the reader works in it, though an install would fold it by default.
    onMutate: () => setOpen((o) => o ?? "1"),
    onSuccess: (_r, v) => {
      if (!v.remove && v.list.some((s) => s.name === GUIDE_SKILL)) localStorage.setItem(SKILL_HINT_KEY, "1");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["skills"] }),
  });
  const pathAct = useMutation({
    mutationFn: (remove: boolean) => (remove ? del<PathStatus>("/skills-path") : put<PathStatus>("/skills-path", {})),
    onSettled: () => qc.invalidateQueries({ queryKey: ["skills"] }),
  });
  if (!skills.data) return null;
  const { version } = skills.data;
  // The cards skill feeds Review: listed only when Review is on, or while it is installed (so it can be removed).
  const all = skills.data.skills.filter((s) => s.name !== "cognitune-cards" || reviewOn || s.installed);
  const names = [...new Set(all.map((s) => s.name))];
  const of = (name: string, scope: "user" | "project") => all.find((s) => s.name === name && s.scope === scope);
  const mine = all.filter((s) => s.scope === "user");
  const missing = mine.filter((s) => !s.installed || !s.current);
  const installed = all.filter((s) => s.installed);
  const stale = installed.filter((s) => !s.current);
  // Folded once something is installed, unless the reader opened it; open while there is nothing yet.
  const shown = open ? open === "1" : !installed.length;
  const toggle = () => { const v = shown ? "0" : "1"; localStorage.setItem(SKILLS_OPEN_KEY, v); setOpen(v); };
  const busy = (list: SkillStatus[], remove = false) =>
    act.isPending && !!act.variables.remove === remove && act.variables.list.length === list.length && list.every((s) => act.variables.list.includes(s));
  const short = (name: string) => name.replace(/^cognitune-/, "");
  const summary = stale.length
    ? `${stale.length === 1 ? `The ${short(stale[0].name)} skill is` : `${stale.length} skills are`} out of date (now ${version}).`
    : installed.length
      ? `Your coding agent writes into cognitune: ${[...new Set(installed.map((s) => short(s.name)))].join(", ")}.`
      : "Let your coding agent write guides, lenses and review cards here, with its own reasons.";
  const main = stale.length ? stale : !installed.length ? missing : undefined;
  const cell = (s: SkillStatus | undefined) => !s ? <span className="text-muted">open from a project</span> : (
    <span className="inline-flex flex-wrap items-center gap-2" data-skill={`${s.name}:${s.scope}`} data-skill-status={s.scope}>
      <span className={clsx("h-2 w-2 shrink-0 rounded-full", !s.installed ? "bg-line" : s.current ? "bg-good" : "bg-warn")} />
      <span className={clsx(!s.installed && "text-muted")}>{!s.installed ? "not installed" : s.current ? "installed" : `${s.version ?? "?"} → ${version}`}</span>
      {(!s.installed || !s.current) && <Button size="sm" loading={busy([s])} onClick={() => act.mutate({ list: [s] })}>{s.installed ? "Update" : "Install"}</Button>}
      {s.installed && <Button size="sm" variant="ghost" loading={busy([s], true)} onClick={() => act.mutate({ list: [s], remove: true })}>Remove</Button>}
    </span>
  );
  const agents = [["claude", "Claude Code"], ["codex", "Codex"], ["copilot", "Copilot"]] as const;
  return (
    <div className="card p-5" data-agent-skills>
      <div className="flex items-center gap-3">
        <Bot className="h-5 w-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1 text-sm">{summary}</div>
        {main && main.length > 0 && (
          <Button variant="primary" size="sm" loading={busy(main)} onClick={() => act.mutate({ list: main })}>{stale.length ? "Update" : "Install all for you"}</Button>
        )}
        <Button size="sm" variant="ghost" onClick={toggle} aria-expanded={shown}>
          Details {shown ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown className="ml-1 h-3.5 w-3.5" />}
        </Button>
      </div>
      {shown && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted" data-skill-agents>
            <span>Works with</span>
            {agents.map(([a, name]) => <span key={a} className="inline-flex items-center gap-1.5"><span className="text-ink">{name}</span><Found on={available[a]} /></span>)}
          </div>
          {skills.data.path?.supported && <PathLine p={skills.data.path} busy={pathAct.isPending} onChange={(remove) => pathAct.mutate(remove)} />}
          <table className="mt-3 w-full text-sm" data-skills-matrix>
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 font-medium">Skill</th>
                <th className="py-1.5 font-medium">For you · every project</th>
                <th className="py-1.5 font-medium">This project only</th>
              </tr>
            </thead>
            <tbody>
              {names.map((n) => (
                <tr key={n} className="border-t border-line align-top" data-skill-row={n}>
                  <td className="py-2.5 pr-3">
                    <div className="font-mono text-[13px]">{n}</div>
                    <div className="text-xs text-muted">{all.find((s) => s.name === n)?.what}</div>
                  </td>
                  <td className="py-2.5 pr-3">{cell(of(n, "user"))}</td>
                  <td className="py-2.5">{cell(of(n, "project"))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {missing.length > 0 && installed.length > 0 && (
            <div className="mt-2"><Button size="sm" loading={busy(missing)} onClick={() => act.mutate({ list: missing })}>Install all for you</Button></div>
          )}
          <p className="mt-3 text-xs text-muted">
            Each skill tells the agent what to write and saves it with one command (<span className="font-mono">cognitune guide import</span>,{" "}
            <span className="font-mono">lens import</span>, <span className="font-mono">cards import</span>); cognitune checks every cited line against the code. No model
            call on this side. One install writes it to <span className="font-mono">.claude/skills</span> (Claude Code) and <span className="font-mono">.agents/skills</span>{" "}
            (Codex, Copilot). Remove moves both to the cognitune archive. Also: <span className="font-mono">cognitune skills</span>.
          </p>
        </>
      )}
      {act.error && <div className="mt-3"><ErrorNote error={act.error.message} onClose={() => act.reset()} /></div>}
    </div>
  );
}

const SKILLS_OPEN_KEY = "cognitune.skills-open";

/**
 * Whether an agent can run a plain `cognitune`. A full path outside the agent's folders is refused in a run with
 * no one to approve it (Copilot), so installing a skill puts the launcher's folder on PATH.
 */
function PathLine({ p, busy, onChange }: { p: PathStatus; busy: boolean; onChange: (remove: boolean) => void }) {
  const added = p.files.filter((f) => f.added).map((f) => f.file.replace(/^.*\//, "~/"));
  const tone = p.inPath || added.length ? "bg-good" : "bg-warn";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted" data-skill-path={p.inPath ? "on" : added.length ? "added" : "off"}>
      <span className={clsx("h-2 w-2 shrink-0 rounded-full", tone)} />
      <span>
        <span className="font-mono text-ink">cognitune</span> on PATH:{" "}
        {p.inPath
          ? "yes, agents run it by name"
          : added.length
            ? `added in ${added.join(", ")}; terminals and agents started from now on have it`
            : "not yet (installing a skill adds it), so agents need the full path"}
      </span>
      {added.length > 0
        ? <Button size="sm" variant="ghost" loading={busy} onClick={() => onChange(true)}>Remove from PATH</Button>
        : !p.inPath && <Button size="sm" variant="ghost" loading={busy} onClick={() => onChange(false)}>Add to PATH</Button>}
    </div>
  );
}

function Found({ on }: { on?: boolean }) {
  return <span className={clsx("rounded-full px-1.5 text-[11.5px]", on ? "bg-good/12 text-good" : "bg-raised text-muted")}>{on ? "found" : "not found"}</span>;
}
