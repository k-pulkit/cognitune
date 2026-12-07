/**
 * The languages cognitune runs a language server for. Pure data, shared by the server and the web
 * app: this is the one list; nothing else writes the languages out again.
 */

export type LspLanguage = "python" | "typescript" | "yaml";

export interface LanguageInfo {
  id: LspLanguage;
  label: string;
  /** LSP languageId per file extension. */
  languageIds: Record<string, string>;
}

export const LANGUAGES: readonly LanguageInfo[] = [
  { id: "python", label: "Python", languageIds: { ".py": "python", ".pyi": "python" } },
  {
    id: "typescript",
    label: "TypeScript",
    languageIds: {
      ".ts": "typescript", ".mts": "typescript", ".cts": "typescript", ".tsx": "typescriptreact",
      ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "javascriptreact",
    },
  },
  { id: "yaml", label: "YAML", languageIds: { ".yaml": "yaml", ".yml": "yaml" } },
];

export function languageOf(path: string): { lang: LspLanguage; languageId: string } | null {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = path.slice(dot).toLowerCase();
  for (const l of LANGUAGES) if (l.languageIds[ext]) return { lang: l.id, languageId: l.languageIds[ext] };
  return null;
}

export function isLspLanguage(s: string): s is LspLanguage {
  return LANGUAGES.some((l) => l.id === s);
}

/** What the server reports for each language. */
export type LspStatus =
  | { state: "ready"; command: string }
  | { state: "missing"; installable: boolean; sizeMb: number }
  | { state: "installing"; jobId: string }
  | { state: "disabled" };
