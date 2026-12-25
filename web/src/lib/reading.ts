import type { DiffSpec } from "@core/types";

/** The code on screen, for the ask bar, which lives outside the pages: the open file, the diff it is shown as, and how the page jumps. */
export const reading: { file: string | null; diff: DiffSpec | null; go: ((path: string, line: number) => void) | null } = { file: null, diff: null, go: null };

const OPEN = "cognitune:ask";
/** Open the ask bar from a button. */
export const openAsk = () => window.dispatchEvent(new Event(OPEN));
export function onOpenAsk(f: () => void): () => void {
  window.addEventListener(OPEN, f);
  return () => window.removeEventListener(OPEN, f);
}
