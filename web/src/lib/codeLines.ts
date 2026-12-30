import { useEffect, useState } from "react";
import type { BundledLanguage } from "shiki";
import { linesOfHtml } from "./htmlLines";
import { type CodeThemes, shiki } from "./shiki";
import { useCodeThemes } from "./theme";

/**
 * A text's lines as coloured HTML. The whole text is coloured in one go, so a comment or string over many
 * lines is read right, and the result is kept: marking a line, or drawing the text in pieces with notes
 * between them, never runs the highlighter again (it takes seconds on a long file).
 */

/** Plain text above this size; the highlighter gets slow on huge files. */
const MAX_LINES = 4000;
/** Texts kept, the ones used last. */
const KEPT = 40;
const ALIAS: Record<string, string> = { docker: "dockerfile", make: "makefile" };

const kept = new Map<string, Promise<string[] | null>>();
const ready = new Map<string, string[] | null>();

async function colour(text: string, lang: string, themes: CodeThemes): Promise<string[] | null> {
  const s = await shiki();
  const language = (ALIAS[lang] ?? lang) as BundledLanguage;
  if (!(language in s.bundledLanguages)) return null;
  return linesOfHtml(await s.codeToHtml(text, { lang: language, themes, defaultColor: false }));
}

function load(key: string, text: string, lang: string, themes: CodeThemes): Promise<string[] | null> {
  const old = kept.get(key);
  kept.delete(key);
  const p = old ?? colour(text, lang, themes).catch(() => null).then((lines) => {
    if (kept.has(key)) ready.set(key, lines);
    return lines;
  });
  kept.set(key, p);
  for (const k of kept.keys()) {
    if (kept.size <= KEPT) break;
    kept.delete(k);
    ready.delete(k);
  }
  return p;
}

const nameOf = (t: CodeThemes["light"]) => (typeof t === "string" ? t : t.name);

/** Null while it is being coloured, and for text that is not: draw `plainLines` (htmlLines.ts) then. */
export function useCodeLines(text: string, lang: string): string[] | null {
  const themes = useCodeThemes();
  const plain = lang === "text" || !text || text.split("\n").length > MAX_LINES;
  const key = plain ? "" : `${lang}\n${nameOf(themes.light)}\n${nameOf(themes.dark)}\n${text}`;
  const [got, setGot] = useState<{ key: string; lines: string[] | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    void load(key, text, lang, themes).then((lines) => live && setGot({ key, lines }));
    return () => {
      live = false;
    };
    // `key` holds the text, the language and the themes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return got?.key === key ? got.lines : ready.get(key) ?? null;
}
