import { recordMisconception, resolveMisconception } from "../insights.js";
import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { newId } from "../store.js";
import type { Project, Walk } from "../types.js";
import { Workspace } from "../workspace.js";
import { notFound, UserError } from "../errors.js";
import { arr, inParallel, now, num, str, verdict } from "../clean.js";
import { MAX_EDITS } from "../lens-blocks.js";

import { GuideLearn } from "./guide.js";

/** Walkthroughs: a file in blocks with a check question each, revise and undo. The areas form one chain ending in Learn (services.ts). */
export class WalkLearn extends GuideLearn {
  // ---- walkthrough ---------------------------------------------------------

  async walk(project: Project, req: { file: string }): Promise<Walk> {
    const ws = new Workspace(project);
    const file = ws.guard(req.file);
    const content = ws.read(file);
    const lines = content.text.split("\n").length;
    const code = this.bundle(ws, [file]);
    let rawBlocks: unknown[];
    if (this.settings()["generate.plan"]) {
      // Planner picks the blocks and the examples; the writer teaches a few blocks per call, side by side.
      const plan = await this.ask(ws, T.walkPlan(), `CODE:\n${code}`, { cache: true });
      const planned = arr(plan.blocks).slice(0, 14).map((b) => b as Record<string, unknown>);
      const ranges: [number, number][] = [];
      for (let i = 0; i < planned.length; i += 3) ranges.push([i, Math.min(planned.length, i + 3) - 1]);
      const written = await inParallel(
        ranges.map((r) => () => this.ask(
          ws, T.walkBlocks(),
          P.walkWritePrompt({ blocks: planned }, r, planned.slice(0, r[0]).map((b) => str(b.title, 160)), code), { cache: true },
        )),
        3,
      );
      const byIndex = new Map<number, Record<string, unknown>>();
      written.forEach((w, n) => arr(w.blocks).forEach((b, k) => {
        const o = b as Record<string, unknown>;
        byIndex.set(num(o.index) ?? ranges[n][0] + k, o);
      }));
      rawBlocks = planned.map((b, i) => ({ ...b, ...(byIndex.get(i) ?? {}), question: str(byIndex.get(i)?.question, 800) || str(b.question, 800) }));
    } else {
      rawBlocks = (await this.ask(ws, T.walk(), `CODE:\n${code}`, { cache: true })).blocks ?? [];
    }
    const blocks = arr(rawBlocks).map((b) => {
      const o = b as Record<string, unknown>;
      const startLine = num(o.startLine) ?? 0;
      return {
        startLine, endLine: Math.min(lines, num(o.endLine) ?? startLine), title: str(o.title, 120), why: str(o.why, 800),
        explain: str(o.explain, 6000) || undefined, example: str(o.example, 6000) || undefined, question: str(o.question, 800),
      };
    }).filter((b) => b.startLine >= 1 && b.endLine >= b.startLine && b.question).slice(0, 12);
    if (blocks.length < 2) throw new Error("the model could not split this file into blocks");
    return this.store.put(project.id, "walks", { id: newId(), projectId: project.id, createdAt: now(), file, fileHash: content.hash, blocks });
  }

  /** Rewrite one walkthrough block's teaching text from a selection and an instruction; undo takes it back. */
  async walkRevise(project: Project, id: string, req: { block: number; selection?: string; instruction: string }): Promise<Walk> {
    const ws = new Workspace(project);
    const w = this.store.get(project.id, "walks", id);
    if (!w) throw notFound("walkthrough");
    const b = w.blocks[req.block];
    if (!b) throw new UserError(`no block ${req.block + 1} in this walkthrough`);
    const instruction = (req.instruction ?? "").trim().slice(0, 2000);
    if (!instruction) throw new UserError("say how to change it first");
    const lesson = w.blocks.map((x, i) => `${i === req.block ? ">> " : ""}Block ${i + 1}, lines ${x.startLine}-${x.endLine}: ${x.title}. ${x.why}`).join("\n");
    const raw = await this.ask(
      ws, T.walkRevise(),
      P.lensRevisePrompt({
        question: `Walk through ${ws.rel(w.file)} block by block`, lesson, id: `block ${req.block + 1} (lines ${b.startLine}-${b.endLine})`,
        block: { title: b.title, why: b.why, explain: b.explain ?? "", example: b.example ?? "" },
        selection: req.selection?.trim().slice(0, 2000) || undefined, instruction, code: this.bundle(ws, [w.file]),
      }),
    );
    const o = raw.block ?? {};
    return this.saveOver(project.id, "walks", id, (cur) => {
      const was = cur.blocks[req.block];
      if (!was) throw new UserError("the walkthrough changed while the model was answering; try again", 409);
      const blocks = [...cur.blocks];
      // From the block as saved now: an answer graded meanwhile stays, and so does any field the model left empty.
      blocks[req.block] = {
        ...was,
        title: str(o.title, 120) || was.title, why: str(o.why, 800) || was.why,
        explain: str(o.explain, 8000) || was.explain, example: str(o.example, 4000) || was.example,
      };
      const edits = [...(cur.edits ?? []), { at: now(), block: req.block, instruction, before: was }].slice(-MAX_EDITS);
      return { ...cur, blocks, edits };
    });
  }

  /** Undo the newest walkthrough revise. The answer and grade on the block stay as they are now. */
  walkUndo(project: Project, id: string): Walk {
    const w = this.store.get(project.id, "walks", id);
    if (!w) throw notFound("walkthrough");
    const edits = [...(w.edits ?? [])];
    const last = edits.pop();
    if (!last) throw new UserError("nothing to undo");
    const blocks = [...w.blocks];
    const cur = blocks[last.block];
    blocks[last.block] = { ...last.before, answer: cur.answer, verdict: cur.verdict, feedback: cur.feedback };
    return this.store.put(project.id, "walks", { ...w, blocks, edits });
  }

  async walkcheck(project: Project, id: string, index: number, answer: string): Promise<Walk> {
    const ws = new Workspace(project);
    const w = this.store.get(project.id, "walks", id);
    if (!w) throw notFound("walkthrough");
    const b = w.blocks[index];
    if (!b) throw notFound("block");
    const text = ws.read(w.file).text.split("\n");
    const block = text.slice(b.startLine - 1, b.endLine).map((l, i) => `${String(b.startLine + i).padStart(4)}| ${l}`).join("\n");
    const raw = await this.ask(ws, T.walkcheck(), P.walkcheckPrompt(b.question, answer, block, this.bundle(ws, [w.file])));
    const checked = { answer: answer.slice(0, 4000), verdict: answer.trim() ? verdict(raw.verdict) : "wrong" as const, feedback: str(raw.feedback, 1500) };
    const saved = this.saveOver(project.id, "walks", id, (cur) => ({
      ...cur, blocks: cur.blocks.map((x, i) => (i === index ? { ...x, ...checked } : x)),
    }));
    const mis = str(raw.misconception, 500);
    if (checked.verdict !== "right" && mis && answer.trim()) recordMisconception(this.store, project.id, { text: mis, file: w.file, line: b.startLine, from: "walk", sourceId: `${w.id}:${index}` });
    if (checked.verdict === "right") resolveMisconception(this.store, project.id, (m) => m.sourceId === `${w.id}:${index}`);
    return saved;
  }
}
