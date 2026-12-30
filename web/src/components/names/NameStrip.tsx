import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { CornerDownRight, ListTree, X } from "lucide-react";
import type { NameUse } from "@core/types";
import { get, post } from "@/lib/api";
import { keyOf, wordsIn, type CodeName, type Use } from "@/lib/codeNames";
import { useReader, type Place } from "@/lib/lsp/useReader";
import { fileUri } from "@/lib/lsp/workspace";
import { langOf } from "@/lib/path";
import { useProject } from "@/lib/project";
import { CodeIntelChip } from "../CodeIntelChip";
import { CodeView } from "../CodeView";
import { Steps } from "../Steps";
import { ErrorNote, Segmented, Spinner } from "../ui";

type Reader = ReturnType<typeof useReader>;

/** The strip under the code while a name is picked: its uses here, across the project, and its definition. */
export function NameStrip({ picked, file, uses, i, list, library, problem, canAsk, reader, intel, onStep, onList, onDefine, onClose, onGo }: {
  picked: { at: CodeName; file: string };
  /** The file on screen; a use in the list may have led away from the name's own. */
  file: string | null | undefined;
  uses: Use[]; /** The use the reader is on, or -1. */ i: number;
  list: "uses" | "definition" | null; library: Place | null; problem: string;
  /** The name is in the current version of the file: the server can be asked about it. */
  canAsk: boolean; reader: Reader["reader"]; intel: Reader["intel"];
  onStep: (by: number) => void; onList: (l: "uses" | null) => void; onDefine: () => void; onClose: () => void; onGo: (path: string, line: number) => void;
}) {
  return (
    <div className="shrink-0 border-t border-line bg-side text-[13px]" data-name-strip={picked.at.name}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
        <span className="min-w-0 truncate font-mono font-semibold">{picked.at.name}</span>
        <span className="text-muted" data-name-count title="Whole-word matches in the code shown here">{uses.length ? `${i >= 0 ? `${i + 1} of ` : ""}${uses.length} here` : "not in this code"}</span>
        <Steps down back="Previous use" next="Next use" onBack={uses.length < 2 ? undefined : () => onStep(-1)} onNext={uses.length < 2 ? undefined : () => onStep(1)} />
        <StripButton on={list === "uses"} icon={<ListTree className="h-3.5 w-3.5" />} onClick={() => onList(list === "uses" ? null : "uses")} title="Every use in the project (Shift+F12)">Where used</StripButton>
        {reader && canAsk && <StripButton on={list === "definition"} icon={<CornerDownRight className="h-3.5 w-3.5" />} onClick={() => onDefine()} title="Go to the definition (F12, or Ctrl/Cmd+click)">Definition</StripButton>}
        {problem && <span className="text-warn">{problem}</span>}
        <span className="ml-auto flex items-center gap-2">
          {intel?.conn?.state !== "ready" && <CodeIntelChip intel={intel} />}
          <button className="text-muted hover:text-ink" onClick={() => onClose()} aria-label="Clear the highlight" title="Clear (Escape)"><X className="h-4 w-4" /></button>
        </span>
      </div>
      {list === "uses" && <UsesList key={`${picked.file}:${keyOf(picked.at)}`} picked={picked} reader={canAsk || picked.file !== file ? reader : null} open={file} onGo={onGo} />}
      {list === "definition" && library && <LibraryPeek at={library} />}
    </div>
  );
}

