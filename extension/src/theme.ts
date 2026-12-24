import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * The active theme's syntax colours. VS Code has no API for them (only the UI colours reach a
 * webview), so this finds the theme's file among the installed extensions and reads it. No `vscode`
 * import: everything comes in as arguments, so it can be tested.
 */

/** The UI colours the app maps to its own (web/src/lib/vscodeTheme.ts), as `--vscode-<id>` names. */
export const COLOR_IDS = [
  "editor-background", "editor-foreground", "foreground", "sideBar-background", "activityBar-background", "statusBar-background",
  "editorWidget-background", "list-hoverBackground", "contrastBorder", "panel-border", "sideBar-border", "editorGroup-border", "widget-border",
  "descriptionForeground", "disabledForeground", "textLink-foreground", "focusBorder", "button-background",
  "gitDecoration-addedResourceForeground", "testing-iconPassed", "terminal-ansiGreen",
  "editorWarning-foreground", "gitDecoration-modifiedResourceForeground", "terminal-ansiYellow",
  "editorError-foreground", "errorForeground", "terminal-ansiRed",
  "list-activeSelectionBackground", "list-inactiveSelectionBackground", "editor-selectionBackground",
];

export interface TokenRule {
  name?: string;
  scope?: string | string[];
  settings: { foreground?: string; background?: string; fontStyle?: string };
}
export interface SyntaxTheme {
  name: string;
  type: "light" | "dark";
  colors: Record<string, string>;
  tokenColors: TokenRule[];
}
/** One entry of an extension's `contributes.themes`, with the extension's folder. */
export interface ThemeEntry {
  id?: string;
  label?: string;
  uiTheme?: string;
  path: string;
  root: string;
}

/** JSON with comments and trailing commas, as theme files are written. Strings are left alone. */
export function parseJsonc(text: string): unknown {
  const bare = text.replace(/^\uFEFF/, "").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n\r]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? "");
  return JSON.parse(bare.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, s) => s ?? ""));
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isRule = (x: unknown): x is TokenRule => isObject(x) && isObject(x.settings);

/** A theme file with the files it includes: the included rules first, so the theme's own win. */
function readFile(file: string, seen: Set<string>): { colors: Record<string, string>; tokenColors: TokenRule[] } {
  if (seen.has(file)) throw new Error(`${file} includes itself`);
  seen.add(file);
  const json = parseJsonc(readFileSync(file, "utf8"));
  const at = (p: string) => resolve(dirname(file), p);
  // `tokenColors` may name another file that holds only the list.
  if (Array.isArray(json)) return { colors: {}, tokenColors: json.filter(isRule) };
  if (!isObject(json)) throw new Error(`${file} is not a theme`);
  const base = typeof json.include === "string" ? readFile(at(json.include), seen) : { colors: {}, tokenColors: [] };
  const own = json.tokenColors ?? json.settings;
  const rules = typeof own === "string" ? readFile(at(own), seen).tokenColors : Array.isArray(own) ? own.filter(isRule) : [];
  const colors = Object.fromEntries(Object.entries(isObject(json.colors) ? json.colors : {}).filter((e): e is [string, string] => typeof e[1] === "string"));
  return { colors: { ...base.colors, ...colors }, tokenColors: [...base.tokenColors, ...rules] };
}

/** The simple names of `editor.tokenColorCustomizations` and the scopes VS Code gives them. */
const GROUPS: Record<string, string[]> = {
  comments: ["comment", "punctuation.definition.comment"],
  strings: ["string", "meta.embedded.assembly"],
  keywords: ["keyword - keyword.operator", "keyword.control", "storage", "storage.type"],
  numbers: ["constant.numeric"],
  types: ["entity.name.type", "entity.name.class", "support.type", "support.class"],
  functions: ["entity.name.function", "support.function"],
  variables: ["variable", "entity.name.variable"],
};

/** "[Monokai]", "[Abyss][Red]" and "[*Dark*]" sections apply to the themes they name. */
function sectionFits(key: string, names: string[]): boolean {
  return [...key.matchAll(/\[([^\]]+)\]/g)].some(([, want]) => {
    const re = new RegExp(`^${want.split("*").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
    return names.some((n) => re.test(n));
  });
}

/** The user's own token colours from settings, as rules to put after the theme's. */
export function overrides(custom: unknown, names: string[]): TokenRule[] {
  if (!isObject(custom)) return [];
  const rules: TokenRule[] = [];
  const add = (o: Record<string, unknown>) => {
    for (const [group, scope] of Object.entries(GROUPS)) {
      const v = o[group];
      const settings = typeof v === "string" ? { foreground: v } : isObject(v) ? (v as TokenRule["settings"]) : undefined;
      if (settings) rules.push({ scope, settings });
    }
    if (Array.isArray(o.textMateRules)) rules.push(...o.textMateRules.filter(isRule));
  };
  add(custom);
  for (const [k, v] of Object.entries(custom)) if (k.startsWith("[") && isObject(v) && sectionFits(k, names)) add(v);
  return rules;
}

/** The `uiTheme` of a theme for each `ColorThemeKind` (1 light, 2 dark, 3 and 4 high contrast). */
const UI_THEME: Record<number, string> = { 1: "vs", 2: "vs-dark", 3: "hc-black", 4: "hc-light" };

/**
 * The entry of the theme on screen. `wanted` holds the names from settings, most likely first; VS Code
 * may be using the preferred light, dark or high-contrast one, so the first that fits `kind` is it.
 */
export function findTheme(entries: ThemeEntry[], wanted: (string | undefined)[], kind: number): ThemeEntry | undefined {
  for (const name of wanted) {
    if (!name) continue;
    // Newer VS Code dropped "Default " from the names of its own themes; settings may hold the old one.
    const names = [name, name.replace(/^Default /, ""), `Default ${name}`];
    for (const n of names) {
      const hit = entries.find((e) => (e.id === n || e.label === n) && (e.uiTheme ?? "vs-dark") === UI_THEME[kind]);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** The theme's syntax colours, or null when its file cannot be read (the app then uses its own). */
export function readSyntax(entry: ThemeEntry | undefined, custom: unknown): SyntaxTheme | null {
  if (!entry || !/\.jsonc?$/i.test(entry.path)) return null;
  try {
    const { colors, tokenColors } = readFile(resolve(entry.root, entry.path), new Set());
    const names = [entry.id, entry.label].filter((n): n is string => !!n);
    const type = entry.uiTheme === "vs" || entry.uiTheme === "hc-light" ? "light" : "dark";
    const rules = [...tokenColors, ...overrides(custom, names)];
    if (!rules.length) return null;
    // Only the two colours the highlighter needs: the rest of the UI comes from the webview.
    const keep = Object.fromEntries(["editor.foreground", "editor.background"].flatMap((k) => (colors[k] ? [[k, colors[k]]] : [])));
    return { name: names[0] ?? "theme", type, colors: keep, tokenColors: rules };
  } catch {
    return null;
  }
}
