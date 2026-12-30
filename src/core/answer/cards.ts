import { PATH, SPAN } from "./cites.js";

/** One part of an answer about the project: a place in the code and what it does there. */
export interface AskCard {
  title: string;
  /** The cited path as written, and its lines. */
  path?: string;
  from?: number;
  to?: number;
  text: string;
}

/** The line under a card's title. Here a path may also have no ending, when it has a folder: `docker/Dockerfile:3`. */
const REF = new RegExp(`^\\s*[\`*(]*(${PATH}|[\\w@.+-]*/[\\w@./+-]+):${SPAN}[\`*)]*\\s*$`);

/** An answer as its opening words and its cards ("## title", a "path:from-to" line, the text). Safe on half an answer. */
export function splitCards(answer: string): { intro: string; cards: AskCard[] } {
  const [intro, ...parts] = answer.split(/^##\s+/m);
  const cards = parts.map((p): AskCard => {
    const [title, ...rest] = p.split("\n");
    const i = rest.findIndex((l) => l.trim());
    const m = i >= 0 ? REF.exec(rest[i]) : null;
    const from = m ? Number(m[2]) : undefined;
    return {
      title: title.replace(/^\[?\d+[\].):]*\s+/, "").trim(),
      ...(m && from ? { path: m[1], from, to: Math.max(from, Number(m[3] ?? from)) } : {}),
      text: (m ? rest.slice(i + 1) : rest).join("\n").trim(),
    };
  });
  // The last heading may still be a "#" or "##" on its own.
  return { intro: intro.replace(/\n#+\s*$/, "").trim(), cards };
}

/** "[2]" in the text becomes a link to card 2 (`card:2`), when there is one. */
export const linkCards = (text: string, count: number) =>
  text.replace(/\[(\d+)\](?!\()/g, (all, n) => (Number(n) >= 1 && Number(n) <= count ? `[card ${n}](card:${n})` : all));
/** The card number a link made by linkCards points at. */
export const cardOf = (href: string | undefined) => Number(/^card:(\d+)$/.exec(href ?? "")?.[1] ?? 0) || null;
