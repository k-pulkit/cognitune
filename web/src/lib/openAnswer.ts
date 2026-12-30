import { keyOf, type CodeName } from "./codeNames";
import type { CodePiece } from "./codePiece";
import { HelpSession } from "./helpSession";
import { store } from "./store";

/** A name (or selected code) a card is open for. */
export interface CardAt {
  at: CodeName;
  /** The name's box, in window pixels. */
  box: { left: number; top: number; bottom: number };
  /** The name's file, and how many lines it has: an explanation stays while the reader goes to other files. */
  file: string;
  lines: number;
  /** Selected code, in place of a name: `at` is then only its last line. */
  piece?: CodePiece;
}
export const idOf = (h: CardAt) => `${h.file}:${h.piece ? `piece:${h.piece.from}:${h.piece.start}-${h.piece.to}:${h.piece.end}` : keyOf(h.at)}`;

/**
 * The open Alt answer. There is one, and it belongs to the project, not to a page: it stays through
 * switches between files and pages until it is closed or another takes its place.
 */
export interface OpenAnswer {
  projectId: string;
  card: CardAt;
  session: HelpSession;
}
const open = store<OpenAnswer | null>(null);
function put(next: OpenAnswer | null) {
  if (open.get() !== next) open.get()?.session.stop();
  open.set(next);
}

/** Have the agent explain `card`; nothing happens when that is what is open, unless its answer failed. */
export function explain(projectId: string, card: CardAt): void {
  const now = open.get();
  if (now?.projectId === projectId && idOf(now.card) === idOf(card) && !now.session.state.get().error) return;
  const { at, file, piece } = card;
  const session = new HelpSession(projectId, () => (piece ? { file, name: "", line: piece.from, piece } : { file, name: at.name, line: at.line }));
  put({ projectId, card, session });
  void session.ask();
}
/** Close this project's answer; one left open in another project stays there. */
export function closeAnswer(projectId: string): void {
  if (open.get()?.projectId === projectId) put(null);
}
export const openAnswer = open.get;
export function useOpenAnswer(projectId: string): OpenAnswer | null {
  const now = open.use();
  return now?.projectId === projectId ? now : null;
}
