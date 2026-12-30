import type { DiffSpec } from "@core/types";
import type { CodePiece } from "./codePiece";

/**
 * The code on screen, for the ask bar, which lives outside the pages: the open file, the diff it is shown as,
 * how the page jumps, and the code selected in it. `tapped`: what was selected at the last Alt. `closeTop`
 * closes the answer or picked name on top of the code; false when there is none.
 */
export const reading: {
  file: string | null; diff: DiffSpec | null; go: ((path: string, line: number) => void) | null;
  selected: (() => CodePiece | null) | null; tapped: CodePiece | null; closeTop: (() => boolean) | null;
} = { file: null, diff: null, go: null, selected: null, tapped: null, closeTop: null };

const OPEN = "cognitune:ask";
/** Open the ask bar from a button. */
export const openAsk = () => window.dispatchEvent(new Event(OPEN));
export function onOpenAsk(f: () => void): () => void {
  window.addEventListener(OPEN, f);
  return () => window.removeEventListener(OPEN, f);
}
