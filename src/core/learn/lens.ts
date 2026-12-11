import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { newId } from "../store.js";
import type { DeepDive, DiffSpec, LensEdit, Lens, Guide, Project } from "../types.js";
import { Workspace } from "../workspace.js";
import { notFound, UserError } from "../errors.js";
import { arr, inParallel, now, num, str, strs } from "../clean.js";
import {
  applyBlock, blockForModel, blockIds, LENS_BLOCKS, cleanDive, cleanTrace, lessonText, MAX_EDITS, restore, snapshot, tighten,
} from "../lens-blocks.js";

import { LearnBase } from "./base.js";

/** Lenses: make, refresh or rework, follow-up questions, and revising or undoing one block. The areas form one chain ending in Learn (services.ts). */
export class LensLearn extends LearnBase {
  // ---- lens ------------------------------------------------------------

  async lens(
    project: Project,
    req: {
      files: string[]; kind: string; question?: string; diff?: DiffSpec; sketch?: string; traceInput?: string; refreshOf?: string;
      depth?: P.LensDepth;
      /** Extra instruction from the reader. On a refresh, undefined keeps the old lens's steer. */
      steer?: string;
      /** A refresh asked for by the reader (steer or depth), not because the code changed. */
      rework?: boolean;
      /** "Make a lens" on a guide: the guide is context, and the lens is linked to it. */
      guide?: Guide;
    },
  ): Promise<Lens> {
    const ws = new Workspace(project);
    const old = req.refreshOf ? this.store.get(project.id, "lenses", req.refreshOf) : undefined;
    if (req.refreshOf && !old) throw notFound("lens");
    const r = old
      ? { files: old.files, kind: old.kind, question: old.question, diff: old.diff, sketch: undefined, traceInput: old.trace?.input, depth: req.depth ?? old.depth }
      : req;
    const steer = ((old && req.steer === undefined ? old.steer : req.steer) ?? "").trim().slice(0, 2000) || undefined;
    const depth: P.LensDepth = r.depth === "overview" || r.depth === "deep" ? r.depth : "standard";
    // Same depth, no sketch or trace: update block by block instead of writing the whole lens again.
    if (old && depth === (old.depth ?? "standard") && !old.sketch && !old.trace && old.deepDives.length) {
      return this.lensUpdate(project, old, { steer, rework: !!req.rework });
    }
    const files = r.files.map((f) => ws.guard(f));
    if (!files.length) throw new UserError("pick at least one file");
    const kind = P.LENS_KINDS.find((k) => k.id === r.kind);
    const question = r.question?.trim() || kind?.question || P.LENS_KINDS[0].question;
    const sketch = r.sketch?.trim() || undefined;
    const trace = kind?.id === "trace";
    const max = this.settings()["context.maxBytes"];
    const extras: P.LensExtras = {
      diff: this.diffText(ws, r.diff, files),
      sketch,
      traceInput: trace ? (r.traceInput ?? "").trim() : undefined,
      history: kind?.id === "history" ? ws.history(files[0], max / 2) : undefined,
      previous: old ? `${old.summary}\n${old.deepDives.map((d) => `- ${d.title}`).join("\n")}` : undefined,
      rework: !!req.rework,
      steer,
      notes: this.notes(ws, files),
      guide: req.guide ? P.guideContext(req.guide) : undefined,
    };
    const cache = !old && !sketch;
    const raw = this.settings()["generate.plan"]
      ? await this.lensStaged(ws, { question, files, depth, extras, sketch: !!sketch, trace, cache })
      : await this.ask(
          ws, T.lens({ sketch: !!sketch, trace, depth }), P.lensPrompt(question, this.bundle(ws, files), extras), { cache },
        );
    const lens: Lens = {
      id: newId(),
      projectId: project.id,
      createdAt: now(),
      kind: kind?.id ?? "custom",
      question,
      files,
      diff: r.diff,
      // A rebuilt lens stays on its shelf; a lens made from a guide starts on the guide's.
      shelf: old?.shelf ?? req.guide?.shelf,
      shelfPinned: old?.shelfPinned ?? req.guide?.shelfPinned,
      title: str(raw.title, 120) || question,
      // The verdict's table shows right under the summary; a summary that repeats it loses the table.
      summary: str(raw.verdict) ? str(raw.summary).split("\n").filter((ln) => !ln.trim().startsWith("|")).join("\n").trim() : str(raw.summary),
      concepts: arr(raw.concepts).map((c) => {
        const o = c as Record<string, unknown>;
        return {
          term: str(o.term, 120), explain: str(o.explain), example: str(o.example, 1000) || undefined,
          file: ws.absFromRel(str(o.file, 500)), line: num(o.line),
        };
      }).filter((c) => c.term),
      intuition: str(raw.intuition, 12_000),
      deepDives: arr(raw.deepDives).map((d) => cleanDive(d as Record<string, unknown>, ws)).filter((d) => d.title || d.body),
      tldr: str(raw.tldr, 400) || undefined,
      whyItMatters: str(raw.whyItMatters, 800) || undefined,
      gotchas: strs(raw.gotchas, 400, 8),
      verdict: str(raw.verdict, 4000) || undefined,
      alsoNoticed: strs(raw.alsoNoticed, 600, 6),
      nextSteps: arr(raw.nextSteps).map((n) => {
        const o = n as Record<string, unknown>;
        return { file: ws.absFromRel(str(o.file, 500)) ?? "", why: str(o.why, 400) };
      }).filter((n) => n.file).slice(0, 4),
      depth,
      fileHashes: this.hashes(ws, files),
      sketch,
      steer,
      // A refresh stays linked to the guide it was made from.
      guideId: req.guide?.id ?? old?.guideId,
      differences: sketch ? strs(raw.differences) : undefined,
      trace: trace ? cleanTrace(raw.trace, ws) : undefined,
    };
    // The guide may have moved during the model call: the lens goes where its guide is now.
    const guideNow = lens.guideId ? this.store.get(project.id, "guides", lens.guideId) : undefined;
    if (guideNow) { lens.shelf = guideNow.shelf; lens.shelfPinned = guideNow.shelfPinned; }
    const saved = this.store.put(project.id, "lenses", tighten(lens));
    // A refresh replaces the old lens; keep one copy, not a pile of versions.
    if (old) this.store.archive(project.id, "lenses", old.id);
    return saved;
  }

