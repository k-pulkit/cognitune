import { glossary, pathDone, today } from "../../core/insights.js";
import { COLLECTIONS, newId } from "../../core/store.js";
import type { LearningPath, Note, PathStop } from "../../core/types.js";
import { Workspace } from "../../core/workspace.js";

import { download, type RouteCtx } from "./ctx.js";

/** The map, glossary and learning paths, notes, today, and the project export. */
export function orientationRoutes(ctx: RouteCtx): void {
  const { api, store, project, startJob, fail, body, clip, crud, graphOf, hubs } = ctx;
  // ---- orientation ------------------------------------------------------------------

  api.get("/projects/:pid/graph", (c) => c.json(graphOf(project(c), c.req.query("refresh") === "1")));
  api.get("/projects/:pid/glossary", (c) => c.json(glossary(store, project(c).id)));

  const pathView = (x: LearningPath) => ({ ...x, done: pathDone(store, x) });
  crud("paths", "paths", "path", pathView as (x: never) => unknown);
  api.post("/projects/:pid/paths", async (c) => {
    const p = project(c);
    const { goal } = await body<{ goal?: string }>(c);
    return startJob(c, "path", p, (l) => l.path(p, { goal, hubs: hubs(p) }), { label: `Path · ${clip(goal || "where to start", 50)}` });
  });
  api.patch("/projects/:pid/paths/:id", async (c) => {
    const p = project(c);
    const x = store.get(p.id, "paths", c.req.param("id"));
    if (!x) return fail(c, 404, "path not found");
    const b = await body<{ title?: string; stops?: PathStop[] }>(c);
    if (b.title?.trim()) x.title = b.title.trim().slice(0, 120);
    if (Array.isArray(b.stops)) {
      const ws = new Workspace(p);
      x.stops = b.stops.filter((s) => s && Array.isArray(s.files)).map((s) => ({ ...s, files: s.files.map((f) => ws.guard(f)) }));
    }
    return c.json(pathView(store.put(p.id, "paths", x)));
  });

  // ---- notes ------------------------------------------------------------------------

  api.get("/projects/:pid/notes", (c) => {
    const file = c.req.query("file");
    const list = store.list(project(c).id, "notes");
    return c.json(file ? list.filter((n) => n.file === file) : list);
  });
  api.post("/projects/:pid/notes", async (c) => {
    const p = project(c);
    const b = await body<Partial<Note>>(c);
    if (!b.text?.trim()) return fail(c, 400, "a note needs text");
    const note: Note = {
      id: newId(), projectId: p.id, createdAt: new Date().toISOString(), text: b.text.trim().slice(0, 8000),
      file: b.file ? new Workspace(p).guard(b.file) : undefined, line: b.line, lensId: b.lensId,
    };
    return c.json(store.put(p.id, "notes", note));
  });
  api.patch("/projects/:pid/notes/:id", async (c) => {
    const p = project(c);
    const n = store.get(p.id, "notes", c.req.param("id"));
    if (!n) return fail(c, 404, "note not found");
    const b = await body<{ text?: string }>(c);
    if (b.text?.trim()) n.text = b.text.trim().slice(0, 8000);
    return c.json(store.put(p.id, "notes", n));
  });
  api.delete("/projects/:pid/notes/:id", (c) => c.json({ ok: store.archive(project(c).id, "notes", c.req.param("id")) }));

  // ---- today and export ---------------------------------------------------------------

  api.get("/projects/:pid/today", (c) => {
    const p = project(c);
    return c.json(today(store, p, () => hubs(p)));
  });

  /** Everything cognitune saved for this project, as one JSON file. */
  api.get("/projects/:pid/export", (c) => {
    const p = project(c);
    const all: Record<string, unknown> = { project: p, exportedAt: new Date().toISOString() };
    for (const col of COLLECTIONS) {
      all[col] = store.list(p.id, col);
    }
    return download(c, `cognitune-${p.id}.json`, JSON.stringify(all, null, 2), "application/json");
  });
}
