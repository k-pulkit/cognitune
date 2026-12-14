import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown, RefreshCw } from "lucide-react";
import { useDismiss } from "@/lib/useDismiss";
import type { ModelList, ModelProvider } from "@core/types";
import { get, post } from "@/lib/api";
import { Button } from "@/components/ui";

const SOURCE: Record<ModelList["source"], string> = {
  cli: "from the CLI",
  api: "from the API",
  aliases: "Claude Code aliases",
  suggested: "suggested; type any id Copilot accepts",
};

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
    try {
      qc.setQueryData(key, await get<ModelList>(`/agent/models?provider=${p.provider}&refresh=1`));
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
                <button
                  key={m.id}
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
        {unknown && <span data-model-unknown>· not in the list</span>}
        {list?.error && <span className="text-bad/80">· {list.error}</span>}
        {q.isError && <span className="text-bad/80">· could not load the list</span>}
        <button className="inline-flex items-center gap-1 hover:text-ink" onClick={refresh} disabled={refreshing} title="Fetch the list again">
          <RefreshCw className={refreshing ? "h-3 w-3 animate-spin" : "h-3 w-3"} /> refresh
        </button>
        {tested && tested.model === value && (
          <span data-model-test className={tested.r.ok ? "text-good" : "text-bad/80"}>
            · {tested.r.ok ? `${tested.model} works` : tested.r.error}
          </span>
        )}
      </div>
    </div>
  );
}