function StripButton({ on, icon, children, ...rest }: { on: boolean; icon: ReactNode; children: ReactNode; onClick: () => void; title: string }) {
  return <button {...rest} className={clsx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-raised", on ? "bg-accent/12 text-accent" : "text-muted hover:text-ink")}>{icon} {children}</button>;
}

type Found = { uses: NameUse[]; more: boolean };

/** Every use in the project: from the language server when it knows the name, or a whole-word search. */
function UsesList({ picked, reader, open, onGo }: {
  picked: { at: CodeName; file: string }; reader: ReturnType<typeof useReader>["reader"]; open: string | null | undefined; onGo: (path: string, line: number) => void;
}) {
  const { project, rel } = useProject();
  const { at, file } = picked;
  const [how, setHow] = useState<"server" | "text">(reader ? "server" : "text");
  // Kept while the list leads to other files: the server answers about the place first picked.
  const [server] = useState(reader);
  const q = useQuery({
    queryKey: ["name-uses", project.id, how, file, at.name, how === "server" ? keyOf(at) : ""],
    queryFn: async (): Promise<Found> => {
      if (how === "text") return get<Found>(`/projects/${project.id}/uses?${new URLSearchParams({ name: at.name, from: file })}`);
      const places = await server!.references(at.line, at.col);
      return post<Found>(`/projects/${project.id}/uses`, { at: places });
    },
    retry: false, staleTime: 30_000,
  });
  const groups = useMemo(() => {
    const m = new Map<string, NameUse[]>();
    for (const u of q.data?.uses ?? []) m.set(u.path, [...(m.get(u.path) ?? []), u]);
    return [...m].sort(([a], [b]) => Number(b === file) - Number(a === file) || a.localeCompare(b));
  }, [q.data, file]);
  const n = q.data?.uses.length ?? 0;
  return (
    <div className="border-t border-line" data-name-uses={how}>
      <div className="flex items-center gap-2 px-3 py-1 text-[12px] text-muted">
        {q.isFetching ? <Spinner className="h-3 w-3" /> : !q.error && <span>{n}{q.data?.more ? "+" : ""} {n === 1 ? "use" : "uses"} in {groups.length} {groups.length === 1 ? "file" : "files"}</span>}
        {server && <span className="ml-auto"><Segmented value={how} onChange={setHow} options={[
          { value: "server", label: server.label, title: "This very name, as the language server resolves it" },
          { value: "text", label: "Text", title: "Every place the word is written, whatever it refers to" },
        ]} /></span>}
        {!server && <span className="ml-auto">by text: may include other things with the same name</span>}
      </div>
      <div className="max-h-[34vh] overflow-auto pb-1">
        {q.error && <div className="p-2"><ErrorNote error={(q.error as Error).message} /></div>}
        {groups.map(([path, list]) => (
          <div key={path}>
            <div className="sticky top-0 truncate bg-side px-3 py-0.5 font-mono text-[12px] text-muted" title={path}>{rel(path)}{path === open ? " (open)" : ""} · {list.length}</div>
            {list.map((u) => (
              <button key={`${u.line}:${u.col}`} className="flex w-full gap-3 px-3 py-0.5 text-left font-mono text-[12.5px] hover:bg-raised" onClick={() => onGo(path, u.line)}>
                <span className="w-10 shrink-0 text-right text-muted">{u.line}</span>
                <span className="min-w-0 truncate">{marked(u.text, at.name)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function marked(text: string, name: string): ReactNode[] {
  const out: ReactNode[] = [];
  let from = 0;
  for (const i of wordsIn(text, name)) {
    out.push(from ? text.slice(from, i) : text.slice(0, i).trimStart(), <mark key={i} className="rounded-sm bg-accent/25 text-inherit">{name}</mark>);
    from = i + name.length;
  }
  return [...out, from ? text.slice(from) : text.trimStart()];
}

/** A definition outside the project (a library, a stub): a few lines around it, here. */
function LibraryPeek({ at }: { at: Place }) {
  const { project } = useProject();
  const q = useQuery({
    queryKey: ["lsp-file", project.id, at.path],
    queryFn: () => get<{ text: string }>(`/projects/${project.id}/lsp/file?uri=${encodeURIComponent(fileUri(at.path))}`),
    retry: false,
  });
  const first = Math.max(1, at.line - 3);
  const part = useMemo(() => q.data?.text.split(/\r?\n/).slice(first - 1, at.line + 30).join("\n"), [q.data, first, at.line]);
  return (
    <div className="border-t border-line" data-name-library>
      <div className="truncate px-3 py-1 font-mono text-[12px] text-muted" title={at.path}>{at.path.split("/").slice(-3).join("/")}:{at.line} (outside the project)</div>
      <div className="max-h-[34vh] overflow-auto bg-panel">
        {q.isLoading && <div className="p-3"><Spinner /></div>}
        {q.error && <p className="px-3 pb-2 text-muted">This file cannot be shown here.</p>}
        {part !== undefined && <CodeView text={part} lang={langOf(at.path)} firstLine={first} focusLine={at.line} />}
      </div>
    </div>
  );
}
