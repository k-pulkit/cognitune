import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { newId } from "../store.js";
import type { Hole, HoleReview, Practice, PracticeFile, Project } from "../types.js";
import { langOf, Workspace } from "../workspace.js";
import { notFound, UserError } from "../errors.js";
import { arr, now, num, str, verdict } from "../clean.js";
import { applyHoles, cleanHoles, normalizePractice } from "../practice.js";

import { QuizLearn } from "./quiz.js";

/** Practice: code with holes to fill in, saved attempts, and the review of an attempt. The areas form one chain ending in Learn (services.ts). */
export class PracticeLearn extends QuizLearn {
  // ---- practice --------------------------------------------------------

  async practice(project: Project, req: { file?: string; files?: string[]; concept?: string; level: number }): Promise<Practice> {
    const ws = new Workspace(project);
    const level = (Math.min(Math.max(Math.round(req.level || 2), 1), 4)) as Practice["level"];
    const paths = [...new Set([...(req.files ?? []), ...(req.file ? [req.file] : [])].map((f) => ws.guard(f)))];
    // Data, config and text can be read for context but hold no logic to cut.
    const DATA = /\.(json|ya?ml|toml|ini|cfg|lock|csv|tsv|md|txt|svg|xml|html?|css)$/i;
    const code = paths.filter((f) => !DATA.test(f));
    if (!code.length) throw new UserError("practice needs at least one file with logic (code). These are data, config or text; add a source file.");
    const texts = new Map(paths.map((f) => [f, ws.read(f).text] as const));
    const concept = (req.concept ?? "").trim().slice(0, 300);
    const prompt =
      (concept ? `CONCEPT TO PRACTISE: ${concept}\n\n` : "") +
      `CODE FILES (holes may be cut from these):\n${this.bundle(ws, code)}` +
      (paths.length > code.length ? `\n\nCONTEXT FILES (read only, no holes):\n${this.bundle(ws, paths.filter((f) => DATA.test(f)))}` : "");
    const raw = await this.ask(ws, T.practice(level, !!concept, code.length > 1), prompt, { plan: true });
    // Match each hole to a file by the path the model saw; one code file needs no path.
    const byFile = new Map<string, unknown[]>();
    for (const h of arr(raw.holes)) {
      const want = str((h as Record<string, unknown>).file, 500);
      const hit = want ? code.find((f) => ws.rel(f) === want || ws.rel(f).endsWith(want) || want.endsWith(ws.rel(f))) : code.length === 1 ? code[0] : undefined;
      if (hit) byFile.set(hit, [...(byFile.get(hit) ?? []), h]);
    }
    const holes: Hole[] = [];
    const files: PracticeFile[] = [];
    for (const f of paths) {
      const original = texts.get(f)!;
      const lines = original.split("\n");
      // cleanHoles numbers from 1 per file; renumber across files so a hole id is unique in the practice.
      const mine = cleanHoles(byFile.get(f) ?? [], lines.length, lines).map((h, i) => ({ ...h, id: holes.length + i + 1, file: f }));
      holes.push(...mine);
      const holed = mine.length ? applyHoles(original, mine, langOf(f)) : original;
      files.push({ path: f, original, holed, attempt: holed });
    }
    if (!holes.length) throw new Error("the model found no lines with real logic to turn into holes; try other files or a higher level");
    // Files with holes first, in the order given; read-only context after them.
    files.sort((x, y) => Number(holes.some((h) => h.file === y.path)) - Number(holes.some((h) => h.file === x.path)));
    const first = files[0];
    const p: Practice = {
      id: newId(), projectId: project.id, createdAt: now(),
      concept: concept || str(raw.concept, 300) || undefined,
      files, file: first.path, level, original: first.original, holed: first.holed, holes, attempt: first.holed,
    };
    return this.store.put(project.id, "practice", p);
  }

  saveAttempt(project: Project, id: string, text: string, file?: string): Practice {
    const got = this.store.get(project.id, "practice", id);
    if (!got) throw notFound("practice");
    const p = normalizePractice(got);
    const f = p.files!.find((x) => x.path === file) ?? p.files![0];
    f.attempt = text.slice(0, 1_000_000);
    if (f.path === p.file) p.attempt = f.attempt;
    return this.store.put(project.id, "practice", p);
  }

  async review(project: Project, id: string): Promise<Practice> {
    const ws = new Workspace(project);
    const got = this.store.get(project.id, "practice", id);
    if (!got) throw notFound("practice");
    const p = normalizePractice(got);
    const parts = p.files!
      .map((f) => ({ rel: ws.rel(f.path), original: f.original, attempt: f.attempt, holes: p.holes.filter((h) => h.file === f.path) }))
      .filter((f) => f.holes.length);
    const raw = await this.ask(ws, T.review(), P.reviewPrompt(parts));
    const got2 = new Map(arr(raw.holes).map((h) => [num((h as Record<string, unknown>).id), h as Record<string, unknown>]));
    const holes: HoleReview[] = p.holes.map((h) => {
      const o = got2.get(h.id) ?? {};
      return { id: h.id, verdict: verdict(o.verdict), feedback: str(o.feedback) };
    });
    const review = { at: now(), holes, summary: str(raw.summary) };
    return this.saveOver(project.id, "practice", id, (cur) => ({ ...normalizePractice(cur), review }));
  }
}
