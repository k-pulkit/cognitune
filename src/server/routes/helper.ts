import { stream } from "hono/streaming";
import { startLive } from "../../core/agent/live.js";
import { Helper, HELPER_SYSTEM, type HelpRequest, type Piece } from "../../core/helper.js";
import { likelyFiles } from "../../core/likely.js";
import { patchOf, Workspace } from "../../core/workspace.js";
import type { DiffSpec, FileContent } from "../../core/types.js";
import type { RouteCtx } from "./ctx.js";

/** A project this small needs no filter: a look at its files shows them all. */
const SMALL = 40;

/** Running helpers, so a shutdown stops their agents. */
const running = new Set<Helper>();
export function stopHelpers(): void {
  for (const h of running) h.close();
}

/**
 * The reading helper (Alt on a name or on selected code): the answer streams back as JSON lines, `{by}` (which agent), `{text}` as it is written, then
 * `{done}`, `{stopped}` (a newer question took over) or `{error}`. Closing the request stops the reply.
 */
export function helperRoutes(ctx: RouteCtx): void {
  const { api, store, project, agent, onAgentReset, fail, body } = ctx;
  const byProject = new Map<string, Helper>();
  onAgentReset.push(() => {
    for (const h of byProject.values()) {
      h.close();
      running.delete(h);
    }
    byProject.clear();
  });

  api.post("/projects/:pid/helper", async (c) => {
    const p = project(c);
    const b = await body<{ project?: boolean; file?: string; name?: string; line?: number; question?: string; said?: string; diff?: DiffSpec; content?: string; old?: boolean; before?: { file?: string; text?: string; now?: string }; piece?: { file?: string; side?: string; from?: number; to?: number; text?: string } }>(c);
    const line = Number(b.line);
    const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
    const question = text(b.question, 1000), said = text(b.said, 6000);
    if (b.project && !question) return fail(c, 400, "ask a question");
    const s = b.piece;
    if (s && !(typeof s.file === "string" && typeof s.text === "string" && s.text.trim() && Number.isInteger(s.from) && Number.isInteger(s.to) && s.from! >= 1 && s.to! >= s.from!)) return fail(c, 400, "select some code");
    if (!b.project && (typeof b.file !== "string" || typeof b.name !== "string" || (!b.name && !s) || b.name.length > 200 || !Number.isInteger(line) || line < 1)) return fail(c, 400, "name a file, a line and a name");
    const a = agent();
    if (!a.helpers.length) return fail(c, 503, a.info.detail);
    const ws = new Workspace(p);
    const piece: Piece | undefined = s && { rel: ws.rel(s.file!), from: s.from!, to: s.to!, old: s.side === "old", text: s.text! };
    // An editor sends the text it shows: unsaved edits, or the old side of a diff.
    const read = (path: string) => (typeof b.content === "string" ? ws.asRead(path, b.content) : ws.read(path));
    const old = b.old === true || undefined;
    /** The diff on screen, every file of it, with `first` leading. */
    const changes = (first?: string) => {
      const known = fromGit(first);
      const x = b.before;
      // The two texts on screen win over git's: they have unsaved edits, and a diff may be one git cannot tell.
      if (typeof x?.file !== "string" || typeof x.text !== "string" || typeof x.now !== "string") return known;
      const rel = ws.rel(x.file), patch = patchOf(rel, x.text, x.now);
      return [...(patch ? [{ rel, patch }] : []), ...(known ?? []).filter((f) => f.rel !== rel)];
    };
    const fromGit = (first?: string) => {
      const d = b.diff;
      if (!d || typeof d.base !== "string" || typeof d.head !== "string") return undefined;
      try {
        const files = ws.diff({ repo: typeof d.repo === "string" && d.repo ? d.repo : undefined, base: d.base, head: d.head });
        return files.sort((x, y) => Number(y.path === first) - Number(x.path === first)).map((f) => ({ rel: ws.rel(f.path), patch: f.patch }));
      } catch {
        return undefined; // only context: the question stands without it
      }
    };
    let ask: HelpRequest;
    const repo = typeof b.file === "string" ? ws.repoOf(b.file) : undefined;
    const inside = repo && repo !== p.root ? ws.rel(repo) : undefined;
    /** Which files to start from; found anew for each follow-up, which may need others than the answer before. */
    const likely = (file?: FileContent, diff?: { rel: string }[]) => {
      const about = [question, b.project ? piece?.text.slice(0, 300) : undefined].filter(Boolean).join(" ");
      return async () => {
        const files = ws.filesFrom(repo);
        return files.length <= SMALL ? [] : likelyFiles({
          root: p.root, files, repo, open: file && { path: file.path, text: file.text }, name: b.project ? undefined : b.name || undefined,
          question: about || undefined, said, changed: diff?.map((d) => d.rel),
        });
      };
    };
    if (b.project) {
      let file;
      try {
        file = typeof b.file === "string" ? read(b.file) : undefined;
      } catch {
        // The file on screen is only context: one that is gone or binary does not stop the question.
      }
      ask = { project: { files: ws.files().map((f) => ws.rel(f)) }, file, old, piece, question: question!, said, repo: inside };
      ask.changes = changes(file?.path);
      ask.likely = likely(file, ask.changes);
    } else {
      const file = read(b.file!);
      ask = { file, old, name: b.name!, line, piece, question, said, repo: inside };
      ask.changes = changes(file.path);
      ask.likely = likely(file, ask.changes);
    }
    let h = byProject.get(p.id);
    if (!h) {
      const repos = ws.repos().map((r) => ws.rel(r.path));
      const o = { root: p.root, system: `${HELPER_SYSTEM}\n\nThe project folder is ${p.root}. File paths are relative to it.${repos.length > 1 ? ` It holds ${repos.length} git repositories: ${repos.slice(0, 40).join(", ")}.` : ""}` };
      h = new Helper(a.helpers.map(({ id, label }) => ({ label, start: () => startLive(id, store.settings(), o) })), Math.min(120, Math.max(1, Number(store.settings()["helper.idleMin"]) || 5)) * 60_000);
      byProject.set(p.id, h);
      running.add(h);
    }
    const helper = h;
    c.header("content-type", "application/x-ndjson; charset=utf-8");
    return stream(c, async (s) => {
      const gone = new AbortController();
      s.onAbort(() => gone.abort());
      const put = (m: unknown) => void s.write(`${JSON.stringify(m)}\n`);
      try {
        const all = await helper.ask(ask, put, gone.signal);
        await s.write(`${JSON.stringify(all ? { done: true } : { stopped: true })}\n`);
      } catch (e) {
        await s.write(`${JSON.stringify({ error: e instanceof Error ? e.message : String(e) })}\n`);
      }
    });
  });
}
