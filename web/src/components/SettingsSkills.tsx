import { useState } from "react";
import clsx from "clsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, ChevronDown, ChevronUp } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import type { SkillStatus } from "@core/types";
import { del, put } from "@/lib/api";
import { SKILL_HINT_KEY, useSkills } from "@/lib/skills";
import { Button, ErrorNote } from "@/components/ui";

/**
 * The cognitune-guide skill: lets a coding agent (Claude Code, Codex, Copilot) write a guide itself and save it here.
 * One install writes a copy in each folder those agents read. For you (every project) or,
 * opened from a project, for that project only. Remove moves it to the cognitune archive.
 */
export function AgentSkillsCard({ available }: { available: Record<string, boolean> }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const pid = params.get("project") ?? undefined;
  const skills = useSkills(pid);
  const [open, setOpen] = useState(() => localStorage.getItem(SKILLS_OPEN_KEY));
  const act = useMutation({
    mutationFn: ({ s, remove }: { s: SkillStatus; remove?: boolean }) => {
      const path = `/skills/${s.scope}${pid ? `?project=${pid}` : ""}`;
      return remove ? del<SkillStatus>(path) : put<SkillStatus>(path, {});
    },
    // Stays open while the reader works in it, though an install would fold it by default.
    onMutate: () => setOpen((o) => o ?? "1"),
    onSuccess: (_r, v) => {
      if (!v.remove) localStorage.setItem(SKILL_HINT_KEY, "1");
      qc.invalidateQueries({ queryKey: ["skills"] });
    },
  });
  if (!skills.data) return null;
  const { version } = skills.data;
  const user = skills.data.skills.find((s) => s.scope === "user")!;
  const project = skills.data.skills.find((s) => s.scope === "project");
  const any = skills.data.skills.some((s) => s.installed);
  const stale = skills.data.skills.filter((s) => s.installed && !s.current);
  // Folded once something is installed, unless the reader opened it; open while there is nothing yet.
  const shown = open ? open === "1" : !any;
  const toggle = () => { const v = shown ? "0" : "1"; localStorage.setItem(SKILLS_OPEN_KEY, v); setOpen(v); };
  const busy = (s: SkillStatus, remove = false) => act.isPending && act.variables?.s.scope === s.scope && !!act.variables.remove === remove;
  const summary = stale.length
    ? `The guide skill is out of date (${stale[0].version ?? "?"}, now ${version}).`
    : any
      ? `Your coding agent writes guides: installed ${user.installed ? "for you" : "for this project"}.`
      : "Let your coding agent write guides for code it wrote, with its own reasons, and save them here.";
  const main = stale[0] ?? (!any ? user : undefined);
  // One install serves all three agents: the status shows on each agent's row, the buttons once, in the column's head.
  const status = (s: SkillStatus | undefined) => !s ? <span className="text-muted">open from a project</span> : (
    <span className="inline-flex items-center gap-2" data-skill-status={s.scope}>
      <span className={clsx("h-2 w-2 shrink-0 rounded-full", !s.installed ? "bg-line" : s.current ? "bg-good" : "bg-warn")} />
      <span className={clsx(!s.installed && "text-muted")}>{!s.installed ? "not installed" : s.current ? "installed" : `${s.version ?? "?"} → ${version}`}</span>
    </span>
  );
  const actions = (s: SkillStatus | undefined) => s && (
    <span className="-ml-2 inline-flex items-center gap-1" data-skill={s.scope}>
      {(!s.installed || !s.current) && <Button size="sm" loading={busy(s)} onClick={() => act.mutate({ s })}>{s.installed ? "Update" : "Install"}</Button>}
      {s.installed && <Button size="sm" variant="ghost" loading={busy(s, true)} onClick={() => act.mutate({ s, remove: true })}>Remove</Button>}
    </span>
  );
  const agents = [["claude", "Claude Code"], ["codex", "Codex"], ["copilot", "Copilot"]] as const;
  return (
    <div className="card p-5" data-agent-skills>
      <div className="flex items-center gap-3">
        <Bot className="h-5 w-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1 text-sm">{summary}</div>
        {main && <Button variant="primary" size="sm" loading={busy(main)} onClick={() => act.mutate({ s: main })}>{main.installed ? "Update" : "Install for you"}</Button>}
        <Button size="sm" variant="ghost" onClick={toggle} aria-expanded={shown}>
          Details {shown ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown className="ml-1 h-3.5 w-3.5" />}
        </Button>
      </div>
      {shown && (
        <>
          <table className="mt-4 w-full text-sm" data-skills-matrix>
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1.5 font-medium">Agent</th>
                <th className="py-1.5 font-medium">CLI</th>
                <th className="py-1.5 font-medium">For you · every project</th>
                <th className="py-1.5 font-medium">This project only</th>
              </tr>
            </thead>
            <tbody>
              {agents.map(([a, name]) => (
                <tr key={a} className="border-t border-line">
                  <td className="py-2.5 font-medium">{name}</td>
                  <td className="py-2.5"><Found on={available[a]} /></td>
                  <td className="py-2.5">{status(user)}</td>
                  <td className="py-2.5">{status(project)}</td>
                </tr>
              ))}
              <tr className="border-t border-line" data-skill-actions>
                <td className="py-2.5 text-xs text-muted" colSpan={2}>All three agents, one install</td>
                <td className="py-2.5">{actions(user)}</td>
                <td className="py-2.5">{actions(project)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">
            The skill tells the agent how to write notes and saves them with <span className="font-mono">cognitune guide import</span>; cognitune checks each
            note against the code. No model call on this side. One install writes it to <span className="font-mono">.claude/skills</span> (Claude Code)
            and <span className="font-mono">.agents/skills</span> (Codex, Copilot). Remove moves both to the cognitune archive. Also: <span className="font-mono">cognitune skills</span>.
          </p>
        </>
      )}
      {act.error && <div className="mt-3"><ErrorNote error={act.error.message} onClose={() => act.reset()} /></div>}
    </div>
  );
}

const SKILLS_OPEN_KEY = "cognitune.skills-open";

function Found({ on }: { on?: boolean }) {
  return <span className={clsx("rounded-full px-1.5 text-[11.5px]", on ? "bg-good/12 text-good" : "bg-raised text-muted")}>{on ? "found" : "not found"}</span>;
}