  /**
   * A follow-up question on a lens, answered on top of it: the reply becomes a new follow-up section,
   * its new terms and traps join the lens's own lists, and any extra files join the lens.
   */
  async lensMore(project: Project, id: string, req: { question: string; files?: string[] }): Promise<Lens> {
    const ws = new Workspace(project);
    const l = this.store.get(project.id, "lenses", id);
    if (!l) throw notFound("lens");
    const question = (req.question ?? "").trim().slice(0, 4000);
    if (!question) throw new UserError("ask a question first");
    const extra = [...new Set((req.files ?? []).map((f) => ws.guard(f)))].filter((f) => !l.files.includes(f));
    const files = [...l.files, ...extra];
    const lesson = [
      `Title: ${l.title}`,
      l.tldr && `Idea: ${l.tldr}`,
      `Summary: ${l.summary}`,
      l.concepts.length && `Terms already defined: ${l.concepts.map((c) => c.term).join(", ")}`,
      `Steps:\n${l.deepDives.map((d) => `- ${d.title}`).join("\n")}`,
      l.gotchas?.length && `Gotchas:\n${l.gotchas.map((g) => `- ${g}`).join("\n")}`,
      ...(l.followUps ?? []).map((f) => `Earlier follow-up: ${f.question}\nAnswer: ${f.answer.slice(0, 1200)}`),
    ].filter(Boolean).join("\n\n").slice(0, 12_000);
    const raw = await this.ask(
      ws, T.lensMore({ depth: l.depth }), P.lensMorePrompt(question, lesson, this.bundle(ws, files), this.notes(ws, files)),
    );
    const known = new Set(l.concepts.map((c) => c.term.toLowerCase()));
    const concepts = arr(raw.concepts).map((c) => {
      const o = c as Record<string, unknown>;
      return { term: str(o.term, 120), explain: str(o.explain), example: str(o.example, 1000) || undefined, file: ws.absFromRel(str(o.file, 500)), line: num(o.line) };
    }).filter((c) => c.term && !known.has(c.term.toLowerCase())).slice(0, 3);
    const gotchas = strs(raw.gotchas, 400, 3).filter((g) => !l.gotchas?.includes(g));
    const followUp = {
      at: now(), question, files: extra, answer: str(raw.answer, 12_000),
      deepDives: arr(raw.deepDives).map((d) => cleanDive(d as Record<string, unknown>, ws)).filter((d) => d.title || d.body).slice(0, 4),
    };
    const hashes = this.hashes(ws, extra);
    return this.saveOver(project.id, "lenses", id, (cur) => ({
      ...cur,
      files: [...cur.files, ...extra.filter((f) => !cur.files.includes(f))],
      fileHashes: { ...hashes, ...cur.fileHashes },
      concepts: [...cur.concepts, ...concepts.filter((c) => !cur.concepts.some((k) => k.term.toLowerCase() === c.term.toLowerCase()))],
      gotchas: [...(cur.gotchas ?? []), ...gotchas.filter((g) => !cur.gotchas?.includes(g))],
      followUps: [...(cur.followUps ?? []), followUp],
    }));
  }


