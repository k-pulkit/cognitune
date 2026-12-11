import { makeCard, openMisconceptions, recordMisconception, resolveMisconception } from "../insights.js";
import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { newId } from "../store.js";
import type { Answer, Attempt, DiffSpec, Grade, Project, Quiz } from "../types.js";
import { SHELF_KINDS } from "../types.js";
import { Workspace } from "../workspace.js";
import { notFound, UserError } from "../errors.js";
import { arr, now, num, scoreOf, str, verdict } from "../clean.js";

import { ShelfLearn } from "./shelves.js";

/** Quizzes: questions on files, a shelf or open weak spots, and grading the answers. The areas form one chain ending in Learn (services.ts). */
export class QuizLearn extends ShelfLearn {
  // ---- quiz ------------------------------------------------------------

  async quiz(
    project: Project, req: { files: string[]; diff?: DiffSpec; lensId?: string; shelfId?: string; count?: number; weak?: boolean; weakIds?: string[];
      /** What the learner read, when it is not one lens (a shelf quiz). */
      lensSummary?: string },
  ): Promise<Quiz> {
    if (req.shelfId) {
      // A shelf quiz mixes the topic's lenses: their files as the code, their ideas as what was read.
      const shelf = this.store.get(project.id, "shelves", req.shelfId);
      if (!shelf) throw notFound("shelf");
      const on = this.store.list(project.id, "lenses").filter((l) => l.shelf === shelf.id);
      // Files from everything on the shelf; what was read, from its lenses.
      const other = SHELF_KINDS.filter((k) => k !== "lenses" && k !== "quizzes").flatMap((k) => this.shelvedItems(project.id, k).filter((x) => x.shelf === shelf.id))
        .flatMap((x) => { const o = x as { files?: unknown; file?: unknown; scope?: { files?: unknown } }; return [...(Array.isArray(o.scope?.files) ? (o.scope.files as string[]) : []), ...(Array.isArray(o.files) ? o.files.map((f) => (typeof f === "string" ? f : (f as { path: string }).path)) : []), ...(typeof o.file === "string" ? [o.file] : [])]; });
      const files = [...new Set([...on.flatMap((l) => l.files), ...other])].slice(0, 20);
      if (!files.length) throw new UserError("this shelf has nothing to quiz on yet");
      // A guide's brief is read too; its lens, if any, is already in `on`.
      const guides = this.store.list(project.id, "guides").filter((g) => g.shelf === shelf.id);
      const read = [...on.map((l) => `- ${l.title}: ${l.tldr ?? l.summary.slice(0, 300)}`), ...guides.map((g) => `- ${g.title}: ${g.summary.slice(0, 300)}`)].join("\n") || undefined;
      return this.makeQuiz(project, { files, count: req.count ?? Math.min(8, Math.max(4, on.length + 3)), lensSummary: read }, { shelf });
    }
    return this.makeQuiz(project, req);
  }

  /** Write and save one quiz. `onShelf`: a shelf quiz, saved once with the shelf's name in its title and on that shelf. */
  protected async makeQuiz(
    project: Project, req: { files: string[]; diff?: DiffSpec; lensId?: string; count?: number; weak?: boolean; weakIds?: string[]; lensSummary?: string },
    onShelf?: { shelf: { id: string; name: string } },
  ): Promise<Quiz> {
    const ws = new Workspace(project);
    const lens = req.lensId ? this.store.get(project.id, "lenses", req.lensId) : undefined;
    const pick = req.weakIds?.length ? new Set(req.weakIds) : undefined;
    const weak = req.weak ? openMisconceptions(this.store, project.id).filter((m) => !pick || pick.has(m.id)).slice(0, 6) : [];
    if (req.weak && !weak.length) throw new UserError("no open weak spots: nothing to aim at yet");
    const weakFiles = weak.map((m) => m.file).filter((f): f is string => !!f);
    const files = [...new Set((req.files.length ? req.files : lens?.files ?? weakFiles).map((f) => ws.guard(f)))];
    if (!files.length && !weak.length) throw new UserError("pick at least one file");
    const n = Math.min(Math.max(req.count ?? (weak.length || this.settings()["quiz.questions"]), 1), 10);
    const raw = await this.ask(
      ws, T.quiz(n),
      P.quizPrompt(this.bundle(ws, files), this.diffText(ws, req.diff ?? lens?.diff, files), req.lensSummary ?? lens?.summary, weak.map((m) => ({ id: m.id, text: m.text }))),
      { plan: true },
    );
    const weakIds = new Set(weak.map((m) => m.id));
    const questions = arr(raw.questions).slice(0, n).map((q, i) => {
      const o = q as Record<string, unknown>;
      const target = str(o.targets, 40);
      return {
        id: `q${i + 1}`, prompt: str(o.prompt, 2000), file: ws.absFromRel(str(o.file, 500)), line: num(o.line), focus: str(o.focus, 120),
        misconceptionId: weakIds.has(target) ? target : undefined,
      };
    }).filter((q) => q.prompt);
    if (!questions.length) throw new Error("the model wrote no questions");
    const quiz: Quiz = {
      id: newId(),
      projectId: project.id,
      createdAt: now(),
      title: `${onShelf ? `${onShelf.shelf.name}: ` : ""}${str(raw.title, 120) || (weak.length ? "Your weak spots" : "Quiz")}`,
      files,
      fileHashes: this.hashes(ws, files),
      diff: req.diff ?? lens?.diff,
      lensId: lens?.id,
      questions,
      attempts: [],
      // A quiz on a lens sits on the lens's shelf; a shelf quiz on its shelf.
      shelf: onShelf?.shelf.id ?? lens?.shelf,
    };
    return this.store.put(project.id, "quizzes", quiz);
  }

