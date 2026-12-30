import { cardOf, linkCards } from "../../src/core/answer/cards";
import { linkifyCode, linkPart, parseCodeHref, resolveCited } from "../../src/core/answer/cites";

/** The answer's text as VS Code's comment boxes show it: markdown whose links run our commands. */

export const GO = "cognitune.help.go";
export const CLOSE = "cognitune.help.close";
export const SETTINGS = "cognitune.help.settings";

/** Where a link goes: a place in a file, or a box of the open answer by its key. */
export type GoTo = { file: string; line: number } | { box: string };

const run = (command: string, arg?: unknown) => `command:${command}${arg === undefined ? "" : `?${linkPart(JSON.stringify([arg]))}`}`;
export const goLink = (label: string, to: GoTo) => `[${label}](${run(GO, to)})`;
export const ESC = `Press **Esc** to [close](${run(CLOSE)})`;
export const settingsLink = `[Open Settings](${run(SETTINGS)})`;

/**
 * The agent read files nobody checked, and a picture's address can carry text away: no markdown for a box may load one.
 * The character in between is invisible, so code such as `a![0]` looks the same.
 */
export const noPictures = (md: string) => md.replace(/!(?=\[)/g, "!\u2060");

export interface TextIn {
  /** The project's files and folder, to find what a cited path means. */
  files: string[];
  root: string;
  /** The file the text is about. */
  file?: string;
  /** Cards of this answer, and the key of the box each is in. */
  cards?: number;
  cardKey?: (n: number) => string | undefined;
}

/** Links in `md` to code (`queue.ts:12`) and to cards (`[2]`) made to work in the editor. */
export function helpText(md: string, t: TextIn): string {
  const linked = linkifyCode(t.cards ? linkCards(md, t.cards) : md, (p) => resolveCited(p, t.files, t.root, t.file), t.file, true);
  // Cards named one after the other ("[2][3]") would read as one word.
  return linked.replace(/(\]\(card:[^)\s]*\)),?[ \t]*(?=\[[^\]\n]*\]\(card:)/g, "$1, ").replace(/\]\(((?:code|card):[^)\s]*)\)/g, (all, href: string) => {
    const code = parseCodeHref(href);
    if (code) return `](${run(GO, { file: code.file, line: code.from } satisfies GoTo)})`;
    const box = t.cardKey?.(cardOf(href) ?? 0);
    return box ? `](${run(GO, { box } satisfies GoTo)})` : "]";
  });
}
