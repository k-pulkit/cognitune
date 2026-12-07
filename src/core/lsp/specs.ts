import { pathToFileURL } from "node:url";
import type { LspLanguage } from "./languages.js";
import { findPython } from "./env.js";

/** What a spec needs to know about the project it serves. */
export interface SessionContext {
  root: string;
  /** Folders the server treats as roots: the project root, or each repo in a folder of repos. */
  folders: string[];
}

/** How to get, start and configure one language server. */
export interface ServerSpec {
  lang: LspLanguage;
  /** Installed together into the managed folder, pinned. The first holds the binary. */
  packages: { name: string; version: string }[];
  bin: string;
  args: string[];
  /** Download size, for the install button. */
  sizeMb: number;
  /** Workspace folders sent in `initialize`. */
  folders(ctx: SessionContext): string[];
  initializationOptions?(ctx: SessionContext): unknown;
  /** The answer to `workspace/configuration` for one section, in the folder `scope` (absolute path). */
  settings(ctx: SessionContext, section: string, scope: string | null): unknown;
}

export const SPECS: Partial<Record<LspLanguage, ServerSpec>> = {
  python: {
    lang: "python",
    packages: [{ name: "pyright", version: "1.1.414" }],
    bin: "pyright-langserver",
    args: ["--stdio"],
    sizeMb: 34,
    // Each repo is its own folder, so each finds its own venv.
    folders: (ctx) => ctx.folders,
    settings(ctx, section, scope) {
      if (section === "python") {
        const py = findPython(ctx.root, scope ?? ctx.root);
        return py ? { pythonPath: py } : {};
      }
      if (section === "python.analysis") return { diagnosticMode: "openFilesOnly", autoSearchPaths: true };
      return null;
    },
  },
  typescript: {
    lang: "typescript",
    // typescript 7 is the native compiler, not yet supported by this server; 5.9 is the last JS release.
    packages: [{ name: "typescript-language-server", version: "6.1.0" }, { name: "typescript", version: "5.9.3" }],
    bin: "typescript-language-server",
    args: ["--stdio"],
    sizeMb: 26,
    // tsserver finds the nearest tsconfig.json per file, and the project's own `typescript` before ours.
    folders: (ctx) => [ctx.root],
    settings: () => null,
  },
};

export const uriOf = (path: string) => pathToFileURL(path).href;
