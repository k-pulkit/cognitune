import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, ChevronDown, ChevronUp, Code2, Cpu, GraduationCap, HardDrive, History, Palette } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import type { AgentInfo, Job, Settings, SkillStatus, StorageItem, StorageUsage } from "@core/types";
import { del, get, post, put, relTime } from "@/lib/api";
import { SKILL_HINT_KEY, useSkills } from "@/lib/skills";
import { Button, ErrorNote, Segmented } from "@/components/ui";
import { useReadingFont, useTheme } from "@/lib/theme";
import { setSize, setZoom, stepZoom, useSizes } from "@/lib/zoom";
import { LANGUAGES } from "@core/lsp/languages";

interface Resp {
  settings: Settings;
  agent: AgentInfo;
  home: string;
}

const PROVIDERS: { id: Settings["agent.mode"]; label: string; text: string }[] = [
  { id: "auto", label: "Auto", text: "Claude Code, then Codex, then Copilot, then API key." },
  { id: "claude", label: "Claude Code CLI", text: "claude -p with read-only tools. Default." },
  { id: "codex", label: "Codex CLI", text: "codex exec in the read-only sandbox." },
  { id: "copilot", label: "GitHub Copilot CLI", text: "copilot -p with only the read tool." },
  { id: "sdk", label: "Anthropic API key", text: "ANTHROPIC_API_KEY from the environment." },
  { id: "fake", label: "Demo", text: "Canned answers, no model." },
];

