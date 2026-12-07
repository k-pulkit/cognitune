import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { YamlSchema } from "../types.js";
import type { LspLanguage } from "./languages.js";
import { findPython } from "./env.js";

/** What a spec needs to know about the project it serves. */
export interface SessionContext {
  root: string;
  /** Folders the server treats as roots: the project root, or each repo in a folder of repos. */
  folders: string[];
  /** The project's own YAML schemas. */
  yamlSchemas?: YamlSchema[];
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
  yaml: {
    lang: "yaml",
    packages: [{ name: "yaml-language-server", version: "2.0.0" }],
    bin: "yaml-language-server",
    args: ["--stdio"],
    sizeMb: 21,
    folders: (ctx) => [ctx.root],
    settings(ctx, section) {
      if (section !== "yaml") return null;
      // The server's own format: { schema URL: glob or globs }. Project paths become file URLs.
      const schemas: Record<string, string[]> = {};
      for (const s of ctx.yamlSchemas ?? []) {
        const url = /^[a-z]+:\/\//i.test(s.schema) ? s.schema : uriOf(isAbsolute(s.schema) ? s.schema : resolve(ctx.root, s.schema));
        (schemas[url] ??= []).push(...s.files.split(",").map((f) => f.trim()).filter(Boolean));
      }
      // Off: validation (no squiggles in practice, as for the other languages) and formatting.
      return { schemaStore: { enable: true }, schemas, hover: true, completion: true, validate: false, format: { enable: false } };
    },
  },
};

export const uriOf = (path: string) => pathToFileURL(path).href;
