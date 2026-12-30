/**
 * The reading helper's answer as it arrives: JSON lines from `POST /projects/:pid/helper`. No Node and no
 * browser code: the web app and the VS Code extension both read it with this.
 */

/** One line of the stream: which agent answers, some text, or how it ended. */
export type HelpLine = { by: string } | { text: string } | { done: true } | { stopped: true } | { error: string };

export const CUT_OFF = "The answer was cut off: cognitune's server stopped or the connection broke. Ask again.";

/** Calls `on` for each part. Resolves at `done`; throws when the answer failed, was stopped or was cut off. */
export async function readHelp(body: ReadableStream<Uint8Array>, on: (e: { by?: string; text?: string }) => void): Promise<void> {
  const reader = body.getReader();
  const decode = new TextDecoder();
  let rest = "";
  for (;;) {
    let part: ReadableStreamReadResult<Uint8Array>;
    try {
      part = await reader.read();
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") throw e;
      throw new Error(CUT_OFF);
    }
    const lines = (rest + (part.done ? "" : decode.decode(part.value, { stream: true }))).split("\n");
    rest = lines.pop()!;
    for (const l of lines) {
      if (!l) continue;
      const m = JSON.parse(l) as { by?: string; text?: string; done?: boolean; stopped?: boolean; error?: string };
      if (m.error) throw new Error(m.error);
      if (m.stopped) throw new Error("Stopped: another question was asked");
      if (m.done) return;
      on(m);
    }
    if (part.done) throw new Error(CUT_OFF);
  }
}
