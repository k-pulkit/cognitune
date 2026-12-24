/**
 * VS Code's theme as this app's colours. The extension's panel sends the theme's `--vscode-*`
 * variables; `tokensFrom` turns them into the tokens of index.css. Themes are written for VS Code's
 * own layout, so a colour that would be hard to read here is moved until it is readable.
 */

export type Rgb = [number, number, number];
export type VsKind = "light" | "dark" | "hc-dark" | "hc-light";
export type VsColors = Record<string, string>;
export const isDarkKind = (k: VsKind) => k === "dark" || k === "hc-dark";

/** "#rgb", "#rrggbb(aa)" and "rgb(a)(...)" as [r, g, b, alpha]. */
export function parseColor(s: string | undefined): [number, number, number, number] | undefined {
  const t = s?.trim();
  if (!t) return undefined;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(t)?.[1];
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const h = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  const p = /^rgba?\(([^)]+)\)$/i.exec(t)?.[1].split(/[\s,/]+/).filter(Boolean);
  if (!p || p.length < 3) return undefined;
  const v = p.map((x) => (x.endsWith("%") ? parseFloat(x) / 100 : parseFloat(x)));
  if (v.some(Number.isNaN)) return undefined;
  return [v[0], v[1], v[2], v[3] ?? 1];
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `c`, moved toward `to` in small steps until it reaches `min` contrast on every background. */
function readable(c: Rgb, on: Rgb[], min: number, to: Rgb): Rgb {
  for (let t = 0; t < 1; t += 0.05) {
    const v = mix(c, to, t);
    if (on.every((b) => contrast(v, b) >= min)) return v;
  }
  return to;
}

export const TOKENS = ["bg", "panel", "raised", "side", "rail", "sel", "status", "line", "ink", "muted", "accent", "accent-ink", "good", "warn", "bad"] as const;
export type Tokens = Record<(typeof TOKENS)[number], Rgb>;

export function tokensFrom(vars: VsColors, kind: VsKind): Tokens {
  const dark = isDarkKind(kind);
  const pole: Rgb = dark ? [255, 255, 255] : [0, 0, 0];
  const raw = (id: string) => parseColor(vars[id]);
  const bg: Rgb = (raw("editor-background")?.slice(0, 3) as Rgb) ?? (dark ? [31, 31, 31] : [255, 255, 255]);
  /** The first of these the theme sets, flattened onto `under`. Fully transparent counts as not set. */
  const pick = (under: Rgb, ...ids: string[]): Rgb | undefined => {
    for (const id of ids) {
      const c = raw(id);
      if (c && c[3] > 0.02) return mix(under, [c[0], c[1], c[2]], c[3]);
    }
    return undefined;
  };
  // Text is one token for every surface, so a surface it cannot be read on is swapped for a safe one.
  const ink = readable(pick(bg, "editor-foreground", "foreground") ?? pole, [bg], 5, pole);
  // So is one far from the background (Light+'s blue status bar): grey text and links must work on all of them.
  const fits = (c: Rgb | undefined, or: Rgb) => (c && contrast(ink, c) >= 4.5 && contrast(c, bg) < 2 ? c : or);
  const side = fits(pick(bg, "sideBar-background"), bg);
  const rail = fits(pick(side, "activityBar-background"), side);
  const status = fits(pick(side, "statusBar-background"), side);

  let raised = fits(pick(bg, "editorWidget-background", "list-hoverBackground"), bg);
  if (contrast(raised, bg) < 1.06) raised = mix(bg, ink, 0.08);
  const surfaces = [bg, side, rail, status, raised];

  // High contrast draws its shapes with borders, so there the border must be seen.
  const hc = kind.startsWith("hc");
  let line = pick(bg, "contrastBorder", "panel-border", "sideBar-border", "editorGroup-border", "widget-border") ?? mix(bg, ink, 0.15);
  line = readable(line, [bg, side], hc ? 3 : 1.2, ink);
  // Elsewhere it goes round every card here, so a bright one (Dracula's purple) is toned down.
  for (let t = 0.1; !hc && t < 1 && contrast(line, bg) > 2.5; t += 0.1) line = mix(line, bg, 0.1);

  // Many themes give descriptions the text's own colour; here grey text must look secondary.
  const grey = pick(bg, "descriptionForeground", "disabledForeground");
  const muted = readable(grey && contrast(ink, bg) / contrast(grey, bg) >= 1.25 ? grey : mix(ink, bg, 0.3), surfaces, 3.5, ink);
  const accent = readable(pick(bg, "textLink-foreground", "focusBorder", "button-background") ?? [55, 148, 255], surfaces, 3.5, ink);
  const white: Rgb = [255, 255, 255];
  const black: Rgb = [0, 0, 0];
  const accentInk = contrast(white, accent) >= 3.5 || contrast(white, accent) >= contrast(black, accent) ? white : black;
  const good = readable(pick(bg, "gitDecoration-addedResourceForeground", "testing-iconPassed", "terminal-ansiGreen") ?? [80, 160, 80], surfaces, 3, ink);
  const warn = readable(pick(bg, "editorWarning-foreground", "gitDecoration-modifiedResourceForeground", "terminal-ansiYellow") ?? [190, 140, 30], surfaces, 3, ink);
  const bad = readable(pick(bg, "editorError-foreground", "errorForeground", "terminal-ansiRed") ?? [220, 60, 60], surfaces, 3, ink);

  // The selected row's text is `ink` (white in dark themes).
  const onSel = dark ? white : ink;
  // The row also holds change counts and grey text, so a mid-tone selection does not fit.
  const okSel = (c: Rgb | undefined) => c && contrast(onSel, c) >= 4.5 && contrast(c, side) >= 1.08 && [good, bad, muted].every((x) => contrast(x, c) >= 2);
  const sel = [pick(side, "list-activeSelectionBackground"), pick(side, "list-inactiveSelectionBackground"), pick(side, "editor-selectionBackground")].find(okSel)
    ?? [0.35, 0.25, 0.15].map((t) => mix(side, accent, t)).find(okSel) ?? mix(side, ink, 0.12);

  return { bg, panel: bg, raised, side, rail, sel, status, line, ink, muted, accent, "accent-ink": accentInk, good, warn, bad };
}

export const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** The syntax colours the extension read from the theme's file (a Shiki / TextMate theme). */
export interface SyntaxTheme {
  name: string;
  type: "light" | "dark";
  colors: Record<string, string>;
  tokenColors: { scope?: string | string[]; settings: { foreground?: string; fontStyle?: string } }[];
}

export function isSyntaxTheme(x: unknown): x is SyntaxTheme {
  const t = x as SyntaxTheme | null;
  return !!t && typeof t === "object" && typeof t.name === "string" && Array.isArray(t.tokenColors) && (t.type === "light" || t.type === "dark");
}

/** The colour a theme gives one scope: the most specific rule that covers it, the last one on a tie. */
export function scopeColor(theme: SyntaxTheme, scope: string): { color?: string; fontStyle?: string } {
  let best = -1;
  let found: { color?: string; fontStyle?: string } = {};
  for (const r of theme.tokenColors) {
    const scopes = (Array.isArray(r.scope) ? r.scope : (r.scope ?? "").split(",")).map((s) => s.trim());
    for (const s of scopes) {
      if (!s || !(scope === s || scope.startsWith(`${s}.`)) || s.length < best || !r.settings.foreground) continue;
      best = s.length;
      found = { color: r.settings.foreground, fontStyle: r.settings.fontStyle };
    }
  }
  return found;
}
