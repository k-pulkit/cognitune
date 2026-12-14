import type { Context } from "hono";
import { notFound, UserError } from "../../core/errors.js";
import { VERSION } from "../../core/meta.js";
import { installSkill, launcherPath, removeSkill, SKILL_NAME, skillArchive, SKILLS, skillStatus, type SkillScope } from "../../core/skills.js";
import type { RouteCtx } from "./ctx.js";

/** The skills for coding agents (guide, lens, cards), for the user or for one project (?project=<id>). */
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
    // Older clients name no skill: they mean the guide skill.
    const name = c.req.query("skill") || SKILL_NAME;
    if (!SKILLS.some((d) => d.name === name)) throw new UserError(`no such skill: ${name}`);
    return { name, scope, root };
  };
  api.get("/skills", (c) => {
    const root = skillRoot(c);
    return c.json({ version: VERSION, skills: SKILLS.flatMap((d) => [skillStatus(d.name, "user", VERSION), ...(root ? [skillStatus(d.name, "project", VERSION, root)] : [])]) });
  });
  api.put("/skills/:scope", (c) => {
    const { name, scope, root } = skillScope(c);
    return c.json(installSkill(name, scope, { version: VERSION, command: launcherPath(store.home), root }));
  });
  api.delete("/skills/:scope", (c) => {
    const { name, scope, root } = skillScope(c);
    return c.json(removeSkill(name, scope, { version: VERSION, archiveDir: skillArchive(store.home), root }));
  });
}
