import { Fragment, type ComponentProps, useMemo } from "react";
import type { GuideNote } from "@core/types";
import type { CodeAnswer } from "@/lib/codeAnswers";
import { CodeAnswerRow } from "./CodeAnswerRow";
import { CodeView } from "./CodeView";
import { GuideNoteRow } from "./GuideNote";

type CodeProps = Omit<ComponentProps<typeof CodeView>, "firstLine" | "className">;

/**
 * A whole file with guide notes under their lines. CodeView draws a block of code as one piece of
 * HTML, so the file is cut after each line that has a note and the notes sit between the pieces.
 * Each piece is highlighted on its own: a comment that spans a cut loses its colour after it.
 */
export function NotedCode({ notes, flash, onJump, isFolded, onToggle, onAsk, askBusy, answers, ...code }: CodeProps & {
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
  const lines = useMemo(() => {
    const t = code.text.split("\n");
    // The empty string after a final newline is not a line (the server counts lines the same way).
    if (t.length > 1 && t[t.length - 1] === "") t.pop();
    return t;
  }, [code.text]);
  const pieces = useMemo(() => {
    const byLine = new Map<number, GuideNote[]>();
    for (const n of notes ?? []) {
      if (n.side === "new" && n.line >= 1 && n.line <= lines.length) byLine.set(n.line, [...(byLine.get(n.line) ?? []), n]);
    }
    const said = new Map<number, CodeAnswer[]>();
    for (const a of answers ?? []) if (a.line >= 1 && a.line <= lines.length) said.set(a.line, [...(said.get(a.line) ?? []), a]);
    const out: { from: number; text: string; after: GuideNote[]; said: CodeAnswer[] }[] = [];
    let from = 1;
    for (const line of [...new Set([...byLine.keys(), ...said.keys()])].sort((a, b) => a - b)) {
      out.push({ from, text: lines.slice(from - 1, line).join("\n"), after: byLine.get(line) ?? [], said: said.get(line) ?? [] });
      from = line + 1;
    }
    if (from <= lines.length || !out.length) out.push({ from, text: lines.slice(from - 1).join("\n"), after: [], said: [] });
    return out;
  }, [notes, answers, lines]);

  if (pieces.length === 1) return <CodeView {...code} />;
  return (
    <div className="noted-code">
      {pieces.map((p) => (
        // Keyed by the whole range: a piece whose end moved must not show its old code while it highlights.
        <Fragment key={`${p.from}-${p.text.length}`}>
          <CodeView {...code} text={p.text} firstLine={p.from} />
          {p.after.map((n) => (
            <GuideNoteRow key={n.id} note={n} folded={isFolded?.(n) ?? false} flash={flash?.id === n.id ? flash.n : undefined} onToggle={onToggle && (() => onToggle(n))} onJump={onJump} onAsk={onAsk && ((q) => onAsk(n, q))} askBusy={askBusy} />
          ))}
          {p.said.map((a) => <CodeAnswerRow key={a.id} answer={a} />)}
        </Fragment>
      ))}
    </div>
  );
}
