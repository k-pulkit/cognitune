import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Cpu, History } from "lucide-react";
import type { AgentInfo, Job, Settings } from "@core/types";
import { get, put, relTime } from "@/lib/api";
import { Button, ErrorNote, Segmented } from "@/components/ui";
import { useReadingFont, useTheme } from "@/lib/theme";
import { setSize, setZoom, stepZoom, useSizes } from "@/lib/zoom";
import { LANGUAGES } from "@core/lsp/languages";
import { StorageCard } from "@/components/SettingsStorage";
import { AgentSkillsCard } from "@/components/SettingsSkills";
import { Section, SectionNav } from "@/components/SettingsNav";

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

/**
 * Suggestions for the Copilot model field, from Copilot CLI 1.0.125's /model picker (2026-12-13).
 * `copilot --help` lists no ids: claude-sonnet-5.5 was seen in Copilot's own logs and `auto` is in its
 * help; the rest are the picker's names lowercased and hyphenated, so the field stays free text.
 */
const COPILOT_MODELS: { id: string; label: string }[] = [
  { id: "auto", label: "Let Copilot pick" },
  { id: "claude-sonnet-5.5", label: "Claude Sonnet 5.5 (confirmed id)" },
  { id: "gpt-5.6-luna", label: "GPT-5.6 Luna (Copilot's default)" },
  { id: "mai-code-2", label: "MAI Code 2" },
  { id: "mai-code-2-flash", label: "MAI Code 2 Flash" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
  { id: "gpt-6-luna", label: "GPT-6 Luna" },
  { id: "gpt-5.3-codex", label: "GPT-5.3-Codex" },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
  { id: "claude-haiku-5.5", label: "Claude Haiku 5.5" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
  { id: "grok-4.7", label: "Grok 4.7" },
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
            <Field label="Copilot" hint="Command and model for the GitHub Copilot CLI. Empty model = its default. The list holds suggestions from Copilot's /model picker; only claude-sonnet-5.5 is a confirmed id, so type any other id Copilot accepts.">
              <div className="flex gap-2">
                <input className="input w-36 font-mono" value={draft["agent.copilotCommand"]} onChange={(e) => set("agent.copilotCommand", e.target.value)} />
                <input className="input font-mono" placeholder="CLI default" list="copilot-models" value={draft["agent.copilotModel"]} onChange={(e) => set("agent.copilotModel", e.target.value)} />
                <datalist id="copilot-models">
                  {COPILOT_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </datalist>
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
