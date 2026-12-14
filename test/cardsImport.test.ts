import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dueCards } from "../src/core/insights.js";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";

const setup = () => {
  const root = mkdtempSync(join(tmpdir(), "cognitune-cardsimp-"));
  writeFileSync(join(root, "retry.ts"), "a\nb\nc\nd\n");
  const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
  const p = store.openProject(root);
  const api = createApi(store);
  const post = async (body: unknown) => {
    const r = await api.request(`/projects/${p.id}/cards/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, data: (await r.json()) as { added: { front: string; file?: string; by?: string; kind: string }[]; skipped: { front: string }[]; error?: string } };
  };
  return { root, store, p, post };
};

describe("cards import (an agent's review cards)", () => {
  it("adds cards to review, marked as by an agent, with their files", async () => {
    const { root, store, p, post } = setup();
    const r = await post({ cards: [
      { front: "Where is the retry cap set?", back: "In `retry.ts`, so every caller gets it.", file: "retry.ts", line: 2 },
      { front: "Why no global cap?", back: "One slow job must not block others." },
    ] });
    expect(r.status).toBe(200);
    expect(r.data.added).toHaveLength(2);
    expect(r.data.added[0]).toMatchObject({ kind: "own", by: "agent", file: join(root, "retry.ts") });
    expect(dueCards(store, p.id)).toHaveLength(2);
  });

  it("skips a card you already have (same front, any case or spacing, same file), also within one batch", async () => {
    const { post } = setup();
    await post({ cards: [{ front: "Where is the cap?", back: "Here.", file: "retry.ts" }] });
    const r = await post({ cards: [
      { front: "where is  the CAP?", back: "Other words.", file: "retry.ts" },
      { front: "Where is the cap?", back: "No file: a different card." },
      { front: "New one?", back: "Yes." },
      { front: "new one?", back: "Twice in one batch." },
    ] });
    expect(r.data.added.map((c) => c.front)).toEqual(["Where is the cap?", "New one?"]);
    expect(r.data.skipped.map((c) => c.front)).toEqual(["where is  the CAP?", "new one?"]);
  });

  it("refuses the batch in one list when a card is bad, and saves none", async () => {
    const { store, p, post } = setup();
    const r = await post({ cards: [
      { front: "ok?", back: "ok" },
      { front: "", back: "no front" },
      { front: "far?", back: "x", file: "retry.ts", line: 40 },
      { front: "where?", back: "x", file: "gone.ts" },
      { front: "line only?", back: "x", line: 2 },
    ] });
    expect(r.status).toBe(400);
    expect(r.data.error).toContain("cards[1]: give a front");
    expect(r.data.error).toContain("cards[2]: line 40 is not in retry.ts (4 lines)");
    expect(r.data.error).toContain("cards[3]: gone.ts is not a file in this project");
    expect(r.data.error).toContain("cards[4]: a line needs its file");
    expect(store.list(p.id, "cards")).toHaveLength(0);
    expect((await post({ cards: [] })).data.error).toContain("the cards JSON does not fit");
  });
});
