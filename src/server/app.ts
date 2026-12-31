import { migrateFeatures } from "../core/features.js";
import { join } from "node:path";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { LENS_KINDS } from "../core/prompts.js";
import { items, prune, remove, usage } from "../core/storage.js";
import { type Store } from "../core/store.js";
import { MODEL_PROVIDERS, type ModelProvider, type Settings, type YamlSchema } from "../core/types.js";
import { browse } from "../core/workspace.js";
import { listModels, testModel } from "../core/agent/models.js";

import { filesRoutes } from "./routes/files.js";
import { lensesRoutes } from "./routes/lenses.js";
import { shelvesRoutes } from "./routes/shelves.js";
import { quizzesRoutes } from "./routes/quizzes.js";
import { cardsRoutes } from "./routes/cards.js";
import { guidesRoutes } from "./routes/guides.js";
import { activitiesRoutes } from "./routes/activities.js";
import { orientationRoutes } from "./routes/orientation.js";
import { helperRoutes } from "./routes/helper.js";
import { skillsRoutes } from "./routes/skills.js";
import { makeCtx } from "./routes/ctx.js";

import { VERSION } from "../core/meta.js";
import { folderAt } from "../core/folder.js";
import { thisSide } from "../core/wsl.js";
export { VERSION };

/** JSON API under /api. The CLI mounts the built web app next to it. */
export function createApi(store: Store, opts: { pruneEveryMs?: number } = {}) {
  // First start with feature switches: features that already hold data stay on (design/features.md).
  migrateFeatures(store);
  const ctx = makeCtx(store, opts);
  const { api, jobs, project, agent, resetAgent, fail, body } = ctx;
  // ---- app -------------------------------------------------------------

  // `started` names this server process: a client that lost contact can tell "the same server
  // answers again" from "a new server took its place" (only the second needs a page reload).
  const started = `${Date.now().toString(36)}-${process.pid}`;
  api.get("/health", (c) => c.json({ ok: true, version: VERSION, started, home: store.home, side: thisSide(), agent: agent().info }));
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
    resetAgent(); // re-pick the adapter with the new settings
    return c.json({ settings: s, agent: agent().info, home: store.home });
  });

  // The models a backend accepts, for the Settings pickers. A failed fetch is a list with `error`, not a failed request.
  const PROVIDERS: readonly ModelProvider[] = MODEL_PROVIDERS;
  const asProvider = (v: unknown) => (PROVIDERS.includes(v as ModelProvider) ? (v as ModelProvider) : null);
  api.get("/agent/models", async (c) => {
    const provider = asProvider(c.req.query("provider"));
    if (!provider) return fail(c, 400, `provider must be one of ${PROVIDERS.join(", ")}`);
    return c.json(await listModels(provider, store.settings(), { refresh: c.req.query("refresh") === "1", cacheFile: join(store.home, "models.json") }));
  });
  api.post("/agent/models/test", async (c) => {
    const b = await body<{ provider?: unknown; model?: unknown }>(c);
    const provider = asProvider(b.provider);
    const model = typeof b.model === "string" ? b.model.trim() : "";
    if (!provider) return fail(c, 400, `provider must be one of ${PROVIDERS.join(", ")}`);
    if (!model) return fail(c, 400, "type a model first");
    return c.json(await testModel(provider, store.settings(), model));
  });

  api.get("/browse", (c) => {
    const { dir, problem } = folderAt(c.req.query("path") || homedir());
    return problem ? fail(c, 404, problem) : c.json(browse(dir));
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
    if (!root) return fail(c, 400, "no folder was given");
    const { dir, problem } = folderAt(root);
    return problem ? fail(c, 400, problem) : c.json(store.openProject(dir, name));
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
    if (patch.contexts) {
      const found = patch.contexts.map(folderAt), bad = found.find((f) => f.problem);
      if (bad?.problem) return fail(c, 400, bad.problem);
      patch.contexts = found.map((f) => f.dir);
    }
    return c.json(store.updateProject(p.id, patch));
  });
  api.delete("/projects/:pid", (c) => {
    store.forgetProject(project(c).id);
    return c.json({ ok: true });
  });

  filesRoutes(ctx);
  lensesRoutes(ctx);
  shelvesRoutes(ctx);
  quizzesRoutes(ctx);
  cardsRoutes(ctx);
  activitiesRoutes(ctx);
  guidesRoutes(ctx);
  orientationRoutes(ctx);
  skillsRoutes(ctx);
  helperRoutes(ctx);
  return api;
}
