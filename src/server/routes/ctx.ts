import { Hono, type Context } from "hono";
import { makeAgent } from "../../core/agent/index.js";
import { Jobs } from "../../core/jobs.js";
import { Learn } from "../../core/services.js";
import { prune } from "../../core/storage.js";
import { type Collection, type Store } from "../../core/store.js";
import type { Graph, Job, JobKind, Project } from "../../core/types.js";
import { Workspace } from "../../core/workspace.js";
import { notFound, UserError } from "../../core/errors.js";


/**
 * What every group of routes shares: the router (with its error handler and the JSON-only rule), the store and
 * the job runner, the project lookup, the model agent, and small helpers. Built once per createApi.
 */
export function makeCtx(store: Store, opts: { pruneEveryMs?: number } = {}) {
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
  let current: ReturnType<typeof makeAgent> | null = null;
  /** Run when the model settings change (a running helper must not keep the old model). */
  const onAgentReset: (() => void)[] = [];
  const agent = () => (current ??= makeAgent(store.settings()));
  /** After a settings change: the next call picks the adapter again. */
  const resetAgent = () => {
    current = null;
    for (const f of onAgentReset) f();
  };

  const fail = (c: Context, status: 400 | 404 | 503, error: string) => c.json({ error }, status);

  const project = (c: Context): Project => {
    const p = store.project(c.req.param("pid") ?? "");
    if (!p) throw notFound("project");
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
      throw new UserError("body must be JSON");
    }
  };

  // The status comes from the error, never from its wording: a UserError says which; anything else is a 500.
  api.onError((err, c) => {
    if (err instanceof UserError) return c.json({ error: err.message }, err.status);
    const msg = err instanceof Error ? err.message : String(err);
    // A file the reader named that is gone (open, stat), but not a program that is missing (spawn).
    const e = err as NodeJS.ErrnoException;
    if (e.code === "ENOENT" && !String(e.syscall ?? "").startsWith("spawn")) return c.json({ error: msg }, 404);
    return c.json({ error: msg }, 500);
  });
  // ---- shared item routes ---------------------------------------------------

  /** GET list, GET one and DELETE (archive) for a collection. */
  /** `noun` names one item in a 404: "walkthrough not found". */
  const crud = (name: string, col: Collection, noun: string, view: (x: never) => unknown = (x) => x) => {
    api.get(`/projects/:pid/${name}`, (c) => c.json(store.list(project(c).id, col).map((x) => view(x as never))));
    api.get(`/projects/:pid/${name}/:id`, (c) => {
      const x = store.get(project(c).id, col, c.req.param("id"));
      return x ? c.json(view(x as never)) : fail(c, 404, `${noun} not found`);
    });
    api.delete(`/projects/:pid/${name}/:id`, (c) => c.json({ ok: store.archive(project(c).id, col, c.req.param("id")) }));
  };
  return { api, store, jobs, resetAgent, onAgentReset, project, startJob, agent, offline, fail, body, filesLabel, clip, titleOf, crud, graphOf, hubs };
}

export type RouteCtx = ReturnType<typeof makeCtx>;

/** A file name from a title: "Watermarks vs windows" -> "watermarks-vs-windows". */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "export";

/** Send text as a file to save. */
export function download(c: Context, name: string, text: string, type = "text/markdown; charset=utf-8") {
  return c.body(text, 200, { "content-type": type, "content-disposition": `attachment; filename="${name}"` });
}