  /**
   * Rewrite one block of a lens in place, from a selection and an instruction. The rest of the lesson goes
   * along as context; the old block is kept so the edit can be undone.
   */
  async lensRevise(project: Project, id: string, req: { block: string; selection?: string; instruction: string }): Promise<Lens> {
    const ws = new Workspace(project);
    const l = this.store.get(project.id, "lenses", id);
    if (!l) throw notFound("lens");
    const instruction = (req.instruction ?? "").trim().slice(0, 2000);
    if (!instruction) throw new UserError("say how to change it first");
    const block = String(req.block ?? "");
    if (!blockIds(l).includes(block)) throw new UserError(`this lens has no block "${block}"`);
    const raw = await this.ask(
      ws, T.lensRevise({ depth: l.depth, block }),
      P.lensRevisePrompt({
        question: l.question, lesson: lessonText(l, ws, { skip: block, max: 16_000 }), id: block, block: blockForModel(l, block, ws),
        selection: req.selection?.trim().slice(0, 2000) || undefined, instruction, code: this.bundle(ws, l.files),
      }),
    );
    return this.saveOver(project.id, "lenses", id, (cur) => {
      if (!blockIds(cur).includes(block)) throw new UserError("the lens changed while the model was answering; try again", 409);
      const edit: LensEdit = { at: now(), block, instruction, selection: req.selection?.trim().slice(0, 400) || undefined, before: snapshot(cur, block) };
      return { ...applyBlock(cur, block, raw.block ?? {}, ws), edits: [...(cur.edits ?? []), edit].slice(-MAX_EDITS) };
    });
  }

  /** Undo the newest revise. */
  lensUndo(project: Project, id: string): Lens {
    const l = this.store.get(project.id, "lenses", id);
    if (!l) throw notFound("lens");
    const edits = [...(l.edits ?? [])];
    const last = edits.pop();
    if (!last) throw new UserError("nothing to undo");
    return this.store.put(project.id, "lenses", { ...restore(l, last.before), edits });
  }

