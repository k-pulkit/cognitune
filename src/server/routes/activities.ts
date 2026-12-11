import type { DiffSpec, Hunt } from "../../core/types.js";

import type { RouteCtx } from "./ctx.js";

/** Teach-back, tutor threads, walkthroughs and bug hunts. */
export function activitiesRoutes(ctx: RouteCtx): void {
  const { api, store, project, startJob, offline, fail, body, filesLabel, clip, crud } = ctx;
  // ---- teach-back, tutor, walkthrough, bug hunt -------------------------------------

  crud("teachbacks", "teachbacks", "teach-back");
  api.post("/projects/:pid/teachbacks", async (c) => {
    const p = project(c);
    const req = await body<{ files?: string[]; text?: string; diff?: DiffSpec }>(c);
    return startJob(c, "teachback", p, (l) => l.teachback(p, { files: req.files ?? [], text: req.text ?? "", diff: req.diff }), { label: `Teach-back · ${filesLabel(req.files)}` });
  });

  crud("threads", "threads", "thread");
  api.post("/projects/:pid/threads", async (c) => {
    const p = project(c);
    const req = await body<{ files?: string[]; text?: string; diff?: DiffSpec }>(c);
    return startJob(c, "tutor", p, (l) => l.startThread(p, { files: req.files ?? [], text: req.text ?? "", diff: req.diff }), { label: `Tutor · ${clip(req.text ?? "", 50)}` });
  });
  api.post("/projects/:pid/threads/:id/messages", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "threads", id)) return fail(c, 404, "thread not found");
    const req = await body<{ text?: string; tell?: boolean }>(c);
    return startJob(c, "tutor", p, (l) => l.tutorReply(p, id, req.text ?? "", !!req.tell), { label: "Tutor reply", target: id });
  });

  crud("walks", "walks", "walkthrough");
  api.post("/projects/:pid/walks", async (c) => {
    const p = project(c);
    const req = await body<{ file: string }>(c);
    return startJob(c, "walk", p, (l) => l.walk(p, req), { label: `Walkthrough · ${filesLabel([req.file])}` });
  });
  api.post("/projects/:pid/walks/:id/blocks/:i", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "walks", id)) return fail(c, 404, "walkthrough not found");
    const { answer } = await body<{ answer?: string }>(c);
    return startJob(c, "walkcheck", p, (l) => l.walkcheck(p, id, Number(c.req.param("i")), answer ?? ""), { label: "Checking your answer", target: id });
  });

  api.post("/projects/:pid/walks/:id/revise", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "walks", id)) return fail(c, 404, "walkthrough not found");
    const req = await body<{ block?: number; selection?: string; instruction?: string }>(c);
    if (typeof req.block !== "number") return fail(c, 400, "say which block to change");
    if (!req.instruction?.trim()) return fail(c, 400, "say how to change it first");
    return startJob(c, "walk", p, (l) => l.walkRevise(p, id, { block: req.block!, selection: req.selection, instruction: req.instruction! }), {
      label: `Revise · walkthrough block ${req.block + 1}`, target: id,
    });
  });
  api.post("/projects/:pid/walks/:id/undo", (c) => {
    const p = project(c);
    const id = c.req.param("id");
    const w = store.get(p.id, "walks", id);
    if (!w) return fail(c, 404, "walkthrough not found");
    if (!w.edits?.length) return fail(c, 400, "nothing to undo");
    return c.json(offline().walkUndo(p, id));
  });

  /** The planted bugs stay hidden until the hunt is graded. */
  const huntView = (h: Hunt) => (h.grade ? h : { ...h, planted: h.planted.map(() => null) });
  crud("hunts", "hunts", "bug hunt", huntView as (x: never) => unknown);
  api.post("/projects/:pid/hunts", async (c) => {
    const p = project(c);
    const req = await body<{ file: string; level: number }>(c);
    return startJob(c, "hunt", p, (l) => l.hunt(p, req), { label: `Bug hunt · ${filesLabel([req.file])}` });
  });
  api.put("/projects/:pid/hunts/:id/marks", async (c) => {
    const p = project(c);
    const { marks } = await body<{ marks?: { line: number; why: string }[] }>(c);
    return c.json(huntView(offline().saveMarks(p, c.req.param("id"), marks ?? [])));
  });
  api.post("/projects/:pid/hunts/:id/grade", (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "hunts", id)) return fail(c, 404, "bug hunt not found");
    return startJob(c, "huntgrade", p, (l) => l.huntgrade(p, id), { label: "Grading your bug hunt", target: id });
  });
}
