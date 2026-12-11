import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { Hono, type Context } from "hono";
import { makeAgent, type Agent } from "../core/agent/index.js";
import {
  dueCards, glossary, makeCard, openMisconceptions, pathDone, previewCard, rateCard, today,
} from "../core/insights.js";
import { Jobs } from "../core/jobs.js";
import { LENS_KINDS } from "../core/prompts.js";
import { depthOf, normalizeGuide } from "../core/guide.js";
import { archiveGuide, findGuide, guideKey, lensesByGuide, linkedLens, type GuideMake } from "../core/guide-source.js";
import { Learn, normalizePractice } from "../core/services.js";
import { items, prune, remove, usage } from "../core/storage.js";
import { COLLECTIONS, newId, type Collection, type Store } from "../core/store.js";
import { SHELF_KINDS } from "../core/types.js";
import type { AgentInfo, Answer, Card, DiffSpec, Graph, Guide, GuideRead, Hunt, Job, JobKind, LearningPath, Lens, Note, PathStop, Project, Rating, RelatedItem, Settings, ShelfKind, YamlSchema } from "../core/types.js";
import { projectNames } from "../core/nameIndex.js";
import { lspRoutes } from "./lsp.js";
import { browse, Workspace } from "../core/workspace.js";
import { lensMarkdown, quizMarkdown } from "./export.js";

/** Set at build time (tsup define); "dev" when run from source (tests, tsx). */
declare const __COGNITUNE_VERSION__: string | undefined;
export const VERSION = typeof __COGNITUNE_VERSION__ === "string" ? __COGNITUNE_VERSION__ : "dev";

