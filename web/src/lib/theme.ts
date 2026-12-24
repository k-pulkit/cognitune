import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { embedded } from "@/lib/embedded";
import { CODE_THEMES, type CodeThemes, vscodeCodeTheme } from "@/lib/shiki";
import { isDarkKind, isSyntaxTheme, type SyntaxTheme, TOKENS, type Tokens, tokensFrom, type VsColors, type VsKind } from "@/lib/vscodeTheme";

/** "vscode" is offered only inside VS Code, where it is the default. */
export type ThemePref = "light" | "dark" | "system" | "vscode";
export const THEME_LABEL: Record<ThemePref, string> = { vscode: "VS Code", system: "System", light: "Light", dark: "Dark" };
/** The choices, in the order the status bar button goes through them. */
export const THEME_CHOICES: ThemePref[] = embedded ? ["vscode", "system", "light", "dark"] : ["system", "light", "dark"];

/** What the page shows now. A new object on every change, so it can be an effect's dependency. */
export interface Look {
  pref: ThemePref;
  dark: boolean;
  /** Set while the page has VS Code's colours. */
  tokens: Tokens | null;
  syntax: SyntaxTheme | null;
}

// The panel has its own key: "cognitune.theme" was written even when nobody chose, so its "system"
// does not count as a choice there. Light and dark do.
const KEY = embedded ? "cognitune.theme.panel" : "cognitune.theme";
/** The last VS Code colours, for the first paint (index.html), before the panel sends them again. */
const LAST = "cognitune.theme.vscode";

function readPref(): ThemePref {
  try {
    const own = localStorage.getItem(KEY) as ThemePref | null;
    if (own && THEME_CHOICES.includes(own)) return own;
    const old = localStorage.getItem("cognitune.theme");
    if (embedded) return old === "light" || old === "dark" ? old : "vscode";
  } catch {
    /* no storage: the default */
  }
  return embedded ? "vscode" : "system";
}

const media = () => window.matchMedia("(prefers-color-scheme: dark)");
let ui: { kind: VsKind; tokens: Tokens } | null = null;
let syntax: SyntaxTheme | null = null;
let look: Look | null = null;
const listeners = new Set<() => void>();

function compute(pref: ThemePref): Look {
  if (pref === "vscode" && ui) {
    const dark = isDarkKind(ui.kind);
    // A theme of the other kind is the one before the change, or a guess that was wrong.
    return { pref, dark, tokens: ui.tokens, syntax: syntax && (syntax.type === "dark") === dark ? syntax : null };
  }
  return { pref, dark: pref === "dark" || (pref !== "light" && media().matches), tokens: null, syntax: null };
}

function apply(next: Look) {
  look = next;
  const el = document.documentElement;
  el.classList.toggle("dark", next.dark);
  for (const t of TOKENS) {
    if (next.tokens) el.style.setProperty(`--${t}`, next.tokens[t].join(" "));
    else el.style.removeProperty(`--${t}`);
  }
  for (const l of [...listeners]) l();
}

function current(): Look {
  if (!look) {
    look = compute(readPref());
    media().addEventListener("change", () => apply(compute(current().pref)));
  }
  return look;
}

export function setThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* ignore */
  }
  apply(compute(pref));
}

/** The theme's UI colours, from the panel. */
export function setVsCodeColors(kind: unknown, colors: unknown) {
  if (typeof kind !== "string" || !["light", "dark", "hc-dark", "hc-light"].includes(kind) || !colors || typeof colors !== "object") return;
  ui = { kind: kind as VsKind, tokens: tokensFrom(colors as VsColors, kind as VsKind) };
  try {
    localStorage.setItem(LAST, JSON.stringify({ dark: isDarkKind(ui.kind), tokens: Object.fromEntries(TOKENS.map((t) => [t, ui!.tokens[t].join(" ")])) }));
  } catch {
    /* ignore */
  }
  if (current().pref === "vscode") apply(compute("vscode"));
}

/** The theme's syntax colours, from the extension; null when it could not read them. */
export function setVsCodeSyntax(theme: unknown) {
  syntax = isSyntaxTheme(theme) ? theme : null;
  if (current().pref === "vscode") apply(compute("vscode"));
}

export function useLook(): Look {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, current);
}

/** Theme preference in localStorage (a per-browser convenience), applied as the `dark` class. */
export function useTheme() {
  return { pref: useLook().pref, setPref: setThemePref };
}

/** True while the page shows the dark theme; follows changes. */
export function useIsDark(): boolean {
  return useLook().dark;
}

/** Shiki's themes for every read-only code view: VS Code's syntax colours when the page has them. */
export function useCodeThemes(): CodeThemes {
  const { syntax: s, tokens } = useLook();
  return useMemo(() => {
    if (!s || !tokens) return CODE_THEMES;
    const t = vscodeCodeTheme(s, tokens);
    return { light: t, dark: t };
  }, [s, tokens]);
}

export type ReadingFont = "serif" | "sans";

function readFont(): ReadingFont {
  try {
    return localStorage.getItem("cognitune.readingFont2") === "sans" ? "sans" : "serif";
  } catch {
    return "serif";
  }
}

/** Set the long-form font on <html> (data-read), before the first paint. */
export function applyReadingFont(f: ReadingFont = readFont()) {
  document.documentElement.dataset.read = f;
}

/** Reading font preference in localStorage (a per-browser convenience). */
export function useReadingFont() {
  const [font, setFont] = useState<ReadingFont>(readFont);
  useEffect(() => {
    try {
      localStorage.setItem("cognitune.readingFont2", font);
    } catch {
      /* ignore */
    }
    applyReadingFont(font);
  }, [font]);
  return { font, setFont };
}
