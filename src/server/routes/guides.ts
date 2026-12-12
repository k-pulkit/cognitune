import { type Context } from "hono";
import { depthOf, normalizeGuide } from "../../core/guide.js";
import { archiveGuide, findGuide, guideCurrent, guideKey, guideReply, lensesByGuide, linkedLens, type GuideMake } from "../../core/guide-source.js";
import { Learn } from "../../core/services.js";
import type { DiffSpec, Guide, GuideRead, Lens } from "../../core/types.js";
import { UserError } from "../../core/errors.js";

import type { RouteCtx } from "./ctx.js";
import { Workspace } from "../../core/workspace.js";

/** Guides: find, make, refine, ask, make a lens, list and delete. */
export function guidesRoutes(ctx: RouteCtx): void {
  const { api, store, project, startJob, agent, offline, fail, body, filesLabel, clip, titleOf } = ctx;
  // ---- guides ----------------------------------------------------------------

  /** A guide as sent to the web: today's shape, with the id of the lens made from it. */
  const guideView = (g: Guide, lens: Lens | undefined): GuideRead => ({ ...normalizeGuide(g), lensId: lens?.id });
  /** Every guide, with its lens and whether the code changed since it was made (the Library's mark). */
  api.get("/projects/:pid/guides", (c) => {
    const p = project(c);
    const lenses = lensesByGuide(store, p.id);
    const ws = new Workspace(p).snapshot();
    return c.json(store.list(p.id, "guides").map((g) => ({ ...guideView(g, lenses.get(g.id)), changed: !guideCurrent(p, g, ws) })));
  });
  api.get("/projects/:pid/guides/:id", (c) => {
    const p = project(c);
    const g = store.get(p.id, "guides", c.req.param("id"));
    return g ? c.json(guideView(g, linkedLens(store, p.id, g.id))) : fail(c, 404, "guide not found");
  });
  /** A guide as `cognitune guide import` takes it (`cognitune guide show`), for an agent to edit and send back. */
  api.get("/projects/:pid/guides/:id/export", (c) => {
    const p = project(c);
    const g = store.get(p.id, "guides", c.req.param("id"));
    return g ? c.json(guideReply(new Workspace(p), g)) : fail(c, 404, "guide not found");
  });
  /** Deleting a guide deletes the lens made from it; deleting that lens alone keeps the guide. */
  api.delete("/projects/:pid/guides/:id", (c) => {
    const p = project(c);
    return c.json({ ok: archiveGuide(store, p.id, c.req.param("id")) });
  });
  api.post("/projects/:pid/guides/:id/lens", (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "guides", id)) return fail(c, 404, "guide not found");
    return startJob(c, "lens", p, (l) => l.guideLens(p, id), { label: `Lens · from guide · ${titleOf(p.id, "guides", id)}` });
  });
  /** The selection, and how to write the guide (find ignores the second part). */
  const guideReq = async (c: Context): Promise<GuideMake> => {
    const raw = await body<unknown>(c);
    const b = (raw && typeof raw === "object" ? raw : {}) as { files?: unknown; diff?: unknown; steer?: unknown; depth?: unknown; update?: unknown; pin?: unknown };
    const files = Array.isArray(b.files) ? b.files.filter((f): f is string => typeof f === "string") : [];
    if (!files.length) throw new UserError("pick at least one file");
    const how = {
      steer: typeof b.steer === "string" ? b.steer : undefined,
      depth: depthOf(b.depth),
      update: typeof b.update === "string" && b.update ? b.update : undefined,
      pin: typeof b.pin === "string" && b.pin ? b.pin : undefined,
    };
    if (b.diff === undefined || b.diff === null) return { files, diff: undefined, ...how };
    // A diff that is half there must not quietly turn into a guide of whole files.
    const d = b.diff as { repo?: unknown; base?: unknown; head?: unknown };
    if (typeof d !== "object" || typeof d.base !== "string" || !d.base || typeof d.head !== "string") throw new UserError("bad diff: it needs a base and a head");
    return { files, diff: { repo: typeof d.repo === "string" && d.repo ? d.repo : undefined, base: d.base, head: d.head } as DiffSpec, ...how };
  };
  /** The saved guide for a selection, if the code is still the same: no model call. */
  api.post("/projects/:pid/guides/find", async (c) => {
    const p = project(c);
    const req = await guideReq(c);
    const found = findGuide(store, p, req, req.pin);
    const view = (g: Guide) => guideView(g, linkedLens(store, p.id, g.id));
    return c.json({ ...found, guide: found.guide && view(found.guide), older: found.older && { ...found.older, guide: view(found.older.guide) } });
  });
  api.post("/projects/:pid/guides", async (c) => {
    const p = project(c);
    const req = await guideReq(c);
    guideKey(p, req); // bad files or refs fail here with a 400, not later inside the job
    return startJob(c, "guide", p, (l) => l.guide(p, req), { label: `Guide · ${filesLabel(req.files)}` });
  });

  /** A guide an agent wrote itself (`cognitune guide import`): checked and saved at once, no model, no job. */
  api.post("/projects/:pid/guides/import", async (c) => {
    const p = project(c);
    const { files, diff, update } = await guideReq(c);
    const { reply } = await body<{ reply?: unknown }>(c);
    const g = offline().guideImport(p, { files, diff, reply, update });
    return c.json(guideView(g, undefined));
  });

  /**
   * Before a guide on many files: the model picks the ticked files that matter for the steer. A plain
   * request, not a job: the answer is a short list the reader then edits, and nothing is saved.
   */
  api.post("/projects/:pid/guides/refine", async (c) => {
    const p = project(c);
    const req = await guideReq(c);
    const a = agent();
    if (!a.agent) return fail(c, 503, a.info.detail);
    return c.json(await new Learn(store, a.agent).guideRefine(p, req));
  });

  /** A question on selected lines of a guide: the answer becomes a note under the last one. */
  api.post("/projects/:pid/guides/:id/ask", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "guides", id)) return fail(c, 404, "guide not found");
    const b = await body<{ file?: string; side?: "old" | "new"; from?: number; to?: number; question?: string }>(c);
    if (!b.file || !b.question?.trim()) return fail(c, 400, "pick lines and ask a question");
    const req = { file: b.file, side: b.side, from: Number(b.from), to: Number(b.to), question: b.question };
    return startJob(c, "guide", p, (l) => l.guideAsk(p, id, req), { label: `Question · ${clip(b.question, 50)}`, target: id });
  });
  /** A question on one note of a guide: the answer joins the note's thread. */
  api.post("/projects/:pid/guides/:id/notes/:noteId/ask", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    const g = store.get(p.id, "guides", id);
    if (!g) return fail(c, 404, "guide not found");
    const noteId = c.req.param("noteId");
    if (!g.notes.some((n) => n.id === noteId)) return fail(c, 404, "note not found");
    const b = await body<{ question?: string }>(c);
    if (!b.question?.trim()) return fail(c, 400, "ask a question");
    return startJob(c, "guide", p, (l) => l.guideAsk(p, id, { noteId, question: b.question! }), { label: `Question · ${clip(b.question, 50)}`, target: id });
  });
}
