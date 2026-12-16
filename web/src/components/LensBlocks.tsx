import { useMemo, useState } from "react";
import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Eye, Layers, Maximize2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { DeepDive, FileContent, GuideRead, Lens } from "@core/types";
import { guideHref } from "@/lib/guide";
import { get } from "@/lib/api";
import { useProject } from "@/lib/project";
import { CodeView } from "@/components/CodeView";
import { type CodeLinks, Inline, Markdown } from "@/components/Markdown";
import { Button, Modal } from "@/components/ui";

/** Lines a step shows: its range, or a window round the key line (older lenses have only that). */
function range(d: DeepDive): [number, number] | null {
  if (d.startLine && d.endLine) return [d.startLine, d.endLine];
  if (d.line) return [Math.max(1, d.line - 3), d.line + 6];
  return null;
}

/** A concept example: short `code` stays inline; a long `code` span becomes its own wrapped block. */
type Concept = Lens["concepts"][number];

/** A concept card. It lifts on hover; a long one is clipped, and the expand button (or a click on the text) pops it out to read. */
export function ConceptCard({ c, onShow, onCard, code: base }: { c: Concept; onShow: () => void; /** Without it (Review off) there is no "make a card" button. */ onCard?: () => void; code: CodeLinks }) {
  const [open, setOpen] = useState(false);
  const code = useMemo<CodeLinks>(() => ({ ...base, current: c.file, step: true }), [base, c.file]);
  const long = c.explain.length + (c.example?.length ?? 0) > 340;
  const body = (clip: boolean) => (
    <>
      <p className={clsx("read-sm mt-2", clip && "line-clamp-5")}><Inline code={code}>{c.explain}</Inline></p>
      {c.example && (
        <div className={clsx("read-sm mt-3 rounded-lg bg-raised/70 px-3.5 py-2.5 text-muted", clip && "max-h-[9.5rem] overflow-hidden")}>
          <div className="mb-1 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink/70">Example</div>
          <Example text={c.example} />
        </div>
      )}
    </>
  );
  return (
    <>
      <div className="card group flex flex-col p-5 transition duration-150 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-soft">
        <div className="flex items-baseline gap-2">
          <div className="flex-1 text-[16px] font-semibold tracking-tight">{c.term}</div>
          {c.file && (
            <button className="rounded bg-raised px-1.5 py-0.5 font-mono text-[11.5px] text-muted hover:text-accent" onClick={onShow} title="Show in the code">
              {c.line ? `line ${c.line}` : "code"}
            </button>
          )}
          {onCard && <button className="self-center text-muted opacity-0 transition hover:text-accent group-hover:opacity-100" title="Make a review card" onClick={onCard}>
            <Layers className="h-4 w-4" />
          </button>}
          <button
            className={clsx("self-center text-muted transition hover:text-accent", long ? "opacity-100" : "opacity-0 group-hover:opacity-100")}
            title="Open to read" aria-label="Open to read" onClick={() => setOpen(true)}
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
        {body(long)}
        {long && (
          <button className="mt-2 self-start text-[12.5px] text-accent hover:underline" onClick={() => setOpen(true)}>Read all</button>
        )}
      </div>
      {open && (
        <Modal
          wide
          title={c.term}
          onClose={() => setOpen(false)}
          footer={<>
            {c.file && <Button size="sm" variant="ghost" onClick={() => { setOpen(false); onShow(); }}>Show in the code</Button>}
            {onCard && <Button size="sm" onClick={() => { setOpen(false); onCard(); }}>Make a review card</Button>}
          </>}
        >
          <div className="[&_.read-sm]:!text-[16px] [&_.read-sm]:!leading-[1.65]">{body(false)}</div>
        </Modal>
      )}
    </>
  );
}

function Example({ text }: { text: string }) {
  const parts = text.split(/(`[^`]{36,}`)/g).filter((x) => x.replace(/[\s.,;:]+/g, ""));
  return (
    <>
      {parts.map((x, i) =>
        /^`[^`]{36,}`$/.test(x) ? (
          <pre key={i} className="my-2 whitespace-pre-wrap break-words rounded-md border border-line/70 bg-panel px-3 py-2 font-mono text-[12.5px] leading-[1.6] text-ink">
            {x.slice(1, -1)}
          </pre>
        ) : (
          <p key={i}><Inline>{x}</Inline></p>
        ),
      )}
    </>
  );
}

/** Last two path parts ("lineage/events.py"): says more than initials. */
function tail(path: string): string {
  return path.split("/").slice(-2).join("/");
}

/**
 * Where a snippet should start: walk up from the range start to the head of the enclosing block
 * (a def / class / decorator line, or a top-level line), so a card never opens mid-expression.
 */
