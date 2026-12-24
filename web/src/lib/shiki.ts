import type { ThemeRegistration } from "shiki";
import { hex, type SyntaxTheme, type Tokens } from "@/lib/vscodeTheme";

/**
 * Shiki, loaded on first use (it is large), with the colour themes every read-only code view uses:
 * the file viewer, the diff and code blocks in lessons. They match the practice editor's themes
 * (CodeMirror's light default is close to One Light; dark is One Dark), so code looks the same
 * wherever it shows.
 */
let shikiPromise: Promise<typeof import("shiki")> | null = null;
export const shiki = () => (shikiPromise ??= import("shiki"));

export type CodeThemes = Record<"light" | "dark", string | ThemeRegistration>;
export const CODE_THEMES: CodeThemes = { light: "one-light", dark: "one-dark-pro" };

/** Shiki keeps themes by name, so each set of colours needs a name of its own. */
const names = new Map<string, string>();

/** VS Code's syntax colours as a Shiki theme. */
export function vscodeCodeTheme(syntax: SyntaxTheme, tokens: Tokens): ThemeRegistration {
  const fg = hex(tokens.ink);
  const bg = hex(tokens.bg);
  // As in VS Code, text no rule covers has the editor's colour, whatever a rule without a scope says.
  const rules = syntax.tokenColors.filter((r) => r.scope?.length);
  const key = JSON.stringify([fg, bg, rules]);
  const name = names.get(key) ?? `vscode-${names.size}`;
  names.set(key, name);
  return { name, type: syntax.type, fg, bg, colors: { "editor.foreground": fg, "editor.background": bg }, settings: [{ settings: { foreground: fg, background: bg } }, ...rules] };
}