  async grade(project: Project, quizId: string, answers: Answer[]): Promise<Quiz> {
    const ws = new Workspace(project);
    const quiz = this.store.get(project.id, "quizzes", quizId);
    if (!quiz) throw notFound("quiz");
    const byId = new Map(answers.map((a) => [a.qid, a]));
    const items = quiz.questions.map((q) => ({ qid: q.id, question: q.prompt, answer: str(byId.get(q.id)?.answer, 4000) }));
    const raw = await this.ask(ws, T.grade(), P.gradePrompt(items, this.bundle(ws, quiz.files)));
    const got = new Map(arr(raw.grades).map((g) => {
      const o = g as Record<string, unknown>;
      return [str(o.qid, 20), o] as const;
    }));
    const grades: Grade[] = quiz.questions.map((q) => {
      const o = got.get(q.id) ?? {};
      // An empty answer is wrong whatever the model says.
      const answered = !!byId.get(q.id)?.answer?.trim();
      const v = answered ? verdict(o.verdict) : "wrong";
      // No answer shows no belief, so it cannot show a wrong one.
      const mis = v !== "right" && answered ? str(o.misconception, 500) : "";
      return { qid: q.id, verdict: v, feedback: str(o.feedback), modelAnswer: str(o.modelAnswer), ...(mis ? { misconception: mis } : {}) };
    });
    const attempt: Attempt = {
      at: now(),
      answers: quiz.questions.map((q) => ({ qid: q.id, answer: byId.get(q.id)?.answer ?? "", sure: !!byId.get(q.id)?.sure })),
      grades,
      score: scoreOf(grades),
    };
    const saved = this.saveOver(project.id, "quizzes", quizId, (cur) => ({ ...cur, attempts: [...cur.attempts, attempt] }));
    this.afterGrade(project, saved, grades);
    return saved;
  }

  /** Misses become misconceptions and review cards; a right answer resolves what it targeted. */
  protected afterGrade(project: Project, quiz: Quiz, grades: Grade[]): void {
    const pid = project.id;
    const cards = this.settings()["cards.fromMisses"] ? this.store.list(pid, "cards") : null;
    for (const g of grades) {
      const q = quiz.questions.find((x) => x.id === g.qid);
      if (!q) continue;
      const sourceId = `${quiz.id}:${q.id}`;
      if (g.verdict === "right") {
        resolveMisconception(this.store, pid, (m) => m.id === q.misconceptionId || m.sourceId === sourceId);
        continue;
      }
      if (g.misconception) recordMisconception(this.store, pid, { text: g.misconception, file: q.file, line: q.line, from: "quiz", sourceId });
      if (cards && g.modelAnswer && !cards.some((c) => c.source?.quizId === quiz.id && c.source?.qid === q.id)) {
        this.store.put(pid, "cards", makeCard(pid, { kind: "miss", front: q.prompt, back: g.modelAnswer, file: q.file, line: q.line, source: { quizId: quiz.id, qid: q.id } }));
      }
    }
  }
}
