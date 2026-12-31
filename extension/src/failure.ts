/** What a failure says: short on screen, and everything needed to find the cause in the log. */

/** A server that did not answer, told apart from one that answered with an error. */
export function unreachable(e: unknown, base: string, path: string, timeoutMs: number): Error {
  const err = e as Error & { cause?: { code?: string; message?: string } };
  const why = err.name === "TimeoutError" ? `no answer within ${Math.round(timeoutMs / 1000)} s` : err.cause?.code ?? err.cause?.message ?? err.message;
  return new Error(`cannot reach the cognitune server at ${base} (${why}, ${path.split("?")[0]})`, { cause: e });
}

/** The lines for the log. `facts` are left out when they are not known. */
export function details(doing: string, e: unknown, facts: Record<string, string | undefined>, at = new Date()): string {
  const err = e instanceof Error ? e : new Error(String(e));
  return [
    `[error] ${at.toISOString()} ${doing}: ${err.message}`,
    ...Object.entries(facts).filter(([, v]) => v).map(([k, v]) => `  ${k}: ${v}`),
    ...(err.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 6).map((l) => `  ${l.trim()}`),
  ].join("\n");
}
