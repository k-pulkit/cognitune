import { pieceLabel, type CodePiece } from "./codePiece";
import { reading } from "./reading";
import { useCallback, useEffect, useRef, useState } from "react";

export interface HelpAt {
  file: string;
  /** Empty when it is about selected code. */
  name: string;
  line: number;
  piece?: CodePiece;
}

/** A question about the project, not about one name. `file` and `piece` are asked for as the question is sent. */
export interface HelpProject {
  project: true;
  file: () => string | undefined;
  /** The selected code it is about. */
  piece: () => CodePiece | null;
}

/** One question and its answer; the first has no question (the plain explanation). */
export interface HelpTurn {
  question?: string;
  /** The selected code a project question was about. */
  about?: string;
  text: string;
  /** Which agent answered. */
  by?: string;
}

/** The reading helper's answers about one name, streamed. `ask()` starts it; nothing runs before that. `start`: answers carried from another page. */
export function useHelper(projectId: string, at: HelpAt | HelpProject, start?: HelpTurn[]) {
  const [turns, setTurns] = useState<HelpTurn[]>(start ?? []);
  const first = useRef(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const key = "project" in at ? "project" : `${at.file}:${at.line}:${at.name}:${at.piece ? JSON.stringify(at.piece) : ""}`;
  const latest = useRef(at);
  latest.current = at;

  // Another name, or gone: stop the reply and start clean.
  useEffect(() => {
    setTurns(first.current ?? []);
    setError(null);
    setBusy(false);
    return () => {
      running.current?.abort();
      running.current = null;
    };
  }, [key]);

  const ask = useCallback(async (question?: string, said?: string) => {
    if (running.current) return;
    const at = latest.current;
    const piece = "project" in at ? at.piece() ?? undefined : at.piece;
    const about = "project" in at ? { project: true, file: at.file(), piece } : { file: at.file, name: at.name, line: at.line, piece };
    const label = "project" in at && piece ? `${piece.file.split("/").pop()} ${pieceLabel(piece)}` : undefined;
    const stop = (running.current = new AbortController());
    setBusy(true);
    setError(null);
    setTurns((t) => (question ? [...t, { question, about: label, text: "" }] : [{ text: "" }]));
    const live = () => running.current === stop;
    try {
      const r = await fetch(`/api/projects/${projectId}/helper`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: stop.signal,
        body: JSON.stringify({ ...about, question, said, diff: reading.diff ?? undefined }),
      });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `${r.status} ${r.statusText}`);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + value).split("\n");
        rest = lines.pop()!;
        for (const l of lines.filter(Boolean)) {
          const m = JSON.parse(l) as { text?: string; by?: string; error?: string; stopped?: boolean };
          if (!live()) return;
          if (m.error) throw new Error(m.error);
          if (m.stopped) throw new Error("Stopped: another question was asked");
          if (m.by) setTurns((t) => [...t.slice(0, -1), { ...t[t.length - 1], by: m.by }]);
          if (m.text) setTurns((t) => [...t.slice(0, -1), { ...t[t.length - 1], text: t[t.length - 1].text + m.text }]);
        }
      }
    } catch (e) {
      if (!live()) return;
      setTurns((t) => (t[t.length - 1]?.text ? t : t.slice(0, -1)));
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (live()) {
        running.current = null;
        setBusy(false);
      }
    }
  }, [projectId]);

  return { turns, busy, error, ask };
}
