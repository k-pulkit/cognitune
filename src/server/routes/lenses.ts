import type { DiffSpec } from "../../core/types.js";
import { Workspace } from "../../core/workspace.js";
import { lensMarkdown } from "../export.js";
import { lensExport, lensImport } from "../../core/agent-import.js";

import { relatedTo } from "../../core/related.js";
import { download, slug, type RouteCtx } from "./ctx.js";

/** Lenses: make, refresh, revise, undo, follow-ups, export, and the items related to a file. */
export function lensesRoutes(ctx: RouteCtx): void {
  const { api, store, project, startJob, offline, fail, body, filesLabel, clip, titleOf } = ctx;
  // ---- lenses ----------------------------------------------------------

  api.get("/projects/:pid/lenses", (c) => c.json(store.list(project(c).id, "lenses")));
  api.get("/projects/:pid/lenses/:id", (c) => {
    const p = project(c);
    const l = store.get(p.id, "lenses", c.req.param("id"));
    if (!l) return fail(c, 404, "lens not found");
    // Files that changed since the lens was made, for the "refresh" banner.
    const ws = new Workspace(p);
    const changed = l.fileHashes ? l.files.filter((f) => ws.hash(f) !== l.fileHashes![f]) : [];
    return c.json({ ...l, changed });
  });
  /** A lens a coding agent wrote from its own explanation (`cognitune lens import`): checked and saved at once, no model. */
  api.post("/projects/:pid/lenses/import", async (c) => {
    const p = project(c);
    const b = await body<{ reply?: unknown; files?: string[]; update?: string }>(c);
    return c.json(lensImport(store, p, { reply: b.reply, files: Array.isArray(b.files) ? b.files : undefined, update: b.update || undefined }));
  });
  /** One lens in the shape import takes, to edit and send back with `--update` (`cognitune lens show`). */
  api.get("/projects/:pid/lenses/:id/source", (c) => {
    const p = project(c);
    const l = store.get(p.id, "lenses", c.req.param("id"));
    if (!l) return fail(c, 404, "lens not found");
    return c.json(lensExport(p, l));
  });
  api.post("/projects/:pid/lenses", async (c) => {
    const p = project(c);
    const req = await body<{
      files: string[]; kind: string; question?: string; diff?: DiffSpec; sketch?: string; traceInput?: string; depth?: "overview" | "standard" | "deep";
      steer?: string;
    }>(c);
    return startJob(c, "lens", p, (l) => l.lens(p, { ...req, files: req.files ?? [] }), {
      label: `Lens · ${clip(req.question?.trim() || req.kind || "lens")} · ${filesLabel(req.files)}`,
    });
  });
  /** Refresh (the code changed) or rework (a steer, maybe another depth): a new lens replaces this one. */
  api.post("/projects/:pid/lenses/:id/refresh", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "lenses", id)) return fail(c, 404, "lens not found");
    const req = await body<{ steer?: string; depth?: "overview" | "standard" | "deep" }>(c);
    const rework = req.steer !== undefined || !!req.depth;
    return startJob(c, "lens", p, (l) => l.lens(p, { files: [], kind: "", refreshOf: id, steer: req.steer, depth: req.depth, rework }), {
      label: `${rework ? "Rework" : "Refresh"} · ${titleOf(p.id, "lenses", id)}`, target: id,
    });
  });
  /** Everything made for one file, newest first: what the "Related" button beside an open file lists. */
  api.get("/projects/:pid/related", (c) => {
    const p = project(c);
    const file = new Workspace(p).guard(c.req.query("file") ?? "");
    return c.json(relatedTo(store, p.id, file));
  });

  api.post("/projects/:pid/lenses/:id/revise", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "lenses", id)) return fail(c, 404, "lens not found");
    const req = await body<{ block?: string; selection?: string; instruction?: string }>(c);
    if (!req.block) return fail(c, 400, "say which part to change");
    if (!req.instruction?.trim()) return fail(c, 400, "say how to change it first");
    return startJob(c, "lens", p, (l) => l.lensRevise(p, id, { block: req.block!, selection: req.selection, instruction: req.instruction! }), {
      label: `Revise · ${titleOf(p.id, "lenses", id)}`, target: id,
    });
  });
  api.post("/projects/:pid/lenses/:id/undo", (c) => {
    const p = project(c);
    const id = c.req.param("id");
    const l = store.get(p.id, "lenses", id);
    if (!l) return fail(c, 404, "lens not found");
    if (!l.edits?.length) return fail(c, 400, "nothing to undo");
    return c.json(offline().lensUndo(p, id));
  });
  api.post("/projects/:pid/lenses/:id/more", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "lenses", id)) return fail(c, 404, "lens not found");
    const req = await body<{ question?: string; files?: string[] }>(c);
    if (!req.question?.trim()) return fail(c, 400, "ask a question first");
    return startJob(c, "lens", p, (l) => l.lensMore(p, id, { question: req.question!, files: req.files }), {
      label: `Follow-up · ${titleOf(p.id, "lenses", id)}`, target: id,
    });
  });
  api.get("/projects/:pid/lenses/:id/export", (c) => {
    const p = project(c);
    const l = store.get(p.id, "lenses", c.req.param("id"));
    if (!l) return fail(c, 404, "lens not found");
    return download(c, `${slug(l.title)}.md`, lensMarkdown(l, new Workspace(p)));
  });
  api.delete("/projects/:pid/lenses/:id", (c) => c.json({ ok: store.archive(project(c).id, "lenses", c.req.param("id")) }));
}