  /**
   * Refresh or rework a lens block by block: a planner reads the lesson and the current code and says which
   * blocks to keep, rewrite (with an instruction each), drop or add; writers then rewrite only those, side by
   * side. Follow-ups are kept. The result replaces the old lens, like a full refresh does.
   */
  protected async lensUpdate(project: Project, old: Lens, x: { steer?: string; rework: boolean }): Promise<Lens> {
    const ws = new Workspace(project);
    const files = old.files.map((f) => ws.guard(f));
    const code = this.bundle(ws, files);
    const depth: P.LensDepth = old.depth ?? "standard";
    const changedFiles = files.filter((f) => old.fileHashes?.[f] !== undefined && ws.hash(f) !== old.fileHashes[f]);
    const reason = x.rework
      ? "The reader asked for a rework with the steer below. The code may also have changed; check it."
      : `The code changed since the lesson was written${changedFiles.length ? `, in: ${changedFiles.map((f) => ws.rel(f)).join(", ")}` : ""}.`;
    const plan = await this.ask(
      ws, T.lensUpdate({ depth }),
      P.lensUpdatePrompt({ question: old.question, blocks: lessonText(old, ws, { max: 40_000 }), reason, steer: x.steer, code }),
    );
    const steerNote = x.steer ? `\nThe reader's steer for the whole lesson: ${x.steer}` : "";
    const lesson = lessonText(old, ws, { max: 16_000 });
    const reviseOne = (base: Lens, block: string, change: string) => () => this.ask(
      ws, T.lensRevise({ depth, block }),
      P.lensRevisePrompt({ question: old.question, lesson, id: block, block: blockForModel(base, block, ws), instruction: change + steerNote, code }),
    ).then((r) => ({ block, raw: r.block ?? {} }));

    // The new step list: kept steps as they were (maybe with new lines), rewritten and new ones filled in below.
    type Slot = { dive: DeepDive; change?: string; fresh?: Record<string, unknown> };
    const slots: Slot[] = [];
    for (const st of arr(plan.steps).map((v) => v as Record<string, unknown>)) {
      const lines = (d: DeepDive): DeepDive => {
        const startLine = num(st.startLine) ?? d.startLine;
        const endLine = num(st.endLine) ?? d.endLine;
        const ok = startLine && endLine && endLine >= startLine;
        return { ...d, ...(ok ? { startLine, endLine, line: num(st.line) ?? d.line } : {}), part: str(st.part, 120) || d.part };
      };
      const from = num(st.keep) ?? num(st.from);
      if (from !== undefined && old.deepDives[from]) slots.push({ dive: lines(old.deepDives[from]), change: st.keep === undefined ? str(st.change, 2000) || undefined : undefined });
      else if (st.new || st.title) {
        const d = cleanDive(st, ws);
        slots.push({ dive: { ...d, body: strs(st.covers, 400, 12).map((c) => `- ${c}`).join("\n") || str(st.why, 800) }, fresh: st });
      }
    }
    if (!slots.length) old.deepDives.forEach((d) => slots.push({ dive: d }));

    // Rewrites run against a draft that already has the new order and line ranges.
    let draft: Lens = { ...old, deepDives: slots.map((sl) => sl.dive) };
    const blockJobs = arr(plan.blocks).map((b) => b as Record<string, unknown>)
      .filter((b) => (LENS_BLOCKS as readonly string[]).includes(str(b.id)) && str(b.change))
      .map((b) => reviseOne(draft, str(b.id), str(b.change, 2000)));
    const stepJobs = slots.flatMap((sl, i) => (sl.change ? [reviseOne(draft, `step:${i}`, sl.change)] : []));
    const freshAt = slots.flatMap((sl, i) => (sl.fresh ? [i] : []));
    const freshJob = freshAt.length
      ? [() => this.ask(
          ws, T.lensSteps({ depth }),
          P.lensWritePrompt(old.question, { title: old.title, tldr: old.tldr, steps: freshAt.map((i) => slots[i].fresh) }, code, {
            steps: [0, freshAt.length - 1], titles: draft.deepDives.map((d) => d.title), steer: x.steer,
          }),
        ).then((r) => ({ fresh: r.steps }))]
      : [];
    const results = await inParallel<unknown>([...blockJobs, ...stepJobs, ...freshJob], 3);

    const changed: string[] = [];
    for (const r of results as ({ block: string; raw: Record<string, unknown> } | { fresh: Record<string, unknown>[] })[]) {
      if ("block" in r) {
        draft = applyBlock(draft, r.block, r.raw, ws);
        changed.push(r.block);
      } else {
        arr(r.fresh).forEach((w, k) => {
          const o = w as Record<string, unknown>;
          const at = freshAt[num(o.index) ?? k];
          if (at === undefined) return;
          const deepDives = [...draft.deepDives];
          const chk = (o.check ?? {}) as Record<string, unknown>;
          deepDives[at] = {
            ...deepDives[at], body: str(o.body, 12_000) || deepDives[at].body, pitfall: str(o.pitfall, 800) || deepDives[at].pitfall,
            check: str(chk.q) && str(chk.a) ? { q: str(chk.q, 600), a: str(chk.a, 1000) } : deepDives[at].check,
          };
          draft = { ...draft, deepDives };
        });
        changed.push(...freshAt.map((i) => `step:${i}`));
      }
    }
    for (const k of ["title", "tldr", "whyItMatters"] as const) {
      const v = str(plan[k], k === "title" ? 120 : 800);
      if (v && v !== old[k]) {
        draft = { ...draft, [k]: v };
        changed.push(k);
      }
    }
    const note = str(plan.note, 600) || (changed.length ? `Rewrote ${changed.length} part${changed.length === 1 ? "" : "s"}.` : "Nothing needed to change.");
    const lens: Lens = {
      ...draft,
      id: newId(),
      createdAt: now(),
      fileHashes: this.hashes(ws, files),
      steer: x.steer,
      edits: [],
      update: { at: now(), kind: x.rework ? "rework" : "refresh", note, changed: [...new Set(changed)] },
    };
    this.store.put(project.id, "lenses", lens);
    this.store.archive(project.id, "lenses", old.id);
    return lens;
  }

