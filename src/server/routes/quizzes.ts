import { normalizePractice } from "../../core/practice.js";
import type { Answer, DiffSpec } from "../../core/types.js";
import { Workspace } from "../../core/workspace.js";
import { quizMarkdown } from "../export.js";

import { download, slug, type RouteCtx } from "./ctx.js";

/** Quizzes and practice: make, answer, review, export. */
export function quizzesRoutes(ctx: RouteCtx): void {
  const { api, store, project, startJob, offline, fail, body, filesLabel, clip, titleOf } = ctx;
  // ---- quizzes ---------------------------------------------------------

  api.get("/projects/:pid/quizzes", (c) => c.json(store.list(project(c).id, "quizzes")));
  api.get("/projects/:pid/quizzes/:id", (c) => {
    const q = store.get(project(c).id, "quizzes", c.req.param("id"));
    return q ? c.json(q) : fail(c, 404, "quiz not found");
  });
  api.post("/projects/:pid/quizzes", async (c) => {
    const p = project(c);
    const req = await body<{ files?: string[]; diff?: DiffSpec; lensId?: string; shelfId?: string; count?: number; weak?: boolean; weakIds?: string[] }>(c);
    if (req.shelfId && !store.get(p.id, "shelves", req.shelfId)) return fail(c, 404, "shelf not found");
    return startJob(c, "quiz", p, (l) => l.quiz(p, { ...req, files: req.files ?? [], lensSummary: undefined }), {
      label: req.weak ? "Quiz · weak spots" : req.shelfId ? `Quiz · shelf ${clip(store.get(p.id, "shelves", req.shelfId)!.name, 40)}` : req.lensId ? `Quiz · ${titleOf(p.id, "lenses", req.lensId)}` : `Quiz · ${filesLabel(req.files)}`,
      target: req.lensId,
    });
  });
  api.post("/projects/:pid/quizzes/:id/attempts", async (c) => {
    const p = project(c);
    const { answers } = await body<{ answers: Answer[] }>(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "quizzes", id)) return fail(c, 404, "quiz not found");
    return startJob(c, "grade", p, (l) => l.grade(p, id, answers ?? []), { label: `Grading · ${titleOf(p.id, "quizzes", id) || "quiz"}`, target: id });
  });
  api.delete("/projects/:pid/quizzes/:id", (c) => c.json({ ok: store.archive(project(c).id, "quizzes", c.req.param("id")) }));
  api.get("/projects/:pid/quizzes/:id/export", (c) => {
    const p = project(c);
    const q = store.get(p.id, "quizzes", c.req.param("id"));
    if (!q) return fail(c, 404, "quiz not found");
    return download(c, `${slug(q.title)}.md`, quizMarkdown(q, new Workspace(p)));
  });

  // ---- practice --------------------------------------------------------

  api.get("/projects/:pid/practice", (c) => c.json(store.list(project(c).id, "practice")));
  api.get("/projects/:pid/practice/:id", (c) => {
    const x = store.get(project(c).id, "practice", c.req.param("id"));
    return x ? c.json(normalizePractice(x)) : fail(c, 404, "practice not found");
  });
  api.post("/projects/:pid/practice", async (c) => {
    const p = project(c);
    const req = await body<{ file?: string; level: number; files?: string[]; concept?: string }>(c);
    return startJob(c, "practice", p, (l) => l.practice(p, req), { label: `Practice · ${filesLabel(req.files?.length ? req.files : [req.file])}` });
  });
  api.put("/projects/:pid/practice/:id/attempt", async (c) => {
    const p = project(c);
    const { text, file } = await body<{ text: string; file?: string }>(c);
    // Saving needs no model.
    return c.json(offline().saveAttempt(p, c.req.param("id"), text ?? "", file));
  });
  api.post("/projects/:pid/practice/:id/review", (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "practice", id)) return fail(c, 404, "practice not found");
    return startJob(c, "review", p, (l) => l.review(p, id), { label: "Checking your practice", target: id });
  });
  api.delete("/projects/:pid/practice/:id", (c) => c.json({ ok: store.archive(project(c).id, "practice", c.req.param("id")) }));
}
