import { Fragment, type ComponentProps, useMemo } from "react";
import type { GuideNote } from "@core/types";
import type { CodeAnswer } from "@/lib/codeAnswers";
import { useCodeLines } from "@/lib/codeLines";
import { plainLines } from "@/lib/htmlLines";
import { CodeAnswerRow } from "./CodeAnswerRow";
import { CodeLines, type CodeView } from "./CodeView";
import { GuideNoteRow } from "./GuideNote";

type CodeProps = Omit<ComponentProps<typeof CodeView>, "firstLine" | "className">;

/**
 * A whole file with guide notes under their lines. Code is drawn as one piece of HTML, so the file is
 * cut after each line that has a note and the notes sit between the pieces. It is coloured whole, before
 * the cuts.
 */
export function NotedCode({ notes, flash, onJump, isFolded, onToggle, onAsk, askBusy, answers, text, lang, ...code }: CodeProps & {
  /** The helper's answers, under their lines. */
  answers?: CodeAnswer[];
  notes?: GuideNote[];
  flash?: { id: string; n: number };
  onJump?: (id: string) => void;
  isFolded?: (n: GuideNote) => boolean;
  onToggle?: (n: GuideNote) => void;
  onAsk?: (n: GuideNote, question: string) => void;
  askBusy?: boolean;
}) {
  const coloured = useCodeLines(text, lang);
  const whole = useMemo(() => coloured ?? plainLines(text), [coloured, text]);
  // The empty string after a final newline is not a line (the server counts lines the same way).
  const lines = useMemo(() => (whole.length > 1 && whole[whole.length - 1] === "" ? whole.slice(0, -1) : whole), [whole]);
  const pieces = useMemo(() => {
    const byLine = new Map<number, GuideNote[]>();
    for (const n of notes ?? []) {
      if (n.side === "new" && n.line >= 1 && n.line <= lines.length) byLine.set(n.line, [...(byLine.get(n.line) ?? []), n]);
    }
    const said = new Map<number, CodeAnswer[]>();
    for (const a of answers ?? []) if (a.line >= 1 && a.line <= lines.length) said.set(a.line, [...(said.get(a.line) ?? []), a]);
    const out: { from: number; lines: string[]; after: GuideNote[]; said: CodeAnswer[] }[] = [];
    let from = 1;
    for (const line of [...new Set([...byLine.keys(), ...said.keys()])].sort((a, b) => a - b)) {
      out.push({ from, lines: lines.slice(from - 1, line), after: byLine.get(line) ?? [], said: said.get(line) ?? [] });
      from = line + 1;
    }
    if (from <= lines.length || !out.length) out.push({ from, lines: lines.slice(from - 1), after: [], said: [] });
    return out;
  }, [notes, answers, lines]);

  if (pieces.length === 1) return <CodeLines {...code} lines={whole} />;
  return (
    <div className="noted-code">
      {pieces.map((p) => (
        <Fragment key={p.from}>
          <CodeLines {...code} lines={p.lines} firstLine={p.from} />
          {p.after.map((n) => (
            <GuideNoteRow key={n.id} note={n} folded={isFolded?.(n) ?? false} flash={flash?.id === n.id ? flash.n : undefined} onToggle={onToggle && (() => onToggle(n))} onJump={onJump} onAsk={onAsk && ((q) => onAsk(n, q))} askBusy={askBusy} />
          ))}
          {p.said.map((a) => <CodeAnswerRow key={a.id} answer={a} />)}
        </Fragment>
      ))}
    </div>
  );
}