  /**
   * A lens in parts instead of one call: the planner outlines (title, tldr, every step with its lines and
   * what it must cover), then the writer fills in the opening and the steps, a few steps per call, side by
   * side. The result has the same shape as the one-shot reply, so the caller does not care which ran.
   */
  protected async lensStaged(
    ws: Workspace,
    x: { question: string; files: string[]; depth: P.LensDepth; extras: P.LensExtras; sketch: boolean; trace: boolean; cache: boolean },
  ): Promise<Record<string, unknown>> {
    const code = this.bundle(ws, x.files);
    const plan = await this.ask(
      ws, T.lensPlan({ depth: x.depth }), P.lensPrompt(x.question, code, x.extras),
      { cache: x.cache },
    );
    // The plan may run over the budget; more steps than the depth allows is the main cause of a long page.
    const planned = arr(plan.steps).map((st) => st as Record<string, unknown>).slice(0, P.SCREENS[x.depth].maxSteps);
    const chunk = x.depth === "overview" ? 4 : 3;
    const ranges: [number, number][] = [];
    for (let i = 0; i < planned.length; i += chunk) ranges.push([i, Math.min(planned.length, i + chunk) - 1]);

    const jobs: (() => Promise<unknown>)[] = [
      () => this.ask(
        ws, T.lensIntro({ depth: x.depth, sketch: x.sketch, trace: x.trace }),
        P.lensWritePrompt(x.question, plan, code, { extras: x.extras }), { cache: x.cache },
      ),
      ...ranges.map((r) => () => this.ask(
        ws, T.lensSteps({ depth: x.depth }),
        P.lensWritePrompt(x.question, plan, code, { steps: r, titles: planned.slice(0, r[0]).map((st) => str(st.title, 200)), steer: x.extras.steer }), { cache: x.cache },
      )),
    ];
    const [intro, ...written] = (await inParallel(jobs, 3)) as [Record<string, unknown>, ...{ steps: Record<string, unknown>[] }[]];

    const bodies = new Map<number, Record<string, unknown>>();
    written.forEach((w, n) => arr(w.steps).forEach((st, k) => {
      const o = st as Record<string, unknown>;
      bodies.set(num(o.index) ?? ranges[n][0] + k, o);
    }));
    const deepDives = planned.map((st, i) => {
      const w = bodies.get(i) ?? {};
      const covers = strs(st.covers, 400, 12);
      return {
        title: st.title, file: st.file, line: st.line, startLine: st.startLine, endLine: st.endLine, part: st.part,
        // If a part never came back, fall back to the plan's own notes so the step is not empty.
        body: str(w.body, 12_000) || covers.map((c) => `- ${c}`).join("\n") || str(st.why, 800),
        pitfall: w.pitfall ?? (str(st.pitfall, 800) || undefined),
        check: w.check,
      };
    });
    return {
      ...intro,
      title: plan.title, tldr: plan.tldr, whyItMatters: plan.whyItMatters, verdict: plan.verdict, alsoNoticed: plan.alsoNoticed,
      concepts: arr(intro.concepts).length ? intro.concepts : arr(plan.concepts).map((c) => ({ ...(c as object), explain: str((c as Record<string, unknown>).note) })),
      gotchas: arr(intro.gotchas).length ? intro.gotchas : plan.gotchas,
      nextSteps: arr(intro.nextSteps).length ? intro.nextSteps : plan.nextSteps,
      deepDives,
    };
  }
}
