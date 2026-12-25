import { FEATURES } from "@core/features";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Cpu, History } from "lucide-react";
import type { AgentInfo, Job, Settings } from "@core/types";
import { get, put, relTime } from "@/lib/api";
import { Button, ErrorNote, Segmented } from "@/components/ui";
import { THEME_CHOICES, THEME_LABEL, useReadingFont, useTheme } from "@/lib/theme";
import { setSize, setZoom, stepZoom, useSizes } from "@/lib/zoom";
import { LANGUAGES } from "@core/lsp/languages";
import { StorageCard } from "@/components/SettingsStorage";
import { AgentSkillsCard } from "@/components/SettingsSkills";
import { Section, SectionNav } from "@/components/SettingsNav";
import { AgentOrder } from "@/components/AgentOrder";
import { BackendSettings } from "@/components/SettingsModels";

interface Resp {
  settings: Settings;
  agent: AgentInfo;
  home: string;
}

const PROVIDERS: { id: Settings["agent.mode"]; label: string; text: string }[] = [
  { id: "auto", label: "Auto", text: "The first one found, in the order below." },
  { id: "claude", label: "Claude Code CLI", text: "claude -p with read-only tools. Default." },
  { id: "codex", label: "Codex CLI", text: "codex exec in the read-only sandbox." },
  { id: "copilot", label: "GitHub Copilot CLI", text: "copilot -p with only the read tool." },
  { id: "sdk", label: "Anthropic API key", text: "ANTHROPIC_API_KEY from the environment." },
  { id: "fake", label: "Demo", text: "Canned answers, no model." },
];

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
  // /settings#features (the link on a switched-off page): jump to that section once the page is drawn.
  const ready = !!draft;
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (ready && id) document.getElementById(`settings-${id}`)?.scrollIntoView({ block: "start" });
  }, [ready]);
  const save = useMutation({
    mutationFn: (s: Settings) => put<Resp>("/settings", s),
    onSuccess: (r) => {
      qc.setQueryData(["settings"], r);
      qc.invalidateQueries({ queryKey: ["health"] });
      qc.invalidateQueries({ queryKey: ["lsp"] }); // language servers turned on or off, or a new command
      // A backend's command may have changed: its model list comes from that command (the server caches per command).
      qc.invalidateQueries({ queryKey: ["models"] });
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

        <Section id="features">
          <FeaturesCard draft={draft} set={(k, v) => set(k, v)} setMany={(patch) => setDraft({ ...draft, ...patch })} />
        </Section>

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
            {draft["agent.mode"] === "auto" && (
              <Field label="Order for Auto" hint="Lenses, guides, quizzes and replies use the first of these that is found.">
                <AgentOrder name="agent" value={draft["agent.order"]} onChange={(v) => set("agent.order", v)} available={agent.available ?? {}} />
              </Field>
            )}
            <Field label="Reading helper" hint="Explains a name in the code when you rest on it and press Alt. It keeps an agent running while you use it. If one fails, the next in the order answers.">
              <div className="w-full space-y-2">
                <Segmented value={draft["helper.order"] ? "own" : "same"} onChange={(v) => set("helper.order", v === "own" ? draft["agent.order"] : "")} options={[{ value: "same", label: "Same as above" }, { value: "own", label: "Its own order" }]} />
                {draft["helper.order"] && <AgentOrder name="helper" value={draft["helper.order"]} onChange={(v) => set("helper.order", v)} available={agent.available ?? {}} />}
              </div>
            </Field>
            <Field label="Stop the helper after" hint="Minutes without a question. Letting go of Alt does not stop it, so the next answer is quick.">
              <input type="number" min={1} max={120} className="input w-32" data-helper-idle value={draft["helper.idleMin"]} onChange={(e) => set("helper.idleMin", Number(e.target.value))} />
            </Field>
          </div>
          <div className="mb-2 mt-6 text-xs font-medium uppercase tracking-wide text-muted">Each backend</div>
          <BackendSettings draft={draft} set={set} available={agent.available ?? {}} Field={Field} />
          <div className="mb-2 mt-6 text-xs font-medium uppercase tracking-wide text-muted">All backends</div>
          <div className="card divide-y divide-line px-5">
            <Field label="Plan first" hint="On: plan, then write in parts (slower, much better). Off: one model call per item.">
              <Segmented value={draft["generate.plan"] ? "on" : "off"} onChange={(v) => set("generate.plan", v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
            </Field>
            <Field label="Structured replies" hint="On: Claude Code and Codex return each reply in its required shape themselves, so it cannot come back malformed (Copilot and the API key cannot; their replies are checked). About a second slower per call. Off: every reply is checked after it arrives, and asked for again once if needed.">
              <Segmented value={draft["agent.structured"] ? "on" : "off"} onChange={(v) => set("agent.structured", v === "on")} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} />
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
              <Segmented value={pref} onChange={setPref} options={THEME_CHOICES.map((value) => ({ value, label: THEME_LABEL[value] }))} />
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

        <VersionLine />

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

/** The running server's version at the foot of Settings: an old server left running by another window shows here. */
function VersionLine() {
  const h = useQuery({ queryKey: ["health"], queryFn: () => get<{ version?: string }>("/health"), staleTime: 60_000 });
  if (!h.data) return null;
  return (
    <p className="mt-8 text-center text-xs text-muted" data-settings-version>
      cognitune {h.data.version ?? "unknown"}
    </p>
  );
}

/** Settings > Features: lens and guides are always on; each other part of cognitune is switched on here. */
function FeaturesCard({ draft, set, setMany }: {
  draft: Settings;
  set: (k: keyof Settings, v: boolean) => void;
  setMany: (patch: Partial<Settings>) => void;
}) {
  const all = (on: boolean) => setMany(Object.fromEntries(FEATURES.map((f) => [`features.${f.id}`, on])) as Partial<Settings>);
  const count = FEATURES.filter((f) => draft[`features.${f.id}`]).length;
  return (
    <div className="card px-5" data-settings-features>
      <div className="flex flex-wrap items-center gap-2 border-b border-line py-3 text-[13.5px]">
        <span className="flex-1 text-muted">
          Explore, lenses, guides, Changes and Library are always on. Switch on what else you use; your data is kept either way.
        </span>
        <Button size="sm" variant={count === 0 ? "primary" : "secondary"} onClick={() => all(false)} data-feature-preset="core">Lens and guides</Button>
        <Button size="sm" variant={count === FEATURES.length ? "primary" : "secondary"} onClick={() => all(true)} data-feature-preset="all">Everything</Button>
      </div>
      <div className="divide-y divide-line">
        {FEATURES.map((f) => (
          <label key={f.id} className="flex cursor-pointer items-center gap-3 py-2.5" data-feature-switch={f.id}>
            <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--accent))]" checked={draft[`features.${f.id}`]} onChange={(e) => set(`features.${f.id}`, e.target.checked)} />
            <span className="w-32 shrink-0 text-sm font-medium">{f.label}</span>
            <span className="text-xs text-muted">{f.about}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
