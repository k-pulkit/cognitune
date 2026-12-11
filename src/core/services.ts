import { progress as progressOf } from "./insights.js";
import * as P from "./prompts.js";
import * as T from "./tasks.js";
import { newId } from "./store.js";
import type { FileProgress, Hunt, LearningPath, Project, StopActivity } from "./types.js";
import { Workspace } from "./workspace.js";
import { notFound, UserError } from "./errors.js";
import { arr, now, num, str } from "./clean.js";
import { matchMarks, plantBugs } from "./hunt.js";

import { WalkLearn } from "./learn/walk.js";


const ACTIVITIES: StopActivity[] = ["lens", "walk", "quiz", "teachback"];

/**
 * The learning actions. Each one builds a prompt from real files, calls the agent, checks the
 * reply against its schema (one retry with the problems listed), and saves the result. Each area lives in
 * its own file under learn/, chained base <- lens <- shelves <- quiz <- practice <- tutor <- guide <- walk <- Learn.
 */
export class Learn extends WalkLearn {
  // ---- bug hunt --------------------------------------------------------------

  async hunt(project: Project, req: { file: string; level: number }): Promise<Hunt> {
    const ws = new Workspace(project);
    const file = ws.guard(req.file);
    const content = ws.read(file);
    const level = Math.min(3, Math.max(1, Math.round(req.level || 1))) as Hunt["level"];
    const raw = await this.ask(ws, T.hunt(level), `CODE:\n${this.bundle(ws, [file])}`, { plan: true });
    const { text, planted } = plantBugs(content.text, arr(raw.bugs));
    if (!planted.length) throw new Error("the model's bugs did not match the file; try again");
    return this.store.put(project.id, "hunts", {
      id: newId(), projectId: project.id, createdAt: now(), file, fileHash: content.hash, level, text, planted, marks: [],
    });
  }

  saveMarks(project: Project, id: string, marks: { line: number; why: string }[]): Hunt {
    const h = this.store.get(project.id, "hunts", id);
    if (!h) throw notFound("bug hunt");
    if (h.grade) throw new UserError("already graded", 409);
    h.marks = marks
      .map((m) => ({ line: num(m.line) ?? 0, why: str(m.why, 1000) }))
      .filter((m) => m.line >= 1)
      .slice(0, 20);
    return this.store.put(project.id, "hunts", h);
  }

  async huntgrade(project: Project, id: string): Promise<Hunt> {
    const ws = new Workspace(project);
    const h = this.store.get(project.id, "hunts", id);
    if (!h) throw notFound("bug hunt");
    const { found, falseAlarms, missed } = matchMarks(h.planted, h.marks);
    let fb = new Map<number, string>();
    let fa = new Map<number, string>();
    if (found.length || falseAlarms.length) {
      const numbered = h.text.split("\n").map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join("\n");
      const raw = await this.ask(
        ws, T.huntgrade(),
        P.huntgradePrompt(h.planted, found.map((f) => ({ line: f.mark.line, why: f.mark.why, bugLine: f.bug.line })), falseAlarms, numbered),
      );
      fb = new Map(arr(raw.found).map((x) => [num((x as Record<string, unknown>).line) ?? 0, str((x as Record<string, unknown>).feedback, 1000)]));
      fa = new Map(arr(raw.falseAlarms).map((x) => [num((x as Record<string, unknown>).line) ?? 0, str((x as Record<string, unknown>).feedback, 1000)]));
    }
    const score = Math.max(0, (found.length - 0.5 * falseAlarms.length) / h.planted.length);
    const grade = {
      at: now(),
      found: found.map((f) => ({ line: f.bug.line, what: f.bug.what, feedback: fb.get(f.bug.line) ?? fb.get(f.mark.line) ?? "" })),
      missed: missed.map((b) => ({ line: b.line, what: b.what })),
      falseAlarms: falseAlarms.map((m) => ({ line: m.line, feedback: fa.get(m.line) ?? "" })),
      score: Math.round(score * 100) / 100,
    };
    return this.saveOver(project.id, "hunts", id, (cur) => ({ ...cur, grade }));
  }

  // ---- learning path -----------------------------------------------------------

  async path(project: Project, req: { goal?: string; hubs: string[] }): Promise<LearningPath> {
    const ws = new Workspace(project);
    const all = ws.files();
    const rels = all.map((f) => ws.rel(f)).slice(0, 1500);
    const docs = all
      .filter((f) => /(^|\/)(readme|architecture|contributing|design)[^/]*\.md$/i.test(ws.rel(f)))
      .slice(0, 3);
    const docText = docs.length ? ws.bundle(docs, 24_000) : "";
    const raw = await this.ask(
      ws, T.path(), P.pathPrompt(rels, req.hubs.slice(0, 20).map((f) => ws.rel(f)), docText, req.goal?.trim()),
      { cache: true, plan: true },
    );
    const stops = arr(raw.stops).map((s) => {
      const o = s as Record<string, unknown>;
      const files = arr(o.files).map((f) => ws.absFromRel(str(f, 500))).filter((f): f is string => !!f).slice(0, 4);
      const activity = ACTIVITIES.includes(o.activity as StopActivity) ? (o.activity as StopActivity) : "lens";
      return { title: str(o.title, 120), files, why: str(o.why, 800), activity };
    }).filter((s) => s.files.length && s.title).slice(0, 14);
    if (stops.length < 2) throw new Error("the model's path named no files that exist here");
    return this.store.put(project.id, "paths", { id: newId(), projectId: project.id, createdAt: now(), title: str(raw.title, 120) || "Onboarding path", stops });
  }

  // ---- progress --------------------------------------------------------

  progress(project: Project): FileProgress[] {
    return progressOf(this.store, project);
  }
}
