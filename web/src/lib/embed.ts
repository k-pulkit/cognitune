import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { embedded } from "@/lib/embedded";
import { setVsCodeColors, setVsCodeSyntax } from "@/lib/theme";
import { setEditorSize } from "@/lib/zoom";

export { embedded };

/** Messages from the app to the extension (the panel relays them). */
export type ToEditor = { type: "ready" } | { type: "at"; path: string } | { type: "reveal"; path: string; line?: number };

export function toEditor(msg: ToEditor) {
  // "*": the panel's origin is a per-session vscode-webview:// URL. The message holds only a
  // path and a line, and the extension checks both before it acts.
  if (embedded) window.parent.postMessage({ cognitune: msg }, "*");
}

/**
 * Listens for "go to this page" from the extension, so a command such as "Lens this file" moves
 * the open app instead of reloading it. Only the parent window (the panel) is trusted.
 */
export function EmbedBridge() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  // Tell the extension where the app is, so a reload of the panel comes back to this page.
  useEffect(() => toEditor({ type: "at", path: pathname + search }), [pathname, search]);
  useEffect(() => {
    if (!embedded) return;
    const on = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const m = (e.data as { cognitune?: { type?: string; to?: unknown; fontSize?: unknown; kind?: unknown; colors?: unknown; theme?: unknown } } | null)?.cognitune;
      if (m?.type === "editor" && typeof m.fontSize === "number" && m.fontSize > 0) setEditorSize(m.fontSize);
      if (m?.type === "colors") setVsCodeColors(m.kind, m.colors);
      if (m?.type === "syntax") setVsCodeSyntax(m.theme);
      if (m?.type === "navigate" && typeof m.to === "string" && m.to.startsWith("/")) navigate(m.to);
    };
    window.addEventListener("message", on);
    toEditor({ type: "ready" });
    return () => window.removeEventListener("message", on);
  }, [navigate]);
  return null;
}
