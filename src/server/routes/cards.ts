import { dueCards, makeCard, openMisconceptions, previewCard, rateCard } from "../../core/insights.js";
import type { Card, Rating } from "../../core/types.js";
import { Workspace } from "../../core/workspace.js";

import { cardsImport } from "../../core/agent-import.js";
import type { RouteCtx } from "./ctx.js";

/** Review cards and weak spots (misconceptions). */
export function cardsRoutes(ctx: RouteCtx): void {
  const { api, store, project, fail, body, crud } = ctx;
  // ---- cards -----------------------------------------------------------------

  const withPreview = (card: Card) => ({ ...card, next: previewCard(card) });
  api.get("/projects/:pid/cards/due", (c) => c.json(dueCards(store, project(c).id).map(withPreview)));
  /** Cards a coding agent wrote (`cognitune cards import`): checked, duplicates skipped, saved at once, no model. */
  api.post("/projects/:pid/cards/import", async (c) => c.json(cardsImport(store, project(c), await body<unknown>(c))));
  crud("cards", "cards", "card");
  crud("shelves", "shelves", "shelf");
  api.post("/projects/:pid/cards", async (c) => {
    const p = project(c);
    const b = await body<Partial<Card>>(c);
    if (!b.front?.trim() || !b.back?.trim()) return fail(c, 400, "a card needs a front and a back");
    const ws = new Workspace(p);
    const file = b.file ? ws.guard(b.file) : undefined;
    const kind = b.kind === "concept" || b.kind === "miss" ? b.kind : "own";
    return c.json(store.put(p.id, "cards", makeCard(p.id, { kind, front: b.front.trim(), back: b.back.trim(), file, line: b.line, source: b.source })));
  });
  api.post("/projects/:pid/cards/:id/review", async (c) => {
    const p = project(c);
    const card = store.get(p.id, "cards", c.req.param("id"));
    if (!card) return fail(c, 404, "card not found");
    const { rating } = await body<{ rating: Rating }>(c);
    if (!["again", "hard", "good", "easy"].includes(rating)) return fail(c, 400, "rating must be again, hard, good or easy");
    return c.json(store.put(p.id, "cards", rateCard(card, rating)));
  });
  api.patch("/projects/:pid/cards/:id", async (c) => {
    const p = project(c);
    const card = store.get(p.id, "cards", c.req.param("id"));
    if (!card) return fail(c, 404, "card not found");
    const b = await body<Partial<Pick<Card, "front" | "back" | "suspended">>>(c);
    if (b.front?.trim()) card.front = b.front.trim().slice(0, 2000);
    if (b.back?.trim()) card.back = b.back.trim().slice(0, 4000);
    if (typeof b.suspended === "boolean") card.suspended = b.suspended;
    return c.json(store.put(p.id, "cards", card));
  });

  // ---- misconceptions ------------------------------------------------------------

  api.get("/projects/:pid/misconceptions", (c) => {
    const p = project(c);
    return c.json(c.req.query("all") ? store.list(p.id, "misconceptions") : openMisconceptions(store, p.id));
  });
  api.post("/projects/:pid/misconceptions/:id/resolve", (c) => {
    const p = project(c);
    const m = store.get(p.id, "misconceptions", c.req.param("id"));
    if (!m) return fail(c, 404, "weak spot not found");
    m.resolvedAt = new Date().toISOString();
    return c.json(store.put(p.id, "misconceptions", m));
  });
  api.delete("/projects/:pid/misconceptions/:id", (c) => c.json({ ok: store.archive(project(c).id, "misconceptions", c.req.param("id")) }));
}