const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** What cognitune keeps on disk, and a button to apply the limits now. */
function StorageCard() {
  const qc = useQueryClient();
  const u = useQuery({ queryKey: ["storage"], queryFn: () => get<StorageUsage>("/storage") });
  const clean = useMutation({
    mutationFn: () => post<{ removed: number; freedBytes: number; usage: StorageUsage }>("/storage/prune"),
    onSuccess: (r) => qc.setQueryData(["storage"], r.usage),
  });
  if (!u.data) return null;
  const max = Math.max(1, ...u.data.parts.map((x) => x.bytes));
  return (
    <div className="card mt-3 p-5">
      <div className="flex items-center gap-2">
        <HardDrive className="h-4 w-4 text-accent" />
        <div className="text-sm font-semibold">Storage</div>
        <span className="text-sm text-muted">{mb(u.data.totalBytes)}</span>
        <Button size="sm" className="ml-auto shrink-0 whitespace-nowrap" loading={clean.isPending} onClick={() => clean.mutate()}>Clean up now</Button>
      </div>
      <div className="mt-0.5 break-all font-mono text-[12px] text-muted">{u.data.home}</div>
      <p className="mt-1 text-xs text-muted">
        Plain JSON files, one per item. Archived items and forgotten projects are removed after the keep time below, the reply cache keeps
        to its size, and long lists (quiz attempts, card history, tutor chats, jobs) are capped. Cleanup runs at start and every 6 hours.
      </p>
      <div className="mt-3 space-y-1.5">
        {u.data.parts.map((x) => (
          <div key={x.name} className="flex items-center gap-3 text-xs">
            <span className="w-32 shrink-0 capitalize text-muted">{x.name}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent/60" style={{ width: `${(x.bytes / max) * 100}%` }} /></div>
            <span className="w-28 shrink-0 text-right tabular-nums text-muted">{mb(x.bytes)} · {x.files} file{x.files === 1 ? "" : "s"}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 text-[12px] text-muted">
        {clean.data ? `Removed ${clean.data.removed} item${clean.data.removed === 1 ? "" : "s"}, freed ${mb(clean.data.freedBytes)}.` : u.data.lastPrune ? `Last cleanup ${relTime(u.data.lastPrune.at)}: removed ${u.data.lastPrune.removed}.` : ""}
      </div>
      <StorageItems />
    </div>
  );
}

/** Tick single items (a lens, a quiz, one cached reply, a forgotten project) and remove only those. */
function StorageItems() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["storage-items"], queryFn: () => get<StorageItem[]>("/storage/items") });
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [group, setGroup] = useState("all");
  const [confirm, setConfirm] = useState(false);
  const gone = useMutation({
    mutationFn: () => post<{ removed: number; freedBytes: number; usage: StorageUsage }>("/storage/remove", { ids: [...picked] }),
    onSuccess: (r) => {
      qc.setQueryData(["storage"], r.usage);
      qc.invalidateQueries({ queryKey: ["storage-items"] });
      qc.invalidateQueries();
      setPicked(new Set());
      setConfirm(false);
    },
  });
  const all = list.data ?? [];
  const groups = [...new Set(all.map((x) => x.group))].sort();
  const shown = group === "all" ? all : all.filter((x) => x.group === group);
  const pickedBytes = all.filter((x) => picked.has(x.id)).reduce((n, x) => n + x.bytes, 0);
  const allShown = shown.length > 0 && shown.every((x) => picked.has(x.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleShown = () => setPicked((s) => {
    const n = new Set(s);
    for (const x of shown) allShown ? n.delete(x.id) : n.add(x.id);
    return n;
  });
  return (
    <div className="mt-4 border-t border-line pt-4">
      <button className="text-sm font-medium text-accent hover:underline" onClick={() => setOpen(!open)}>
        {open ? "Hide the list" : `Choose what to remove (${all.length} items)`}
      </button>
      {open && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <select className="input h-8 w-auto py-0 text-xs" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="all">All kinds</option>
              {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={allShown} onChange={toggleShown} /> Select all shown
            </label>
            <span className="ml-auto text-xs text-muted">{picked.size} selected · {mb(pickedBytes)}</span>
            {confirm ? (
              <>
                <span className="text-xs text-bad">This cannot be undone.</span>
                <Button size="sm" onClick={() => setConfirm(false)}>Cancel</Button>
                <Button size="sm" variant="danger" loading={gone.isPending} onClick={() => gone.mutate()}>Remove {picked.size}</Button>
              </>
            ) : (
              <Button size="sm" variant="danger" disabled={!picked.size} onClick={() => setConfirm(true)}>Remove selected</Button>
            )}
          </div>
          <ul className="mt-3 max-h-[26rem] divide-y divide-line/60 overflow-auto rounded-lg border border-line">
            {shown.map((x) => (
              <li key={x.id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm hover:bg-raised">
                  <input type="checkbox" className="mt-1" checked={picked.has(x.id)} onChange={() => toggle(x.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{x.label}</span>
                    <span className="block text-[12px] text-muted">{x.group}{x.project ? ` · ${x.project}` : ""} · {relTime(x.at)}</span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{mb(x.bytes)}</span>
                </label>
              </li>
            ))}
            {!shown.length && <li className="px-3 py-6 text-center text-sm text-muted">Nothing here.</li>}
          </ul>
          {gone.error && <ErrorNote error={(gone.error as Error).message} />}
        </div>
      )}
    </div>
  );
}

/**
 * The cognitune-guide skill: lets Claude Code write a guide itself and save it here. For you (every project) or,
 * opened from a project, for that project only. Remove moves it to the cognitune archive.
 */
function AgentSkillsCard({ available }: { available: Record<string, boolean> }) {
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
    ? `Claude Code: the skill is out of date (${stale[0].version ?? "?"}, now ${version}).`
    : any
      ? `Claude Code writes guides: installed ${user.installed ? "for you" : "for this project"}.`
      : "Let Claude Code write guides for code it wrote, with its own reasons, and save them here.";
  const main = stale[0] ?? (!any ? user : undefined);
  const cell = (s: SkillStatus | undefined) => !s ? <span className="text-muted">open from a project</span> : (
    <span className="inline-flex items-center gap-2" data-skill={s.scope}>
      <span className={clsx("h-2 w-2 shrink-0 rounded-full", !s.installed ? "bg-line" : s.current ? "bg-good" : "bg-warn")} />
      <span className={clsx(!s.installed && "text-muted")}>{!s.installed ? "not installed" : s.current ? "installed" : `${s.version ?? "?"} → ${version}`}</span>
      {(!s.installed || !s.current) && <Button size="sm" loading={busy(s)} onClick={() => act.mutate({ s })}>{s.installed ? "Update" : "Install"}</Button>}
      {s.installed && <Button size="sm" variant="ghost" loading={busy(s, true)} onClick={() => act.mutate({ s, remove: true })}>Remove</Button>}
    </span>
  );
  const others = (["codex", "copilot"] as const).filter((a) => available[a]);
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
              <tr className="border-t border-line">
                <td className="py-2.5 font-medium">Claude Code</td>
                <td className="py-2.5"><Found on={available.claude} /></td>
                <td className="py-2.5">{cell(user)}</td>
                <td className="py-2.5">{cell(project)}</td>
              </tr>
              {others.map((a) => (
                <tr key={a} className="border-t border-line text-muted">
                  <td className="py-2.5 font-medium text-ink">{a === "codex" ? "Codex" : "Copilot"}</td>
                  <td className="py-2.5"><Found on /></td>
                  <td className="py-2.5" colSpan={2}>No skill for this agent yet</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">
            The skill tells the agent how to write notes and saves them with <span className="font-mono">cognitune guide import</span>; cognitune checks each
            note against the code. No model call on this side. Remove moves it to the cognitune archive. Also: <span className="font-mono">cognitune skills</span>.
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

function JobsCard() {
  const jobs = useQuery({ queryKey: ["jobs"], queryFn: () => get<Job[]>("/jobs") });
  const list = (jobs.data ?? []).slice(0, 12);
  if (!list.length) return <p className="text-sm text-muted">No model calls yet.</p>;
  const secs = (j: Job) => (j.endedAt ? Math.round((Date.parse(j.endedAt) - Date.parse(j.startedAt)) / 1000) : null);
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 text-sm font-semibold"><History className="h-4 w-4 text-accent" /> Recent model calls</div>
      <table className="mt-3 w-full text-xs">
        <tbody>
          {list.map((j) => (
            <tr key={j.id} className="border-b border-line/60 last:border-0">
              <td className="py-1.5 pr-3 font-medium">{j.kind}</td>
              <td className={clsx("py-1.5 pr-3", j.status === "failed" ? "text-bad" : j.status === "running" ? "text-accent" : "text-good")}>{j.status}</td>
              <td className="py-1.5 pr-3 tabular-nums text-muted">{secs(j) !== null ? `${secs(j)} s` : ""}</td>
              <td className="max-w-[320px] truncate py-1.5 pr-3 text-muted" title={j.error}>{j.error ?? ""}</td>
              <td className="py-1.5 text-right text-muted">{relTime(j.startedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A size with minus, the value, plus and a way back to the default. */
function Stepper({ name, text, step, reset }: { name: string; text: string; step: (dir: 1 | -1) => void; reset?: () => void }) {
  return (
    <div className="flex items-center gap-2" data-size={name}>
      <Button size="sm" aria-label={`${name} smaller`} onClick={() => step(-1)}>−</Button>
      <span className="w-14 text-center text-sm tabular-nums">{text}</span>
      <Button size="sm" aria-label={`${name} larger`} onClick={() => step(1)}>+</Button>
      {reset && <Button size="sm" variant="ghost" onClick={reset}>Reset</Button>}
    </div>
  );
}

/** Applied at once and kept in this browser, like the theme. */
function TextSizes() {
  const s = useSizes();
  return (
    <>
      <Field label="Interface size" hint="Everything at once, like Ctrl+= and Ctrl+-.">
        <Stepper name="Interface" text={`${Math.round(s.zoom * 100)}%`} step={stepZoom} reset={s.zoom !== 1 ? () => setZoom(1) : undefined} />
      </Field>
      <Field label="Code size" hint="Files, diffs and editors, in pixels at 100%. In VS Code it starts at your editor's font size.">
        <Stepper name="Code" text={`${s.code}px`} step={(d) => setSize("code", s.code + d * 0.5)} reset={s.own.code ? () => setSize("code", null) : undefined} />
      </Field>
      <Field label="Notes and reading size" hint="Guide note cards, lessons, feedback and tutor replies.">
        <Stepper name="Notes" text={`${s.notes}px`} step={(d) => setSize("notes", s.notes + d * 0.5)} reset={s.own.notes ? () => setSize("notes", null) : undefined} />
      </Field>
    </>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
}

/** The page's sections, in order: the bookmarks on the left and the headings. */
const SECTIONS = [
  { id: "model", label: "Model", icon: Cpu },
  { id: "skills", label: "Agent skills", icon: Bot },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "learning", label: "Quizzes and review", icon: GraduationCap },
  { id: "code", label: "Code help", icon: Code2 },
  { id: "storage", label: "Storage", icon: HardDrive },
  { id: "activity", label: "Recent model calls", icon: History },
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number]["id"]; children: React.ReactNode }) {
  const label = SECTIONS.find((x) => x.id === id)!.label;
  return (
    <section id={`settings-${id}`} data-settings-section={id} className="mt-10 scroll-mt-6">
      <h2 className="mb-3 text-[15px] font-semibold">{label}</h2>
      {children}
    </section>
  );
}

/** Bookmarks: jump to a section; the one in view is marked. Hidden on narrow windows, where the page is short to scroll. */
function SectionNav({ scroller }: { scroller: React.RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    // The section nearest the top of the page is the one being read.
    const onScroll = () => {
      const top = root.getBoundingClientRect().top + 80;
      let current: string = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(`settings-${s.id}`);
        if (el && el.getBoundingClientRect().top <= top) current = s.id;
      }
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) current = SECTIONS[SECTIONS.length - 1].id;
      setAt(current);
    };
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, [scroller]);
  return (
    <nav aria-label="Settings sections" className="sticky top-10 hidden h-fit w-44 shrink-0 lg:block" data-settings-nav>
      {SECTIONS.map(({ id, label, icon: Icon }) => (
        <button key={id} aria-current={at === id ? "true" : undefined}
          onClick={() => document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className={clsx("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition",
            at === id ? "bg-accent/10 font-medium text-ink" : "text-muted hover:bg-raised hover:text-ink")}>
          <Icon className={clsx("h-4 w-4 shrink-0", at === id ? "text-accent" : "")} /> {label}
        </button>
      ))}
    </nav>
  );
}

export function SettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => get<Resp>("/settings") });
  const [draft, setDraft] = useState<Settings | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { pref, setPref } = useTheme();
  const { font, setFont } = useReadingFont();
  useEffect(() => {
    if (q.data && !draft) setDraft(q.data.settings);
  }, [q.data, draft]);
  const save = useMutation({
    mutationFn: (s: Settings) => put<Resp>("/settings", s),
    onSuccess: (r) => {
      qc.setQueryData(["settings"], r);
      qc.invalidateQueries({ queryKey: ["health"] });
      qc.invalidateQueries({ queryKey: ["lsp"] }); // language servers turned on or off, or a new command
      setDraft(r.settings);
    },
  });
  if (!q.data || !draft) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });
  const dirty = JSON.stringify(draft) !== JSON.stringify(q.data.settings);
  const agent = save.data?.agent ?? q.data.agent;

  return (
    <div ref={scroller} className="h-full overflow-auto">
      <div className="mx-auto flex max-w-6xl gap-10 px-8 py-10">
        <SectionNav scroller={scroller} />
        <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted">
          Saved in <span className="font-mono">{q.data.home}/settings.json</span>
        </p>

        <Section id="model">
          <div className={clsx("card mb-3 flex items-start gap-3 p-4", agent.ready ? "border-good/30" : "border-bad/30")}>
            <div className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-lg", agent.ready ? "bg-good/12 text-good" : "bg-bad/12 text-bad")}>
              <Cpu className="h-[18px] w-[18px]" />
            </div>
            <div>
              <div className="text-sm font-semibold">{agent.ready ? `Model ready: ${agent.name}` : "No model available"}</div>
              <div className="text-sm text-muted">{agent.detail}</div>
            </div>
          </div>
          <div className="card divide-y divide-line px-5">
            <Field label="Model access" hint="CLIs use their own saved login, so cognitune never needs or stores a key. Auto picks the first one found.">
              <div className="grid gap-2 sm:grid-cols-2">
                {PROVIDERS.map((p) => {
                  const found = agent.available?.[p.id];
                  const on = draft["agent.mode"] === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => set("agent.mode", p.id)}
                      className={clsx(
                        "rounded-lg border px-3 py-2 text-left transition",
                        on ? "border-accent/60 bg-accent/8 ring-1 ring-accent/30" : "border-line hover:bg-raised",
                      )}
                    >
                      <div className="flex items-center gap-2 text-sm font-medium">
                        {p.label}
                        {p.id !== "auto" && p.id !== "fake" && (
                          <span className={clsx("ml-auto shrink-0 whitespace-nowrap rounded-full px-1.5 text-[11.5px]", found ? "bg-good/12 text-good" : "bg-raised text-muted")}>
                            {found ? "found" : "not found"}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted">{p.text}</div>
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="Claude" hint="Command and model for the Claude Code CLI (model also used by the API key mode).">
              <div className="flex gap-2">
                <input className="input w-36 font-mono" value={draft["agent.claudeCommand"]} onChange={(e) => set("agent.claudeCommand", e.target.value)} />
                <input className="input font-mono" placeholder="CLI default" value={draft["agent.model"]} onChange={(e) => set("agent.model", e.target.value)} />
              </div>
            </Field>
            <Field label="Planning model" hint="Plans every lens, quiz, walk, practice, bug hunt and path first (outline, steps, what each must cover). The model above then writes from that plan, in parts. Works with the Claude CLI and the API key; empty = the writer plans too.">
              <input className="input font-mono" placeholder="same as the writer" value={draft["agent.planModel"]} onChange={(e) => set("agent.planModel", e.target.value)} />
            </Field>
            <Field label="Plan first" hint="On: plan, then write in parts (slower, much better). Off: one model call per item.">
              <Segmented value={draft["generate.plan"] ? "on" : "off"} onChange={(v) => set("generate.plan", v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
            </Field>
            <Field label="Structured replies" hint="On: when the model tool can enforce a reply's shape itself (the Claude CLI), short replies such as grades and tutor turns use it, so they cannot come back malformed. About a second slower per call. Off: every reply is checked after it arrives, and asked for again once if needed.">
              <Segmented value={draft["agent.structured"] ? "on" : "off"} onChange={(v) => set("agent.structured", v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
            </Field>
            <Field label="Codex" hint="Command and model for the OpenAI Codex CLI. Empty model = its default.">
              <div className="flex gap-2">
                <input className="input w-36 font-mono" value={draft["agent.codexCommand"]} onChange={(e) => set("agent.codexCommand", e.target.value)} />
                <input className="input font-mono" placeholder="CLI default" value={draft["agent.codexModel"]} onChange={(e) => set("agent.codexModel", e.target.value)} />
              </div>
            </Field>
            <Field label="Copilot" hint="Command and model for the GitHub Copilot CLI. Empty model = its default.">
              <div className="flex gap-2">
                <input className="input w-36 font-mono" value={draft["agent.copilotCommand"]} onChange={(e) => set("agent.copilotCommand", e.target.value)} />
                <input className="input font-mono" placeholder="CLI default" value={draft["agent.copilotModel"]} onChange={(e) => set("agent.copilotModel", e.target.value)} />
              </div>
            </Field>
            <Field label="Timeout" hint="Seconds per model call.">
              <input type="number" min={30} className="input w-32" value={draft["agent.timeoutSec"]} onChange={(e) => set("agent.timeoutSec", Number(e.target.value))} />
            </Field>
          </div>
        </Section>

        <Section id="skills">
          <AgentSkillsCard available={agent.available ?? {}} />
        </Section>

        <Section id="appearance">
          <div className="card divide-y divide-line px-5">
            <Field label="Theme">
              <Segmented value={pref} onChange={setPref} options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
            </Field>
            <TextSizes />
            <Field label="Reading font" hint="For lessons, feedback and tutor replies. Buttons and labels stay in the system UI font.">
              <div className="flex items-center gap-4">
                <Segmented value={font} onChange={setFont} options={[{ value: "sans", label: "Sans" }, { value: "serif", label: "Serif" }]} />
                <span className="reading text-muted">Read the code, then explain it.</span>
              </div>
            </Field>
          </div>
        </Section>

        <Section id="learning">
          <div className="card divide-y divide-line px-5">
            <Field label="Questions per quiz">
              <input type="number" min={1} max={10} className="input w-32" value={draft["quiz.questions"]} onChange={(e) => set("quiz.questions", Number(e.target.value))} />
            </Field>
            <Field label="Pass mark" hint="Share of points to count a file as understood (partial = half).">
              <input type="number" min={0.1} max={1} step={0.01} className="input w-32" value={draft["quiz.passMark"]} onChange={(e) => set("quiz.passMark", Number(e.target.value))} />
            </Field>
            <Field label="Cards from misses" hint="Each wrong or partial quiz answer becomes a review card.">
              <Segmented value={draft["cards.fromMisses"] ? "on" : "off"} onChange={(v) => set("cards.fromMisses", v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
            </Field>
            <Field label="Fade after" hint="Days without recall before an understood file shows as fading. 0 = never.">
              <input type="number" min={0} className="input w-32" value={draft["progress.fadeDays"]} onChange={(e) => set("progress.fadeDays", Number(e.target.value))} />
            </Field>
            <Field label="Notes in prompts" hint="Send your margin notes on a file with its code, so lenses and the tutor can use them.">
              <Segmented value={draft["notes.inPrompts"] ? "on" : "off"} onChange={(v) => set("notes.inPrompts", v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
            </Field>
            <Field label="Context size" hint="Most bytes of code sent in one prompt.">
              <input type="number" min={10000} step={10000} className="input w-40" value={draft["context.maxBytes"]} onChange={(e) => set("context.maxBytes", Number(e.target.value))} />
            </Field>
          </div>
        </Section>

        <Section id="code">
          <div className="card divide-y divide-line px-5">
            {LANGUAGES.map((l) => (
              <Field key={l.id} label={`${l.label} help`} hint="Argument hints, docs on hover and go to definition in code editors. Command: leave empty to find the language server on PATH or use the one cognitune installs.">
                <div className="flex items-center gap-2">
                  <Segmented value={draft[`lsp.${l.id}`] ? "on" : "off"} onChange={(v) => set(`lsp.${l.id}`, v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
                  <input className="input w-56 font-mono" placeholder="command (optional)" value={draft[`lsp.${l.id}Command`]} onChange={(e) => set(`lsp.${l.id}Command`, e.target.value)} />
                </div>
              </Field>
            ))}
          </div>
        </Section>

        <Section id="storage">
          <div className="card divide-y divide-line px-5">
            <Field label="Keep archive" hint="Days an archived item or forgotten project is kept before it is removed for good. 0 = forever.">
              <input type="number" min={0} className="input w-32" value={draft["storage.archiveDays"]} onChange={(e) => set("storage.archiveDays", Number(e.target.value))} />
            </Field>
            <Field label="Reply cache" hint="Most MB of saved model replies (the same lens twice is free). Oldest go first.">
              <input type="number" min={0} className="input w-32" value={draft["storage.cacheMB"]} onChange={(e) => set("storage.cacheMB", Number(e.target.value))} />
            </Field>
            <Field label="Attempts per quiz" hint="Older graded attempts are dropped; the best one is always kept.">
              <input type="number" min={1} className="input w-32" value={draft["storage.maxAttempts"]} onChange={(e) => set("storage.maxAttempts", Number(e.target.value))} />
            </Field>
          </div>
          <StorageCard />
        </Section>

        <Section id="activity">
          <JobsCard />
        </Section>

        {(dirty || save.error || save.isSuccess) && (
          <div className="sticky bottom-0 mt-6 flex items-center justify-end gap-2 border-t border-line bg-bg/95 py-3 backdrop-blur" data-settings-save>
            {save.error && <div className="mr-auto"><ErrorNote error={(save.error as Error).message} /></div>}
            {dirty && <span className="mr-auto text-sm text-muted">Unsaved changes</span>}
            {save.isSuccess && !dirty && <span className="flex items-center gap-1 text-sm text-good"><Check className="h-4 w-4" /> Saved</span>}
            <Button variant="ghost" disabled={!dirty} onClick={() => setDraft(q.data.settings)}>Reset</Button>
            <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(draft)}>Save</Button>
          </div>
        )}
        </div>
      </div>
    </div>
  );
}
