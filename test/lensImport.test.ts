import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";

const setup = () => {
  const root = mkdtempSync(join(tmpdir(), "cognitune-lensimp-"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "queue.ts"), Array.from({ length: 30 }, (_, i) => `const line${i + 1} = ${i};`).join("\n") + "\n");
  const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
  const p = store.openProject(root);
  const api = createApi(store);
  const post = async (body: unknown) => {
    const r = await api.request(`/projects/${p.id}/lenses/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, data: (await r.json()) as Record<string, unknown> };
  };
  return { root, store, p, api, post };
};

const reply = (over: Record<string, unknown> = {}) => ({
  question: "How does the queue retry?",
  title: "Queue retries",
  tldr: "A failed job goes back on the queue with a growing delay until it hits the cap.",
  summary: "The cap stops a broken job from looping forever.",
  intuition: "1. A job fails. 2. It waits 1s, then 2s, then 4s.",
  concepts: [{ term: "backoff", explain: "Waiting longer after each failure.", file: "src/queue.ts", line: 3 }],
  deepDives: [{ title: "The delay doubles", file: "src/queue.ts", startLine: 2, endLine: 6, body: "Each retry doubles the wait." }],
  gotchas: ["The cap is per job, not global (src/queue.ts:10)."],
  ...over,
});

describe("lens import (an agent's explanation)", () => {
  it("saves a lens marked as by an agent, with its files, hashes and question", async () => {
    const { root, post, store, p } = setup();
    const r = await post({ reply: reply() });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ by: "agent", kind: "custom", question: "How does the queue retry?", title: "Queue retries", files: [join(root, "src", "queue.ts")] });
    expect(Object.keys(r.data.fileHashes as object)).toEqual([join(root, "src", "queue.ts")]);
    expect((r.data.deepDives as { file: string; startLine: number }[])[0]).toMatchObject({ file: join(root, "src", "queue.ts"), startLine: 2, endLine: 6 });
    expect(store.list(p.id, "lenses")).toHaveLength(1);
  });

  it("refuses bad citations in one list: a line past the end, a missing file, a deep dive with no lines", async () => {
    const { post, store, p } = setup();
    const r = await post({ reply: reply({
      concepts: [{ term: "x", explain: "y", file: "src/queue.ts", line: 99 }],
      deepDives: [
        { title: "a", file: "src/nope.ts", startLine: 1, endLine: 2, body: "b" },
        { title: "c", file: "src/queue.ts", body: "d" },
      ],
    }) });
    expect(r.status).toBe(400);
    const msg = String(r.data.error);
    expect(msg).toContain("fix these and send the lens again");
    expect(msg).toContain("concepts[0]: line 99 is not in src/queue.ts (30 lines)");
    expect(msg).toContain("deepDives[0]: src/nope.ts is not a file in this project");
    expect(msg).toContain("deepDives[1]: give the lines it explains");
    expect(store.list(p.id, "lenses")).toHaveLength(0);
  });

  it("counts lines from the whole file (a big file is not cut) and refuses a binary file", async () => {
    const { root, post } = setup();
    writeFileSync(join(root, "src", "big.ts"), Array.from({ length: 30_000 }, (_, i) => `export const v${i} = ${i}; // padding to make the file large`).join("\n"));
    writeFileSync(join(root, "src", "pic.bin"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13, 10, 1, 2]));
    const big = await post({ reply: reply({ concepts: [], deepDives: [{ title: "Near the end", file: "src/big.ts", startLine: 29_990, endLine: 30_000, body: "b" }] }) });
    expect(big.status).toBe(200);
    const bin = await post({ reply: reply({ concepts: [], deepDives: [{ title: "x", file: "src/pic.bin", line: 1, body: "b" }] }) });
    expect(bin.data.error).toContain("deepDives[0]: src/pic.bin is a binary file");
  });

  it("refuses a lens with no project file, and a reply that does not fit the shape", async () => {
    const { post } = setup();
    expect((await post({ reply: reply({ concepts: [], deepDives: [{ title: "a", body: "b" }] }) })).data.error).toContain("deepDives[0]: give the file");
    expect((await post({ reply: { title: "only a title" } })).data.error).toContain("the lens JSON does not fit");
  });

  it("--update replaces the lens (the old one goes to the archive) and keeps its shelf; source gives it back", async () => {
    const { post, store, p, api } = setup();
    const first = (await post({ reply: reply() })).data;
    store.put(p.id, "lenses", { ...(store.get(p.id, "lenses", first.id as string)!), shelf: "s1" });
    const src = (await (await api.request(`/projects/${p.id}/lenses/${first.id}/source`)).json()) as Record<string, unknown>;
    expect(src).toMatchObject({ question: "How does the queue retry?", files: ["src/queue.ts"] });
    expect((src.deepDives as { file: string }[])[0].file).toBe("src/queue.ts");
    const second = await post({ reply: { ...src, title: "Queue retries, again" }, update: first.id });
    expect(second.data).toMatchObject({ title: "Queue retries, again", shelf: "s1" });
    expect(store.list(p.id, "lenses").map((l) => l.id)).toEqual([second.data.id]);
    expect((await post({ reply: reply(), update: "nope" })).status).toBe(404);
  });
});
