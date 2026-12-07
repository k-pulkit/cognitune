import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { hoverTooltips, jumpToDefinitionKeymap, serverCompletion, signatureHelp } from "@codemirror/lsp-client";
import type { Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { languageOf, LANGUAGES, type LspLanguage, type LspStatus } from "@core/lsp/languages";
import { get } from "@/lib/api";
import { useProject } from "@/lib/project";
import { connectionFor, useConnState, type ConnState } from "./clients";
import { fileUri } from "./workspace";

/** What the editor header shows. */
export interface CodeIntel {
  lang: LspLanguage;
  label: string;
  server: LspStatus;
  conn: ConnState | null;
  restart: () => void;
}

export function useLspStatus() {
  const { project } = useProject();
  return useQuery({
    queryKey: ["lsp", project.id],
    queryFn: () => get<Record<LspLanguage, LspStatus>>(`/projects/${project.id}/lsp`),
    staleTime: 60_000,
    // While an install runs (here or from another page), check again until it is done.
    refetchInterval: (q) => (Object.values(q.state.data ?? {}).some((s) => s.state === "installing") ? 3000 : false),
  });
}

/**
 * Language-server help for one editor: argument hints, hover docs, completions, F12. Until the server
 * is ready (or when it is missing or stops), the editor gets `fallback` instead (name completions).
 * The returned extensions change as the connection does; the editor reconfigures in place.
 *
 * `onOpen` shows another file when "go to definition" leads there (an absolute path). `shadows` are files
 * with no editor whose text the server must use instead of the file on disk (practice copies).
 */
export function useCodeIntel({ path, fallback, onOpen, shadows }: {
  path: string | null;
  fallback: Extension;
  onOpen?: (path: string) => void;
  shadows?: { path: string; text: string }[];
}): {
  extensions: Extension;
  intel: CodeIntel | null;
} {
  const { project } = useProject();
  const status = useLspStatus();
  const found = path ? languageOf(path) : null;
  const server = found ? status.data?.[found.lang] : undefined;
  const conn = found && server?.state === "ready" ? connectionFor(project.id, found.lang) : null;
  const state = useConnState(conn);

  useEffect(() => {
    if (!conn) return;
    conn.attach();
    return () => conn.detach();
  }, [conn]);

  useEffect(() => {
    if (!conn || !onOpen) return;
    conn.workspace.open = onOpen;
    return () => {
      if (conn.workspace.open === onOpen) conn.workspace.open = null;
    };
  }, [conn, onOpen]);

  useEffect(() => {
    if (!conn || !found) return;
    const mine = (shadows ?? []).flatMap((s) => {
      const l = languageOf(s.path);
      return l?.lang === found.lang && s.path !== path ? [{ ...s, languageId: l.languageId }] : [];
    });
    conn.workspace.setShadows(mine);
  }, [conn, found?.lang, shadows, path]);
  useEffect(() => (conn ? () => conn.workspace.setShadows([]) : undefined), [conn]);

  const ready = state?.state === "ready";
  const extensions = useMemo(
    () =>
      conn && ready && path && found
        ? [
            conn.client.plugin(fileUri(path), found.languageId),
            serverCompletion(),
            hoverTooltips(),
            signatureHelp(),
            keymap.of(jumpToDefinitionKeymap),
          ]
        : fallback,
    [conn, ready, path, found?.languageId, fallback],
  );

  const intel = found && server
    ? { lang: found.lang, label: LANGUAGES.find((l) => l.id === found.lang)!.label, server, conn: state, restart: () => conn?.restart() }
    : null;
  return { extensions, intel };
}
