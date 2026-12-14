import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown, RefreshCw } from "lucide-react";
import { useDismiss } from "@/lib/useDismiss";
import { BACKEND_SETTINGS, MODEL_PROVIDERS, type ModelList, type ModelProvider, type Settings, type TextSetting } from "@core/types";
import { get, post } from "@/lib/api";
import { Button, Tabs } from "@/components/ui";

const SOURCE: Record<ModelList["source"], string> = {
  cli: "from the CLI",
  api: "from the API",
  aliases: "Claude Code aliases",
  suggested: "built in; type any other id Copilot accepts",
  asked: "as Copilot listed them; Test checks one",
};

/** "today 14:32", "yesterday 09:05" or the date: how old a kept list is (the time shows a refresh landed). */
function fetchedOn(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return days <= 0 ? `today ${time}` : days === 1 ? `yesterday ${time}` : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** What a refresh changed, for the line after it: "32 models, 2 new, 1 gone" or "no change". */
function refreshNote(before: ModelList | undefined, after: ModelList): string {
  if (after.error) return `failed: ${after.error}`;
  const old = new Set((before?.models ?? []).map((m) => m.id));
  const now = new Set(after.models.map((m) => m.id));
  const added = [...now].filter((id) => !old.has(id)).length;
  const gone = [...old].filter((id) => !now.has(id)).length;
  const change = [added && `${added} new`, gone && `${gone} gone`].filter(Boolean).join(", ");
  return `updated: ${change || "no change"}`;
}

type TestResult = { ok: true } | { ok: false; error: string };

/**
 * A model field: free text with the backend's own list as suggestions, where the list came from,
 * a refresh, and (Copilot, which cannot list its models) a Test call for the typed name.
 */
export function ModelInput(p: { provider: ModelProvider; value: string; onChange(v: string): void; placeholder: string; test?: boolean }) {
  const qc = useQueryClient();
  const key = ["models", p.provider];
  const q = useQuery({ queryKey: key, queryFn: () => get<ModelList>(`/agent/models?provider=${p.provider}`), staleTime: Infinity });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshed, setRefreshed] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState<{ model: string; r: TestResult } | null>(null);
  const list = q.data;
  const [open, setOpen] = useState(false);
  // Filter only by what was typed since the list opened: a saved value shows the whole list, not just itself.
  const [filter, setFilter] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const value = p.value.trim();
  const unknown = !!value && !!list?.models.length && !list.models.some((m) => m.id === value);

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (list?.models ?? []).filter((m) => words.every((w) => `${m.id} ${m.label ?? ""}`.toLowerCase().includes(w)));
  useDismiss(open, () => setOpen(false), [box]);
  // Start on the saved model when the list opens; on the first match once typing filters it.
  useEffect(() => setAt(Math.max(0, filter ? 0 : shown.findIndex((m) => m.id === value))), [filter, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    rows.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const show = () => {
    setFilter("");
    setOpen(true);
  };
  const pick = (v: string) => {
    p.onChange(v);
    setOpen(false);
  };

  const refresh = async () => {
    setRefreshing(true);
    setRefreshed(null);
    try {
      const next = await get<ModelList>(`/agent/models?provider=${p.provider}&refresh=1`);
      setRefreshed({ ok: !next.error, text: refreshNote(list, next) });
      qc.setQueryData(key, next);
    } catch (e) {
      setRefreshed({ ok: false, text: `failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setRefreshing(false);
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      setTested({ model: value, r: await post<TestResult>("/agent/models/test", { provider: p.provider, model: value }) });
    } catch (e) {
      setTested({ model: value, r: { ok: false, error: e instanceof Error ? e.message : String(e) } });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="min-w-0 flex-1" data-model-input={p.provider}>
      <div className="flex gap-2">
        <div ref={box} className="relative min-w-0 flex-1">
          <input
            className={clsx("input w-full pr-8 font-mono", open && "border-accent ring-2 ring-accent/20")}
            placeholder={p.placeholder}
            value={p.value}
            role="combobox"
            aria-expanded={open}
            onFocus={show}
            onClick={() => !open && show()}
            onChange={(e) => {
              p.onChange(e.target.value);
              setFilter(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (!open) show();
                else setAt((i) => Math.min(shown.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && open && shown[at]) {
                e.preventDefault();
                pick(shown[at].id);
              } else if (e.key === "Escape" || e.key === "Tab") {
                setOpen(false);
              }
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="Show the models"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (open ? setOpen(false) : show())}
            className="absolute inset-y-0 right-0 grid w-8 place-items-center text-muted hover:text-ink"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
          </button>
          {open && !!list?.models.length && (
            <div ref={rows} data-model-menu className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-auto rounded-lg border border-line bg-panel py-1 shadow-xl">
              {shown.map((m, i) => (
                <div key={m.id}>
                  {m.group && m.group !== shown[i - 1]?.group && (
                    <div data-model-group={m.group} className="px-3 pb-0.5 pt-2 text-[11.5px] font-semibold text-muted">{m.group}</div>
                  )}
                  <button
                    type="button"
                    data-i={i}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setAt(i)}
                    onClick={() => pick(m.id)}
                    className={clsx("flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs", i === at ? "bg-accent/10 text-ink" : "text-ink/90")}
                  >
                    <Check className={clsx("h-3.5 w-3.5 shrink-0 text-accent", m.id !== value && "invisible")} />
                    <span className="min-w-0 flex-1 truncate font-mono">{m.id}</span>
                    {m.label && m.label !== m.id && <span className="max-w-[50%] shrink-0 truncate text-[12px] text-muted">{m.label}</span>}
                  </button>
                </div>
              ))}
              {!shown.length && <div className="px-3 py-3 text-xs text-muted">Not in the list; it is used as typed.</div>}
            </div>
          )}
        </div>
        {p.test && (
          <Button className="shrink-0" disabled={!value || testing} onClick={test} title="Send one tiny request with this model">
            {testing ? "Testing…" : "Test"}
          </Button>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
        {list && <span>{list.models.length ? `${list.models.length} models, ${SOURCE[list.source]}` : SOURCE[list.source]}</span>}
        {list?.fetchedAt && list.source !== "aliases" && <span data-model-fetched>· fetched {fetchedOn(list.fetchedAt)}, kept until refresh</span>}
        {unknown && <span data-model-unknown>· not in the list</span>}
        {list?.error && <span className="text-bad/80">· {list.error}</span>}
        {q.isError && <span className="text-bad/80">· could not load the list</span>}
        <button className="inline-flex items-center gap-1 hover:text-ink" onClick={refresh} disabled={refreshing} title="Fetch the list again">
          <RefreshCw className={refreshing ? "h-3 w-3 animate-spin" : "h-3 w-3"} />{" "}
          {refreshing ? (p.provider === "copilot" ? "asking Copilot…" : "refreshing…") : "refresh"}
        </button>
        {refreshed && !refreshing && (
          <span data-model-refreshed className={refreshed.ok ? "text-good" : "text-bad/80"}>
            {refreshed.text}
          </span>
        )}
        {tested && tested.model === value && (
          <span data-model-test className={tested.r.ok ? "text-good" : "text-bad/80"}>
            · {tested.r.ok ? `${tested.model} works` : tested.r.error}
          </span>
        )}
      </div>
    </div>
  );
}

type Set = <K extends keyof Settings>(k: K, v: Settings[K]) => void;

interface Backend {
  id: ModelProvider;
  label: string;
  about: string;
  /** The model fields are shared with another backend: say so. */
  shared?: string;
  test?: boolean;
}

/** What Settings says about each backend; its setting keys come from BACKEND_SETTINGS. */
const ABOUT: Record<ModelProvider, Omit<Backend, "id">> = {
  claude: { label: "Claude Code", about: "claude -p with read-only tools, your Claude Code login. Enforces reply shapes.", shared: "Shared with the API key backend." },
  codex: { label: "Codex", about: "codex exec in the read-only sandbox, your codex login. Models come from the CLI's own list. Enforces reply shapes (strict schemas)." },
  copilot: { label: "Copilot", about: "copilot -p with only the read tool, your GitHub login. Copilot has no list command, so cognitune asks it for its models (a few seconds, kept until refresh): pick one or type an id, then Test it. Replies are checked after they arrive.", test: true },
  sdk: { label: "API key", about: "The Messages API with ANTHROPIC_API_KEY from the environment. Replies are checked after they arrive.", shared: "Shared with the Claude Code backend." },
};
const BACKENDS = MODEL_PROVIDERS.map((id) => ({ id, ...ABOUT[id], ...BACKEND_SETTINGS[id] }));

/** Which tab opens first: the backend in use, or for Auto the first one found. */
function firstTab(mode: Settings["agent.mode"], available: Record<string, boolean>): ModelProvider {
  if ((MODEL_PROVIDERS as readonly string[]).includes(mode)) return mode as ModelProvider;
  return BACKENDS.find((b) => available[b.id])?.id ?? "claude";
}

/** One tab per backend: its command, the model that writes and the model that plans. */
export function BackendSettings({ draft, set, available, Field }: {
  draft: Settings; set: Set; available: Record<string, boolean>;
  Field: (p: { label: string; hint?: string; children: React.ReactNode }) => React.ReactNode;
}) {
  const [tab, setTab] = useState<ModelProvider | null>(null);
  const inUse = firstTab(draft["agent.mode"], available);
  const b = BACKENDS.find((x) => x.id === (tab ?? inUse))!;
  const text = (k: TextSetting) => draft[k] ?? "";
  return (
    <div className="card" data-backend-tabs>
      <Tabs
        wrap
        className="overflow-hidden rounded-t-[inherit]"
        value={b.id}
        onChange={setTab}
        tabs={BACKENDS.map((x) => ({
          value: x.id,
          label: x.label,
          icon: x.id === inUse && draft["agent.mode"] !== "fake" ? <span className="h-1.5 w-1.5 rounded-full bg-good" title="in use" /> : undefined,
        }))}
      />
      <div className="divide-y divide-line px-5" data-backend={b.id}>
        <p className="py-3 text-xs text-muted">
          {b.about} {b.shared}
        </p>
        {b.command && (
          <Field label="Command" hint="The CLI to run; a name on your PATH or a full path.">
            <input className="input w-48 font-mono" value={text(b.command)} onChange={(e) => set(b.command!, e.target.value)} />
          </Field>
        )}
        <Field label="Model" hint="Writes every lens, quiz, guide and reply. Empty = the CLI's default.">
          <ModelInput provider={b.id} placeholder="CLI default" test={b.test} value={text(b.model)} onChange={(v) => set(b.model, v)} />
        </Field>
        <Field label="Planning model" hint="With Plan first on, plans each item (outline, steps, what each must cover) before the model above writes it. Empty = the writer plans too.">
          <ModelInput provider={b.id} placeholder="same as the writer" test={b.test} value={text(b.plan)} onChange={(v) => set(b.plan, v)} />
        </Field>
      </div>
    </div>
  );
}
