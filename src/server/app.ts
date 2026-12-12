import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Context } from "hono";
import { notFound, UserError } from "../core/errors.js";
import { LENS_KINDS } from "../core/prompts.js";
import { items, prune, remove, usage } from "../core/storage.js";
import { type Store } from "../core/store.js";
import type { Settings, YamlSchema } from "../core/types.js";
import { browse } from "../core/workspace.js";
import { changedItems } from "../core/changed.js";
import { installSkill, launcherPath, removeSkill, skillStatus, type SkillScope } from "../core/skills.js";

import { filesRoutes } from "./routes/files.js";
import { lensesRoutes } from "./routes/lenses.js";
import { shelvesRoutes } from "./routes/shelves.js";
import { quizzesRoutes } from "./routes/quizzes.js";
import { cardsRoutes } from "./routes/cards.js";
import { guidesRoutes } from "./routes/guides.js";
import { activitiesRoutes } from "./routes/activities.js";
import { orientationRoutes } from "./routes/orientation.js";
import { makeCtx } from "./routes/ctx.js";

/** Set at build time (tsup define); "dev" when run from source (tests, tsx). */
declare const __COGNITUNE_VERSION__: string | undefined;
export const VERSION = typeof __COGNITUNE_VERSION__ === "string" ? __COGNITUNE_VERSION__ : "dev";

/** JSON API under /api. The CLI mounts the built web app next to it. */
export function createApi(store: Store, opts: { pruneEveryMs?: number } = {}) {
  const ctx = makeCtx(store, opts);
  const { api, jobs, project, agent, resetAgent, fail, body } = ctx;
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
    resetAgent(); // re-pick the adapter with the new settings
    return c.json({ settings: s, agent: agent().info, home: store.home });
  });

  // The cognitune-guide skill for coding agents, for the user or for one project (?project=<id>).
  const skillRoot = (c: Context) => {
    const pid = c.req.query("project");
    if (!pid) return undefined;
    const p = store.project(pid);
    if (!p) throw notFound("project");
    return p.root;
  };
  const skillScope = (c: Context) => {
    const scope = c.req.param("scope") as SkillScope;
    if (scope !== "user" && scope !== "project") throw new UserError("scope must be user or project");
    const root = skillRoot(c);
    if (scope === "project" && !root) throw new UserError("a project skill needs ?project=<id>");
    return { scope, root };
  };
  api.get("/skills", (c) => {
    const root = skillRoot(c);
    return c.json({ version: VERSION, skills: [skillStatus("user", VERSION), ...(root ? [skillStatus("project", VERSION, root)] : [])] });
  });
  api.put("/skills/:scope", (c) => {
    const { scope, root } = skillScope(c);
    return c.json(installSkill(scope, { version: VERSION, command: launcherPath(store.home), root }));
  });
  api.delete("/skills/:scope", (c) => {
    const { scope, root } = skillScope(c);
    return c.json(removeSkill(scope, { version: VERSION, archiveDir: join(store.home, "archive", "skills"), root }));
  });

  api.get("/browse", (c) => {
    const path = c.req.query("path") || homedir();
    if (!existsSync(path) || !statSync(path).isDirectory()) return fail(c, 404, "folder not found");
    return c.json(browse(path));
  });

  api.get("/jobs", (c) => c.json(jobs.history()));
  api.get("/projects/:pid/jobs", (c) => c.json(jobs.recent(project(c).id)));
  /** Library items whose code changed since they were made, for the "Code changed" filter. */
  api.get("/projects/:pid/changed", (c) => c.json(changedItems(store, project(c))));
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
    for (const dir of patch.contexts ?? []) {
      if (!existsSync(dir) || !statSync(dir).isDirectory()) return fail(c, 400, `not a folder: ${dir}`);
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
  return api;
}