/** JSON API under /api. The CLI mounts the built web app next to it. */
export function createApi(store: Store, opts: { pruneEveryMs?: number } = {}) {
  const api = new Hono();
  const jobs = new Jobs(store);

  // Any page open in the browser can POST to this local server as a "simple" request (text/plain, a form) with no
  // CORS preflight, and the body would still be read as JSON. A JSON content type cannot be sent cross-site without
  // a preflight, which this server never allows; other write methods always need one.
  api.use("*", async (c, next) => {
    if (c.req.method === "POST" && !c.req.header("content-type")?.toLowerCase().startsWith("application/json")) {
      return c.json({ error: "send JSON (content-type: application/json)" }, 415);
    }
    await next();
  });

  // Keep ~/.cognitune bounded: clean up now and every few hours.
  const sweep = () => {
    try {
      prune(store);
    } catch {
      /* a failed sweep must never stop the app */
    }
  };
  sweep();
  if (opts.pruneEveryMs) setInterval(sweep, opts.pruneEveryMs).unref();

  // The import graph takes seconds on a big multi-repo folder; keep it until the Map page's
  // Refresh asks for a new one (imports change far less often than the page is opened).
  const graphs = new Map<string, { at: number; g: Graph }>();
  const graphOf = (p: Project, refresh = false): Graph & { builtAt: string } => {
    let hit = graphs.get(p.id);
    if (!hit || refresh) {
      hit = { at: Date.now(), g: new Workspace(p).graph() };
      graphs.set(p.id, hit);
    }
    return { ...hit.g, builtAt: new Date(hit.at).toISOString() };
  };
  const hubs = (p: Project) => graphOf(p).nodes.filter((n) => n.fanIn > 0).sort((a, b) => b.fanIn - a.fanIn).map((n) => n.path);
  const offline = () => new Learn(store, { name: "none", complete: async () => "" });
  let current: { agent: Agent | null; info: AgentInfo } | null = null;
  const agent = () => (current ??= makeAgent(store.settings()));

  const fail = (c: Context, status: 400 | 404 | 503, error: string) => c.json({ error }, status);

  const project = (c: Context): Project => {
    const p = store.project(c.req.param("pid") ?? "");
    if (!p) throw new HttpError(404, "project not found");
    return p;
  };

  /** Start model work as a job. Fails fast when no model is set up. `meta` names it for the Activity list. */
  const startJob = (c: Context, kind: JobKind, p: Project, work: (l: Learn) => Promise<{ id: string }>, meta: Pick<Job, "label" | "target" | "targetKind"> = {}) => {
    const a = agent();
    if (!a.agent) return fail(c, 503, a.info.detail);
    const learn = new Learn(store, a.agent);
    return c.json(jobs.start(kind, p.id, () => work(learn), meta), 202);
  };
  /** "queue.ts", "queue.ts, worker.ts", "queue.ts +3". */
  const filesLabel = (files: (string | undefined)[] = []) => {
    const names = files.filter((f): f is string => !!f).map((f) => f.split("/").pop());
    return names.length <= 2 ? names.join(", ") : `${names[0]} +${names.length - 1}`;
  };
  const clip = (t: string, n = 70) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const titleOf = (pid: string, col: Collection, id: string) => {
    const x = store.get(pid, col, id) as { title?: string; question?: string } | undefined;
    return clip(x?.title || x?.question || "");
  };

  const body = async <T>(c: Context): Promise<T> => {
    try {
      return (await c.req.json()) as T;
    } catch {
      throw new HttpError(400, "body must be JSON");
    }
  };

  api.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    const msg = err instanceof Error ? err.message : String(err);
    const status = /outside the project|bad ref|not a file|pick at least|already graded|write a few|ask a question|write something|no open weak|pick a shelf|needs a file inside a git repo|no commits yet|not a git repository/.test(msg) ? 400 : /ENOENT|not found/.test(msg) ? 404 : 500;
    return c.json({ error: msg }, status);
  });

  // ---- app -------------------------------------------------------------

  // `started` names this server process: a client that lost contact can tell "the same server
  // answers again" from "a new server took its place" (only the second needs a page reload).
  const started = `${Date.now().toString(36)}-${process.pid}`;
  api.get("/health", (c) => c.json({ ok: true, version: VERSION, started, home: store.home, agent: agent().info }));
  // The web app reports its uncaught errors here, so they land in the server log (Output > cognitune in
  // VS Code) instead of a page console that is gone once the page reloads.
  api.post("/client-error", async (c) => {
    const b = await c.req.json<{ kind?: unknown; message?: unknown; stack?: unknown; url?: unknown }>().catch(() => ({}) as Record<string, unknown>);
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
    console.error(`[web] ${new Date().toISOString()} ${text(b.kind, 40) || "error"} at ${text(b.url, 300)}: ${text(b.message, 1000)}${b.stack ? `\n${text(b.stack, 4000)}` : ""}`);
    return c.json({ ok: true });
  });
  api.get("/lens-kinds", (c) => c.json(LENS_KINDS));

  api.get("/settings", (c) => c.json({ settings: store.settings(), agent: agent().info, home: store.home }));
  api.put("/settings", async (c) => {
    const s = store.saveSettings(await body<Partial<Settings>>(c));
    current = null; // re-pick the adapter with the new settings
    return c.json({ settings: s, agent: agent().info, home: store.home });
  });

  api.get("/browse", (c) => {
    const path = c.req.query("path") || homedir();
    if (!existsSync(path) || !statSync(path).isDirectory()) return fail(c, 404, "folder not found");
    return c.json(browse(path));
  });

  api.get("/jobs", (c) => c.json(jobs.history()));
  api.get("/projects/:pid/jobs", (c) => c.json(jobs.recent(project(c).id)));
  api.get("/storage", (c) => c.json(usage(store)));
  api.get("/storage/items", (c) => c.json(items(store)));
  api.post("/storage/remove", async (c) => {
    const body = await c.req.json<{ ids?: string[] }>().catch(() => ({ ids: [] as string[] }));
    const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === "string") : [];
    return c.json({ ...remove(store, ids), usage: usage(store) });
  });
  api.post("/storage/prune", (c) => c.json({ ...prune(store), usage: usage(store) }));

  api.get("/jobs/:id", (c) => {
    const j = jobs.get(c.req.param("id"));
    return j ? c.json(j) : fail(c, 404, "job not found");
  });

  // ---- projects --------------------------------------------------------

  api.get("/projects", (c) => c.json(store.projects()));
  api.post("/projects", async (c) => {
    const { root, name } = await body<{ root?: string; name?: string }>(c);
    if (!root || !existsSync(root) || !statSync(root).isDirectory()) return fail(c, 400, "not a folder");
    return c.json(store.openProject(root, name));
  });
  api.get("/projects/:pid", (c) => {
    const p = project(c);
    return c.json({ ...p, running: jobs.running(p.id) });
  });
  api.patch("/projects/:pid", async (c) => {
    const p = project(c);
    const patch = await body<{ name?: string; contexts?: string[]; yamlSchemas?: YamlSchema[] }>(c);
    if (patch.yamlSchemas && !(Array.isArray(patch.yamlSchemas) && patch.yamlSchemas.every((s) => typeof s?.schema === "string" && typeof s?.files === "string"))) {
      return fail(c, 400, "yamlSchemas must be a list of { schema, files }");
    }
    if (patch.yamlSchemas) patch.yamlSchemas = patch.yamlSchemas.map((s) => ({ schema: s.schema.trim(), files: s.files.trim() })).filter((s) => s.schema && s.files);
    for (const ctx of patch.contexts ?? []) {
      if (!existsSync(ctx) || !statSync(ctx).isDirectory()) return fail(c, 400, `not a folder: ${ctx}`);
    }
    return c.json(store.updateProject(p.id, patch));
  });
  api.delete("/projects/:pid", (c) => {
    store.forgetProject(project(c).id);
    return c.json({ ok: true });
  });

  // ---- files and git ---------------------------------------------------

  api.get("/projects/:pid/tree", (c) => c.json(new Workspace(project(c)).tree()));
  api.get("/projects/:pid/file", (c) => c.json(new Workspace(project(c)).read(c.req.query("path") ?? "")));
  lspRoutes(api, { store, jobs, project });

  // Names in the project's code, for completions; `exclude` (repeatable) leaves files out.
  api.get("/projects/:pid/names", (c) => {
    const ws = new Workspace(project(c));
    const exclude = (c.req.queries("exclude") ?? []).flatMap((f) => {
      try {
        return [ws.guard(f)];
      } catch {
        return [];
      }
    });
    return c.json(projectNames(ws, exclude));
  });
  api.get("/projects/:pid/repos", (c) => c.json(new Workspace(project(c)).repos()));
  api.get("/projects/:pid/refs", (c) => c.json(new Workspace(project(c)).refs(c.req.query("repo") || undefined)));
  api.get("/projects/:pid/diff", (c) => {
    const spec: DiffSpec = { repo: c.req.query("repo") || undefined, base: c.req.query("base") || "HEAD", head: c.req.query("head") ?? "" };
    // ?path=<abs>&full=1: one file with every line as context (the whole-file view and its colours).
    const only = c.req.query("path") || undefined;
    return c.json(new Workspace(project(c)).diff(spec, { only, full: c.req.query("full") === "1" }));
  });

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
    const has = (files: (string | undefined)[] = []) => files.includes(file);
    const pct = (n: number) => `${Math.round(n * 100)}%`;
    const out: RelatedItem[] = [
      ...store.list(p.id, "lenses").filter((l) => has(l.files)).map((l) => ({ kind: "lens" as const, id: l.id, title: l.title, createdAt: l.createdAt, note: l.kind })),
      ...store.list(p.id, "quizzes").filter((q) => has(q.files)).map((q) => ({
        kind: "quiz" as const, id: q.id, title: q.title, createdAt: q.createdAt,
        note: q.attempts.length ? `best ${pct(Math.max(...q.attempts.map((a) => a.score)))}` : "not taken",
      })),
      ...store.list(p.id, "walks").filter((w) => w.file === file).map((w) => ({
        kind: "walk" as const, id: w.id, title: "Walkthrough", createdAt: w.createdAt, note: `${w.blocks.filter((b) => b.verdict).length}/${w.blocks.length} checked`,
      })),
      ...store.list(p.id, "practice").filter((x) => x.file === file || has(x.files?.map((f) => f.path))).map((x) => ({
        kind: "practice" as const, id: x.id, title: `Practice, level ${x.level}`, createdAt: x.createdAt, note: x.review ? "reviewed" : "open",
      })),
      ...store.list(p.id, "hunts").filter((h) => h.file === file).map((h) => ({
        kind: "hunt" as const, id: h.id, title: "Bug hunt", createdAt: h.createdAt, note: h.grade ? pct(h.grade.score) : "open",
      })),
      ...store.list(p.id, "teachbacks").filter((t) => has(t.files)).map((t) => ({
        kind: "teachback" as const, id: t.id, title: t.text.slice(0, 80) || "Teach-back", createdAt: t.createdAt, note: t.grade ? `${t.grade.score}/5` : undefined,
      })),
      ...store.list(p.id, "threads").filter((t) => has(t.files)).map((t) => ({ kind: "tutor" as const, id: t.id, title: t.title, createdAt: t.createdAt })),
      ...store.list(p.id, "cards").filter((x) => x.file === file).map((x) => ({ kind: "card" as const, id: x.id, title: x.front, createdAt: x.createdAt, note: x.kind })),
      ...store.list(p.id, "notes").filter((n) => n.file === file).map((n) => ({
        kind: "note" as const, id: n.id, title: n.text.slice(0, 100), createdAt: n.createdAt, note: n.line ? `line ${n.line}` : undefined,
      })),
    ];
    return c.json(out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  });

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
    if (!SHELF_KINDS.includes(k as ShelfKind)) throw new HttpError(400, `not a shelf kind: ${k}`);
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

  // ---- progress --------------------------------------------------------

  api.get("/projects/:pid/progress", (c) => {
    const p = project(c);
    return c.json(offline().progress(p));
  });

  api.post("/projects/:pid/estimate", async (c) => {
    const { files } = await body<{ files?: string[] }>(c);
    return c.json(offline().estimate(project(c), files ?? []));
  });

  // ---- shared item routes ---------------------------------------------------

  /** GET list, GET one and DELETE (archive) for a collection. */
  const crud = (name: string, col: Collection, view: (x: never) => unknown = (x) => x) => {
    api.get(`/projects/:pid/${name}`, (c) => c.json(store.list(project(c).id, col).map((x) => view(x as never))));
    api.get(`/projects/:pid/${name}/:id`, (c) => {
      const x = store.get(project(c).id, col, c.req.param("id"));
      return x ? c.json(view(x as never)) : fail(c, 404, `${name} item not found`);
    });
    api.delete(`/projects/:pid/${name}/:id`, (c) => c.json({ ok: store.archive(project(c).id, col, c.req.param("id")) }));
  };

  // ---- cards -----------------------------------------------------------------

  const withPreview = (card: Card) => ({ ...card, next: previewCard(card) });
  api.get("/projects/:pid/cards/due", (c) => c.json(dueCards(store, project(c).id).map(withPreview)));
  crud("cards", "cards");
  crud("shelves", "shelves");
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
    if (!m) return fail(c, 404, "not found");
    m.resolvedAt = new Date().toISOString();
    return c.json(store.put(p.id, "misconceptions", m));
  });
  api.delete("/projects/:pid/misconceptions/:id", (c) => c.json({ ok: store.archive(project(c).id, "misconceptions", c.req.param("id")) }));

  // ---- teach-back, tutor, walkthrough, bug hunt -------------------------------------

  crud("teachbacks", "teachbacks");
  api.post("/projects/:pid/teachbacks", async (c) => {
    const p = project(c);
    const req = await body<{ files?: string[]; text?: string; diff?: DiffSpec }>(c);
    return startJob(c, "teachback", p, (l) => l.teachback(p, { files: req.files ?? [], text: req.text ?? "", diff: req.diff }), { label: `Teach-back · ${filesLabel(req.files)}` });
  });

  // ---- guides ----------------------------------------------------------------

  /** A guide as sent to the web: today's shape, with the id of the lens made from it. */
  const guideView = (g: Guide, lens: Lens | undefined): GuideRead => ({ ...normalizeGuide(g), lensId: lens?.id });
  /** Every guide, with its lens and whether the code changed since it was made (the Library's mark). */
  api.get("/projects/:pid/guides", (c) => {
    const p = project(c);
    const lenses = lensesByGuide(store, p.id);
    const current = (g: Guide) => {
      try {
        return guideKey(p, { files: g.scope.picked ?? g.scope.files, diff: g.scope.kind === "diff" ? g.scope.diff : undefined }) === g.scope.key;
      } catch {
        return false; // a file or ref that is gone: the code is not what the guide was made for
      }
    };
    return c.json(store.list(p.id, "guides").map((g) => ({ ...guideView(g, lenses.get(g.id)), changed: !current(g) })));
  });
  api.get("/projects/:pid/guides/:id", (c) => {
    const p = project(c);
    const g = store.get(p.id, "guides", c.req.param("id"));
    return g ? c.json(guideView(g, linkedLens(store, p.id, g.id))) : fail(c, 404, "guides item not found");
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
    const b = (raw && typeof raw === "object" ? raw : {}) as { files?: unknown; diff?: unknown; steer?: unknown; depth?: unknown; update?: unknown };
    const files = Array.isArray(b.files) ? b.files.filter((f): f is string => typeof f === "string") : [];
    if (!files.length) throw new HttpError(400, "pick at least one file");
    const how = {
      steer: typeof b.steer === "string" ? b.steer : undefined,
      depth: depthOf(b.depth),
      update: typeof b.update === "string" && b.update ? b.update : undefined,
    };
    if (b.diff === undefined || b.diff === null) return { files, diff: undefined, ...how };
    // A diff that is half there must not quietly turn into a guide of whole files.
    const d = b.diff as { repo?: unknown; base?: unknown; head?: unknown };
    if (typeof d !== "object" || typeof d.base !== "string" || !d.base || typeof d.head !== "string") throw new HttpError(400, "bad diff: it needs a base and a head");
    return { files, diff: { repo: typeof d.repo === "string" && d.repo ? d.repo : undefined, base: d.base, head: d.head } as DiffSpec, ...how };
  };
  /** The saved guide for a selection, if the code is still the same: no model call. */
  api.post("/projects/:pid/guides/find", async (c) => {
    const p = project(c);
    const found = findGuide(store, p, await guideReq(c));
    const view = (g: Guide) => guideView(g, linkedLens(store, p.id, g.id));
    return c.json({ ...found, guide: found.guide && view(found.guide), older: found.older && { ...found.older, guide: view(found.older.guide) } });
  });
  api.post("/projects/:pid/guides", async (c) => {
    const p = project(c);
    const req = await guideReq(c);
    guideKey(p, req); // bad files or refs fail here with a 400, not later inside the job
    return startJob(c, "guide", p, (l) => l.guide(p, req), { label: `Guide · ${filesLabel(req.files)}` });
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
    try {
      return c.json(await new Learn(store, a.agent).guideRefine(p, req));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // The reader's input (no steer, one file, a pick of nothing) is a 400; a failed model call stays a 500.
      if (/^(write a steer first|tick at least two files|the model picked none)/.test(msg)) return fail(c, 400, msg);
      throw e;
    }
  });

  /** A question on selected lines of a guide: the answer becomes a note under the last one. */
  api.post("/projects/:pid/guides/:id/ask", async (c) => {
    const p = project(c);
    const id = c.req.param("id");
    if (!store.get(p.id, "guides", id)) return fail(c, 404, "guides item not found");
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
    if (!g) return fail(c, 404, "guides item not found");
    const noteId = c.req.param("noteId");
    if (!g.notes.some((n) => n.id === noteId)) return fail(c, 404, "note not found");
    const b = await body<{ question?: string }>(c);
    if (!b.question?.trim()) return fail(c, 400, "ask a question");
    return startJob(c, "guide", p, (l) => l.guideAsk(p, id, { noteId, question: b.question! }), { label: `Question · ${clip(b.question, 50)}`, target: id });
  });

  crud("threads", "threads");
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

  crud("walks", "walks");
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
  crud("hunts", "hunts", huntView as (x: never) => unknown);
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

  // ---- orientation ------------------------------------------------------------------

  api.get("/projects/:pid/graph", (c) => c.json(graphOf(project(c), c.req.query("refresh") === "1")));
  api.get("/projects/:pid/glossary", (c) => c.json(glossary(store, project(c).id)));

  const pathView = (x: LearningPath) => ({ ...x, done: pathDone(store, x) });
  crud("paths", "paths", pathView as (x: never) => unknown);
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

  return api;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "export";

function download(c: Context, name: string, text: string, type = "text/markdown; charset=utf-8") {
  return c.body(text, 200, { "content-type": type, "content-disposition": `attachment; filename="${name}"` });
}

export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 503,
    message: string,
  ) {
    super(message);
  }
}
