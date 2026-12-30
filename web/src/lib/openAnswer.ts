import { useSyncExternalStore } from "react";
import type { CodeName } from "./codeNames";
import { keyOf } from "./codeNames";
import type { CodePiece } from "./codePiece";
import { HelpSession } from "./helpSession";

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
let open: OpenAnswer | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
function put(next: OpenAnswer | null) {
  if (open === next) return;
  open?.session.stop();
  open = next;
  listeners.forEach((f) => f());
}

/** Have the agent explain `card`; nothing happens when that is what is open. */
export function explain(projectId: string, card: CardAt): void {
  if (open?.projectId === projectId && idOf(open.card) === idOf(card)) return;
  const { at, file, piece } = card;
  const session = new HelpSession(projectId, () => (piece ? { file, name: "", line: piece.from, piece } : { file, name: at.name, line: at.line }));
  put({ projectId, card, session });
  void session.ask();
}
export const closeAnswer = () => put(null);
export const useOpenAnswer = (projectId: string): OpenAnswer | null => useSyncExternalStore(subscribe, () => (open?.projectId === projectId ? open : null));
