import { ChevronDown, ChevronUp } from "lucide-react";
import clsx from "clsx";
import { providerOrder, type ModelProvider } from "@core/types";

const LABEL: Record<ModelProvider, string> = { claude: "Claude Code", codex: "Codex", copilot: "GitHub Copilot", sdk: "Anthropic API key" };

/** The agents in the order to try them, moved with the arrows. `value` is the setting's text. */
export function AgentOrder({ value, onChange, available, name }: { value: string; onChange: (v: string) => void; available: Record<string, boolean>; name: string }) {
  const order = providerOrder(value);
  const first = order.find((id) => available[id]);
  const move = (i: number, by: number) => {
    const next = [...order];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next.join(","));
  };
  const arrow = "rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-30";
  return (
    <ol className="w-full max-w-sm divide-y divide-line rounded-lg border border-line" data-agent-order={name}>
      {order.map((id, i) => (
        <li key={id} data-agent={id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
          <span className="w-4 text-muted">{i + 1}</span>
          <span className={clsx("min-w-0 flex-1 truncate", !available[id] && "text-muted")}>{LABEL[id]}</span>
          <span className={clsx("text-[11.5px]", id === first ? "text-good" : "text-muted")}>{id === first ? "used first" : available[id] ? "found" : "not found"}</span>
          <button type="button" className={arrow} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${LABEL[id]} up`}><ChevronUp className="h-4 w-4" /></button>
          <button type="button" className={arrow} disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${LABEL[id]} down`}><ChevronDown className="h-4 w-4" /></button>
        </li>
      ))}
    </ol>
  );
}
