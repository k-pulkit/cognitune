import { useEffect, useMemo } from "react";
import type { Hover, Location, LocationLink, MarkedString, MarkupContent } from "vscode-languageserver-protocol";
import { languageOf, LANGUAGES } from "@core/lsp/languages";
import { useProject } from "@/lib/project";
import { connectionFor, useConnState } from "./clients";
import { useLspStatus, type CodeIntel } from "./useCodeIntel";
import { fileUri, pathOf } from "./workspace";

/** A place in a file: `line` from 1, `col` from 0. */
export interface Place {
  path: string;
  line: number;
  col: number;
}

/** What a language server can say about a name in a file that is only read. */
export interface Reader {
  label: string;
  hover(line: number, col: number): Promise<string>;
  definition(line: number, col: number): Promise<Place[]>;
  references(line: number, col: number): Promise<Place[]>;
}

/** A hover's contents as markdown, whichever of LSP's three shapes it has. */
export function hoverText(h: Hover | null): string {
  const one = (c: MarkedString | MarkupContent): string =>
    typeof c === "string" ? c
      : "language" in c ? `\`\`\`${c.language}\n${c.value}\n\`\`\``
        : c.kind === "plaintext" ? `\`\`\`text\n${c.value}\n\`\`\`` : c.value;
  if (!h) return "";
  return (Array.isArray(h.contents) ? h.contents.map(one).join("\n\n") : one(h.contents)).trim();
}

export function places(r: Location | (Location | LocationLink)[] | null): Place[] {
  const list = !r ? [] : Array.isArray(r) ? r : [r];
  return list.map((l) => {
    const [uri, range] = "targetUri" in l ? [l.targetUri, l.targetSelectionRange] : [l.uri, l.range];
    return { path: pathOf(uri), line: range.start.line + 1, col: range.start.character };
  });
}

/**
 * Language-server answers about a file that is shown, not edited (Explore, a diff's current side).
 * `text` is the file's text as shown; null or a language with no server gives no reader. `intel` is for
 * the chip that installs or restarts the server.
 */
export function useReader(path: string | null, text: string | null | undefined): { reader: Reader | null; intel: CodeIntel | null } {
  const { project } = useProject();
  const status = useLspStatus();
  const found = path && typeof text === "string" ? languageOf(path) : null;
  const server = found ? status.data?.[found.lang] : undefined;
  const conn = found && server?.state === "ready" ? connectionFor(project.id, found.lang) : null;
  const state = useConnState(conn);
  const label = found ? LANGUAGES.find((l) => l.id === found.lang)!.label : "";

  useEffect(() => {
    if (!conn) return;
    conn.attach();
    return () => conn.detach();
  }, [conn]);
  // Open in the server as a file with no editor (see AppWorkspace).
  useEffect(() => {
    if (!conn || !path || !found || typeof text !== "string") return;
    conn.workspace.setShadows([{ path, languageId: found.languageId, text }]);
  }, [conn, path, found?.languageId, text]);
  useEffect(() => (conn ? () => conn.workspace.setShadows([]) : undefined), [conn]);

  const ready = state?.state === "ready";
  const reader = useMemo<Reader | null>(() => {
    if (!conn || !ready || !path) return null;
    const at = (line: number, col: number) => ({ textDocument: { uri: fileUri(path) }, position: { line: line - 1, character: col } });
    return {
      label,
      hover: async (l, c) => hoverText(await conn.client.request("textDocument/hover", at(l, c))),
      definition: async (l, c) => places(await conn.client.request("textDocument/definition", at(l, c))),
      references: async (l, c) => places(await conn.client.request("textDocument/references", { ...at(l, c), context: { includeDeclaration: true } })),
    };
  }, [conn, ready, path, label]);

  return { reader, intel: found && server ? { lang: found.lang, label, server, conn: state, restart: () => conn?.restart() } : null };
}
