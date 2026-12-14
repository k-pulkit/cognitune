import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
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
  const id = `models-${p.provider}-${p.placeholder.replace(/\W+/g, "-")}`;
  const value = p.value.trim();
  const unknown = !!value && !!list?.models.length && !list.models.some((m) => m.id === value);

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
        <input className="input min-w-0 flex-1 font-mono" placeholder={p.placeholder} list={id} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
        {p.test && (
          <Button className="shrink-0" disabled={!value || testing} onClick={test} title="Send one tiny request with this model">
            {testing ? "Testing…" : "Test"}
          </Button>
        )}
      </div>
      <datalist id={id}>
        {list?.models.map((m) => <option key={m.id} value={m.id}>{m.label ?? m.id}</option>)}
      </datalist>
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
