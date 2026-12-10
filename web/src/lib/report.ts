// Uncaught errors in the page go to the server log: in the VS Code panel the page's own console is
// hard to reach and gone after a reload, so a blank or broken page would leave no trace.

let sent = 0;

/** Send one error to the server. Plain fetch (not the api helper), so a failing report cannot report itself. */
export function reportError(kind: string, error: unknown) {
  if (++sent > 20) return; // one broken render can throw in a loop; the first few say enough
  const e = error instanceof Error ? error : new Error(typeof error === "string" ? error : JSON.stringify(error) ?? String(error));
  void fetch("/api/client-error", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, message: e.message, stack: e.stack, url: location.pathname + location.search }),
    keepalive: true,
  }).catch(() => {});
}

/** Report errors no component caught: thrown in handlers and timers, or promises nobody awaited. */
export function reportUncaught() {
  window.addEventListener("error", (ev) => reportError("uncaught", ev.error ?? ev.message));
  window.addEventListener("unhandledrejection", (ev) => reportError("unhandled promise", ev.reason));
}
