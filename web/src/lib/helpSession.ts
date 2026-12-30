import { useSyncExternalStore } from "react";
import { readHelp } from "@core/helpStream";
import { pieceLabel, type CodePiece } from "./codePiece";
import { reading } from "./reading";

/** One question and its answer; the first has no question (the plain explanation). */
export interface HelpTurn {
  question?: string;
  /** The selected code a project question was about. */
  about?: string;
  text: string;
  /** Which agent answered. */
  by?: string;
}

/** What is asked about: a name in a file or selected code (`name` is then empty), or the project. */
export type HelpAbout =
  | { file: string; name: string; line: number; piece?: CodePiece }
  | { project: true; file?: string; piece?: CodePiece };

export interface HelpState {
  turns: HelpTurn[];
  busy: boolean;
  error: string | null;
}
const NONE: HelpState = { turns: [], busy: false, error: null };

/**
 * A conversation with the reading helper. It lives outside the page that shows it, so an answer goes on
 * while the reader is on another page. Nothing runs before `ask()`; `stop()` ends the reply being written.
 */
export class HelpSession {
  state = NONE;
  private running: AbortController | null = null;
  private readonly listeners = new Set<() => void>();

  /** `about` is read as each question is sent. */
  constructor(private readonly projectId: string, private readonly about: () => HelpAbout) {}

  readonly subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };

  private set(next: Partial<HelpState>) {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((f) => f());
  }

  stop() {
    this.running?.abort();
    this.running = null;
    if (this.state.busy) this.set({ busy: false });
  }

  /** `said`: the answer a follow-up question is about. */
  readonly ask = async (question?: string, said?: string): Promise<void> => {
    if (this.running) return;
    const about = this.about();
    const label = "project" in about && about.piece ? `${about.piece.file.split("/").pop()} ${pieceLabel(about.piece)}` : undefined;
    const stop = (this.running = new AbortController());
    const live = () => this.running === stop;
    this.set({ busy: true, error: null, turns: question ? [...this.state.turns, { question, about: label, text: "" }] : [{ text: "" }] });
    try {
      const r = await fetch(`/api/projects/${this.projectId}/helper`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: stop.signal,
        body: JSON.stringify({ ...about, question, said, diff: reading.diff ?? undefined }),
      });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `${r.status} ${r.statusText}`);
      await readHelp(r.body, (m) => {
        if (!live()) return;
        const last = this.state.turns[this.state.turns.length - 1];
        this.set({ turns: [...this.state.turns.slice(0, -1), { ...last, by: m.by ?? last.by, text: last.text + (m.text ?? "") }] });
      });
    } catch (e) {
      if (!live()) return;
      const { turns } = this.state;
      this.set({ turns: turns[turns.length - 1]?.text ? turns : turns.slice(0, -1), error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (live()) {
        this.running = null;
        this.set({ busy: false });
      }
    }
  };
}

const noop = () => () => {};
export const useHelpState = (s: HelpSession | null): HelpState => useSyncExternalStore(s?.subscribe ?? noop, () => s?.state ?? NONE);
