import { SHELF_KINDS } from "../../core/types.js";
import type { ShelfKind } from "../../core/types.js";
import { UserError } from "../../core/errors.js";
import { changedItems } from "../../core/changed.js";

import type { RouteCtx } from "./ctx.js";

/** Shelves: rename, organize, rework, merge, and moving or re-shelving any kind of item. */
export function shelvesRoutes(ctx: RouteCtx): void {
  const { api, store, project, startJob, offline, fail, body, clip, titleOf } = ctx;
  /** Library items whose code changed since they were made, for the "Code changed" filter. */
  api.get("/projects/:pid/changed", (c) => c.json(changedItems(store, project(c))));

  // ---- shelves: topic groups of lenses ---------------------------------------------------------

  api.patch("/projects/:pid/shelves/:id", async (c) => {
    const p = project(c);
    const s = store.get(p.id, "shelves", c.req.param("id"));
    if (!s) return fail(c, 404, "shelf not found");
    const b = await body<{ name?: string; about?: string }>(c);
    const name = b.name?.trim().slice(0, 60);
    if (b.name !== undefined && !name) return fail(c, 400, "a shelf needs a name");
    return c.json(store.put(p.id, "shelves", { ...s, name: name ?? s.name, about: b.about?.trim().slice(0, 300) ?? s.about }));
  });
  const shelfKind = (k: string | undefined): ShelfKind => {
    if (!k) return "lenses";
    if (!SHELF_KINDS.includes(k as ShelfKind)) throw new UserError(`not a shelf kind: ${k}`);
    return k as ShelfKind;
  };
  /** Put every unshelved item of one kind (default lenses) on a shelf. Shelved items are left alone. */
  api.post("/projects/:pid/shelves/organize", async (c) => {
    const p = project(c);
    const kind = shelfKind((await body<{ kind?: string }>(c).catch(() => ({}) as { kind?: string })).kind);
    return startJob(c, "shelve", p, (l) => l.organize(p, kind), { label: `Organize ${kind === "threads" ? "tutor chats" : kind}` });
  });
  api.post("/projects/:pid/shelves/:id/rework", (c) => {
    const p = project(c);
    const s = store.get(p.id, "shelves", c.req.param("id"));
    if (!s) return fail(c, 404, "shelf not found");
    return startJob(c, "shelve", p, (l) => l.reworkShelf(p, s.id), { label: `Rework shelf · ${clip(s.name, 40)}` });
  });
  api.post("/projects/:pid/shelves/:id/merge", async (c) => {
    const p = project(c);
    const { from } = await body<{ from?: string[] }>(c);
    return c.json(offline().mergeShelves(p, c.req.param("id"), from ?? []));
  });
  /** Move an item to a shelf by hand (pinned), or to Unshelved with null. `:kind` is a collection (lenses, quizzes...). */
  api.put(`/projects/:pid/:kind{${SHELF_KINDS.join("|")}}/:id/shelf`, async (c) => {
    const p = project(c);
    const { shelf } = await body<{ shelf?: string | null }>(c);
    return c.json(offline().moveItem(p, shelfKind(c.req.param("kind")), c.req.param("id"), shelf ?? null));
  });
  api.post(`/projects/:pid/:kind{${SHELF_KINDS.join("|")}}/:id/reshelve`, async (c) => {
    const p = project(c);
    const kind = shelfKind(c.req.param("kind"));
    const id = c.req.param("id");
    if (!store.get(p.id, kind, id)) return fail(c, 404, "item not found");
    const { steer } = await body<{ steer?: string }>(c);
    return startJob(c, "shelve", p, (l) => l.reshelve(p, kind, id, steer), { label: `Re-shelve · ${titleOf(p.id, kind, id) || kind}`, target: id, targetKind: kind });
  });

  /** Rewrite one block of a lens in place (from a selection and an instruction); undo takes it back. */
}