function blockStart(lines: string[], start: number, key: number): number {
  const indent = (l: string) => /^\s*/.exec(l)?.[0].length ?? 0;
  const keyIndent = indent(lines[key - 1] ?? "");
  for (let n = start; n >= Math.max(1, start - 25); n--) {
    const l = lines[n - 1] ?? "";
    if (!l.trim()) continue;
    const head = /^\s*(def |async def |class |@|function |export |const |func |fn |pub |public |private )/.test(l);
    if ((head && indent(l) <= keyIndent) || indent(l) === 0) return n;
  }
  return start;
}

/** One walkthrough step: the claim, why, its own lines of code, a pitfall, and a question to check yourself. */
export function Step({ d, n, text, rel, onShow, code: base, part, block }: {
  /** Set on the lens's own steps (not follow-up steps): the block id a selection inside it revises. */
  block?: string;
  d: DeepDive;
  n: number;
  text?: FileContent;
  rel: (p: string) => string;
  onShow: (file?: string, line?: number) => void;
  code: CodeLinks;
  /** Set on the first step of a part: the part's heading. */
  part?: string;
}) {
  const [answer, setAnswer] = useState(false);
  // In a step, "line 12" and `:12` mean the step's own file.
  const code = useMemo<CodeLinks>(() => ({ ...base, current: d.file, step: true }), [base, d.file]);
  const r = range(d);
  const snippet = useMemo(() => {
    if (!text || !r) return null;
    const lines = text.text.split("\n");
    const end = Math.min(r[1], lines.length);
    const first = blockStart(lines, Math.min(r[0], lines.length), d.line ?? r[0]);
    // Drop the indent all lines share, so nested code fits the column without odd wraps.
    const part = lines.slice(first - 1, end);
    const pad = Math.min(...part.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)?.[0].length ?? 0));
    const body = part.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join("\n");
    return { first, last: end, body };
  }, [text, r?.[0], r?.[1], d.line]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyMark = useMemo(() => (d.line ? [{ from: d.line, to: d.line, cls: "hl" }] : []), [d.line]);
  return (
    <li className="lens-step" data-block={block}>
      {part && <div className="lens-part text-[12px] font-semibold uppercase tracking-[0.08em] text-accent">{part}</div>}
      <div className="min-w-0">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-[13px] font-semibold tabular-nums text-accent/80">{String(n).padStart(2, "0")}</span>
          <h3 className="text-[18px] font-semibold leading-[1.3] tracking-tight">{d.title}</h3>
        </div>
        <div className="mt-3"><Markdown code={code}>{d.body}</Markdown></div>
      </div>
      {snippet && d.file && (
        <div className="min-w-0 overflow-hidden rounded-md border border-line bg-panel">
          <div className="flex items-center justify-between gap-3 border-b border-line bg-raised/60 px-3 py-1.5 font-mono text-[12px] text-muted">
            <span className="truncate" title={rel(d.file)}>{tail(rel(d.file))}:{snippet.first}–{snippet.last}</span>
            <button className="shrink-0 font-sans hover:text-accent" onClick={() => onShow(d.file, d.line)}>open file</button>
          </div>
          <div className="lens-step-code">
            <CodeView text={snippet.body} lang={text!.lang} firstLine={snippet.first} marks={keyMark} onLineClick={(line) => onShow(d.file, line)} />
          </div>
        </div>
      )}
      {d.pitfall && (
        <p className="read-sm flex gap-2.5 rounded-r-lg border-l-[3px] border-warn bg-warn/5 px-4 py-3">
          <AlertTriangle className="mt-[0.25em] h-4 w-4 shrink-0 text-warn" />
          <span><strong>Pitfall.</strong> <Inline code={code}>{d.pitfall}</Inline></span>
        </p>
      )}
      {d.check && (
        <div className="read-sm rounded-r-lg border-l-[3px] border-accent bg-accent/5 px-4 py-3">
          <p><strong className="text-accent">Check yourself.</strong> <Inline code={code}>{d.check.q}</Inline></p>
          {answer ? (
            <p className="mt-3 border-t border-line/70 pt-3 text-ink/85"><Inline code={code}>{d.check.a}</Inline></p>
          ) : (
            <button className="mt-2 inline-flex items-center gap-1.5 font-sans text-[13px] text-muted hover:text-ink" onClick={() => setAnswer(true)}>
              <Eye className="h-3.5 w-3.5" /> Think first, then show the answer
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** "Made from the guide …", linking back to the guide in its own selection. Nothing if the guide is gone. */
export function MadeFromGuide({ guideId }: { guideId: string }) {
  const { project } = useProject();
  const g = useQuery({
    queryKey: ["guide", project.id, guideId],
    queryFn: () => get<GuideRead>(`/projects/${project.id}/guides/${guideId}`),
    retry: false,
  });
  if (!g.data) return null;
  return (
    <p className="mt-1 text-[13.5px] text-muted" data-made-from-guide>
      Made from the guide{" "}
      <Link to={guideHref(project.id, g.data)} className="text-accent hover:underline">{g.data.title}</Link>
    </p>
  );
}
