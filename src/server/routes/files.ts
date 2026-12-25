import type { DiffSpec } from "../../core/types.js";
import { projectNames } from "../../core/nameIndex.js";
import { textUses, withText } from "../../core/uses.js";
import { lspRoutes } from "../lsp.js";
import { Workspace } from "../../core/workspace.js";

import type { RouteCtx } from "./ctx.js";

/** The file tree, file text, names, git repos, refs and diffs, code intelligence, progress and size estimates. */
export function filesRoutes(ctx: RouteCtx): void {
  const { api, store, jobs, project, offline, body } = ctx;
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
  // Where a name is written: a whole-word search, or the text of the places a language server gave.
  api.get("/projects/:pid/uses", (c) => c.json(textUses(new Workspace(project(c)), c.req.query("name") ?? "", c.req.query("from") || undefined)));
  api.post("/projects/:pid/uses", async (c) => {
    const { at } = await body<{ at?: { path?: unknown; line?: unknown; col?: unknown }[] }>(c);
    const places = (Array.isArray(at) ? at : []).slice(0, 5000).flatMap((a) => (typeof a?.path === "string" ? [{ path: a.path, line: Number(a.line), col: Number(a.col) }] : []));
    return c.json(withText(new Workspace(project(c)), places));
  });
  api.get("/projects/:pid/repos", (c) => c.json(new Workspace(project(c)).repos()));
  api.get("/projects/:pid/refs", (c) => c.json(new Workspace(project(c)).refs(c.req.query("repo") || undefined)));
  api.get("/projects/:pid/diff", (c) => {
    const spec: DiffSpec = { repo: c.req.query("repo") || undefined, base: c.req.query("base") || "HEAD", head: c.req.query("head") ?? "" };
    // ?path=<abs>&full=1: one file with every line as context (the whole-file view and its colours).
    const only = c.req.query("path") || undefined;
    return c.json(new Workspace(project(c)).diff(spec, { only, full: c.req.query("full") === "1" }));
  });

  // ---- progress --------------------------------------------------------

  api.get("/projects/:pid/progress", (c) => {
    const p = project(c);
    return c.json(offline().progress(p));
  });

  api.post("/projects/:pid/estimate", async (c) => {
    const { files } = await body<{ files?: string[] }>(c);
    return c.json(offline().estimate(project(c), files ?? []));
  });
}
