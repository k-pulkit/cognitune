import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HardDrive } from "lucide-react";
import type { StorageItem, StorageUsage } from "@core/types";
import { get, post, relTime } from "@/lib/api";
import { Button, ErrorNote } from "@/components/ui";

const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** What cognitune keeps on disk, and a button to apply the limits now. */
export function StorageCard() {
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
