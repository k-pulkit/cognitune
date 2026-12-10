// A request that never reached the server is safe to send again. On WSL with the VirtioProxy
// networking mode the Windows relay drops new connections in bursts of a few seconds; measured,
// the dropped requests never arrive at the server, so a retry cannot run anything twice.

/** Waits before the second, third and fourth try. Together they outlast a typical burst. */
export const RETRY_WAITS_MS = [150, 500, 1500];

/**
 * `fetch`, tried again when the connection itself fails (fetch rejects). An HTTP error status is
 * an answer from the server and is returned as is. An aborted request is not retried.
 */
export async function fetchRetry(
  input: string,
  init?: RequestInit,
  opts: { waits?: number[]; fetch?: typeof fetch } = {},
): Promise<Response> {
  const waits = opts.waits ?? RETRY_WAITS_MS;
  const send = opts.fetch ?? fetch;
  for (let attempt = 0; ; attempt++) {
    try {
      return await send(input, init);
    } catch (e) {
      const aborted = init?.signal?.aborted || (e instanceof Error && e.name === "AbortError");
      if (aborted || attempt >= waits.length) throw e;
      await new Promise((r) => setTimeout(r, waits[attempt]));
    }
  }
}
