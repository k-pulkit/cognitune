import type { Context } from "hono";
import { notFound, UserError } from "../../core/errors.js";
import { VERSION } from "../../core/meta.js";
import { installSkill, launcherPath, removeSkill, skillArchive, skillStatus, type SkillScope } from "../../core/skills.js";
import type { RouteCtx } from "./ctx.js";

/** The cognitune-guide skill for coding agents, for the user or for one project (?project=<id>). */
export function skillsRoutes(ctx: RouteCtx): void {
  const { api, store } = ctx;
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
    return c.json(removeSkill(scope, { version: VERSION, archiveDir: skillArchive(store.home), root }));
  });
}
