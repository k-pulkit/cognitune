import { describe, expect, it } from "vitest";
import { CUT_OFF, readHelp } from "../src/core/answer/stream";

const body = (...chunks: (string | Uint8Array)[]) => new ReadableStream<Uint8Array>({
  start(c) {
    for (const x of chunks) c.enqueue(typeof x === "string" ? new TextEncoder().encode(x) : x);
    c.close();
  },
});
const read = async (...chunks: (string | Uint8Array)[]) => {
  let text = "", by = "";
  const error = await readHelp(body(...chunks), (e) => { text += e.text ?? ""; by = e.by ?? by; }).then(() => "", (e: Error) => e.message);
  return { text, by, error };
};

describe("reading an answer", () => {
  it("joins the parts, wherever the chunks end", async () => {
    expect(await read('{"by":"X"}\n{"te', 'xt":"a "}\n{"text":"b"}\n{"done":true}\n')).toEqual({ by: "X", text: "a b", error: "" });
    const e = new TextEncoder().encode('{"text":"café"}\n{"done":true}\n');
    const mid = e.indexOf(0xc3) + 1;
    expect((await read(e.slice(0, mid), e.slice(mid))).text).toBe("café");
  });

  it("says when it was cut off, stopped or failed, and keeps the text so far", async () => {
    expect(await read('{"text":"half"}\n')).toEqual({ by: "", text: "half", error: CUT_OFF });
    expect((await read()).error).toBe(CUT_OFF);
    expect((await read('{"stopped":true}\n')).error).toMatch(/another question/);
    expect((await read('{"error":"no login"}\n')).error).toBe("no login");
    const broken = new ReadableStream<Uint8Array>({ start: (c) => c.error(new TypeError("network error")) });
    await expect(readHelp(broken, () => {})).rejects.toThrow(CUT_OFF);
  });
});
