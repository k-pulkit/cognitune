import { recordMisconception } from "../insights.js";
import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { THREAD_MESSAGE_CAP } from "../storage.js";
import { newId } from "../store.js";
import type { ChatMessage, DiffSpec, Project, Teachback, Thread } from "../types.js";
import { Workspace } from "../workspace.js";
import { notFound, UserError } from "../errors.js";
import { now, num, str, strs } from "../clean.js";

import { PracticeLearn } from "./practice.js";

/** Teach-back (grading the reader's explanation) and the tutor chat with its hint ladder. The areas form one chain ending in Learn (services.ts). */
export class TutorLearn extends PracticeLearn {
  // ---- teach-back ------------------------------------------------------

  async teachback(project: Project, req: { files: string[]; text: string; diff?: DiffSpec }): Promise<Teachback> {
    const ws = new Workspace(project);
    const files = req.files.map((f) => ws.guard(f));
    if (!files.length) throw new UserError("pick at least one file");
    const text = (req.text ?? "").trim().slice(0, 20_000);
    if (text.length < 20) throw new UserError("write a few sentences first");
    const raw = await this.ask(
      ws, T.teachback(), P.teachbackPrompt(text, this.bundle(ws, files), this.diffText(ws, req.diff, files)),
    );
    const t: Teachback = {
      id: newId(), projectId: project.id, createdAt: now(), files, fileHashes: this.hashes(ws, files), text, diff: req.diff,
      grade: {
        score: Math.min(5, Math.max(1, num(raw.score) ?? 1)),
        summary: str(raw.summary, 800),
        right: strs(raw.right), missing: strs(raw.missing), wrong: strs(raw.wrong),
      },
    };
    this.store.put(project.id, "teachbacks", t);
    t.grade!.wrong.forEach((w, i) => recordMisconception(this.store, project.id, { text: w, file: files[0], from: "teachback", sourceId: `${t.id}:${i}` }));
    return t;
  }

  // ---- tutor -------------------------------------------------------------

  async startThread(project: Project, req: { files: string[]; text: string; diff?: DiffSpec }): Promise<Thread> {
    const ws = new Workspace(project);
    const files = req.files.map((f) => ws.guard(f));
    if (!files.length) throw new UserError("pick at least one file");
    const text = (req.text ?? "").trim();
    if (!text) throw new UserError("ask a question first");
    const t: Thread = { id: newId(), projectId: project.id, createdAt: now(), title: text.split("\n")[0].slice(0, 80), files, diff: req.diff, messages: [] };
    return this.tutorTurn(project, t, text, false, true);
  }

  async tutorReply(project: Project, id: string, text: string, tell: boolean): Promise<Thread> {
    const t = this.store.get(project.id, "threads", id);
    if (!t) throw notFound("thread");
    return this.tutorTurn(project, t, (text ?? "").trim() || (tell ? "Just tell me." : ""), tell);
  }

  /** `isNew`: the thread is saved for the first time here; a reply goes onto the thread as it is saved now. */
  protected async tutorTurn(project: Project, t: Thread, text: string, tell: boolean, isNew = false): Promise<Thread> {
    if (!text) throw new UserError("write something first");
    const ws = new Workspace(project);
    const asked: ChatMessage = { role: "user", text: text.slice(0, 8000), at: now() };
    const messages = [...t.messages, asked];
    // The hint ladder climbs one step per tutor turn, and starts again after a "tell me".
    const since = messages.slice(messages.map((m) => m.hintLevel === 4).lastIndexOf(true) + 1);
    const level = Math.min(3, since.filter((m) => m.role === "tutor").length + 1);
    const raw = await this.ask(
      ws, T.tutor(level, tell),
      P.tutorPrompt(messages, this.bundle(ws, t.files), this.notes(ws, t.files), this.diffText(ws, t.diff, t.files)),
    );
    const reply: ChatMessage = { role: "tutor", text: str(raw.reply, 8000), at: now(), hintLevel: tell ? 4 : level };
    // Bounded: keep the opening question and the newest turns.
    const add = (cur: Thread): Thread => {
      const all = [...cur.messages, asked, reply];
      return { ...cur, messages: all.length > THREAD_MESSAGE_CAP ? [all[0], ...all.slice(-(THREAD_MESSAGE_CAP - 1))] : all };
    };
    // A thread deleted during the call stays deleted (saveOver throws).
    return isNew ? this.store.put(project.id, "threads", add(t)) : this.saveOver(project.id, "threads", t.id, add);
  }
}
