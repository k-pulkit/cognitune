import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { newId } from "../store.js";
import type { Lens, Guide, GuideDepth, GuideNote, Project } from "../types.js";
import { Workspace } from "../workspace.js";
import { answerLinks, ANCHOR_MAX, carryReader, depthOf, GUIDE_THREAD_MAX, normalizeGuide, placeNotes, placeOrder, placePointers, weightOf, flagsOf, freshId } from "../guide.js";
import { GUIDE_MIN_NOTES, GUIDE_READ_HEADER, GUIDE_READ_MAX_FILES, guideKey, guideSource, linkedLens, pickedFiles, replaceGuide, type GuideImport, type GuideMake, type GuideReq } from "../guide-source.js";
import { notFound, UserError } from "../errors.js";
import { arr, now, str } from "../clean.js";

import { TutorLearn } from "./tutor.js";

/** Guides: notes inside the code (files or a diff), questions on lines or notes, and refining the selection. The areas form one chain ending in Learn (services.ts). */
export class GuideLearn extends TutorLearn {
  // ---- guide ---------------------------------------------------------------

  /**
   * Short notes under lines of a diff (`req.diff` given) or of plain files. One model call for the
   * whole selection, so notes can link across files. The guide is saved under the selection's key
   * (see guideKey), taken when the code is read: an edit during the model call must not put the
   * guide under the key of code it was not made for. The steer and depth shape what is written and
   * are saved, so "Make again" can offer them; they are not part of the key.
   */
  async guide(project: Project, req: GuideMake): Promise<Guide> {
    // An agent with read-only tools can take more files than fit in a prompt: it is sent a map and reads them.
    const sel = this.guideSelection(project, req, this.agent.canRead?.() ?? false);
    const { ws, src, files, fileHashes, resolve } = sel;
    const { lineText } = src;
    const steer = (req.steer ?? "").trim().slice(0, 2000) || undefined;
    const depth = depthOf(req.depth);
    const max = P.GUIDE_DEPTH[depth].max;
    // The guide Update was asked for: replaced even when it has to be made again whole.
    const updating = req.update && this.store.get(project.id, "guides", req.update) ? req.update : undefined;
    const base = updating ? this.guideBase(project, updating, files, fileHashes, max) : undefined;

    let made: { notes: GuideNote[]; route: string[]; title: string; summary: string; order: unknown };
    if (base && !base.changed.length) {
      // Only the key changed (a branch moved, an unticked file changed): the notes stand as they are.
      made = { notes: base.kept, route: base.route, title: base.title, summary: base.summary, order: base.order };
    } else {
      const asked = base?.changed ?? files;
      const code = src.codeFor(asked);
      const reads = code.startsWith(GUIDE_READ_HEADER);
      if (!reads && (code.length > this.settings()["context.maxBytes"] || Workspace.bundleCut(code))) {
        throw new UserError("this selection is too big for one guide. Tick fewer files.");
      }
      const kept = base && {
        notes: base.kept.map((n) => ({ id: n.id, file: ws.rel(n.file), line: n.line, weight: n.weight, title: n.title })),
        room: max - base.kept.length,
      };
      // Not cached: a reply whose notes miss the code would come back on every "try again".
      // Reading the files is many tool calls: three times the usual time limit.
      const raw = await this.ask(ws, T.guide(req.diff ? "diff" : "files", depth, reads), P.guidePrompt(code, steer, kept),
        reads ? { timeoutMs: this.settings()["agent.timeoutSec"] * 3000 } : {});
      const inAsked = new Set(asked);
      const placed = placeNotes(arr(raw.notes), raw.route, {
        // A new note may only sit in a file the model was shown.
        resolve: (rel) => { const f = resolve(rel); return f && inAsked.has(f) ? f : undefined; },
        lineText, order: files, max, kept: base?.kept,
      });
      if (base && placed.notes.length === base.kept.length) throw new Error("the model's notes did not match the changed code; try again");
      // An update keeps the guide's title and brief: the model saw only part of the selection.
      made = base
        ? { ...placed, title: base.title, summary: base.summary, order: base.order }
        : { ...placed, title: str(raw.title, 120), summary: str(raw.summary, 1500), order: raw.order };
    }
    if (made.notes.length < GUIDE_MIN_NOTES) throw new Error("the model's notes did not match the code shown; try again");
    return this.saveGuide(project, req, sel, made, { steer, depth, updating });
  }

  /**
   * A guide whose notes an agent wrote (`cognitune guide import`): its reply has the guide task's shape and
   * goes through the same checks and save as a model's, but no note may be dropped: the agent is told
   * every bad note and sends the set again. `update` names a guide to replace.
   */
  guideImport(project: Project, req: GuideImport): Guide {
    // The agent read the files itself, so the limits are a reading agent's, not the paste limit.
    const sel = this.guideSelection(project, req, true);
    const parsed = T.guide(req.diff ? "diff" : "files").output.safeParse(req.reply);
    if (!parsed.success) throw new UserError(`the guide JSON does not fit: ${parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ")}`);
    const raw = parsed.data;
    const dropped: string[] = [];
    const placed = placeNotes(raw.notes, raw.route, { resolve: sel.resolve, lineText: sel.src.lineText, order: sel.files, max: Infinity, dropped });
    if (dropped.length) throw new UserError(`fix these notes and send the guide again:\n${dropped.join("\n")}`);
    // `--update <id>`: replace that guide, also when its code or files changed since (the Update path).
    if (req.update && !this.store.get(project.id, "guides", req.update)) throw notFound("guide");
    return this.saveGuide(project, req, sel, { ...placed, title: str(raw.title, 120), summary: str(raw.summary, 1500), order: raw.order }, { updating: req.update });
  }

  /** What a guide is made on: the selection's key, its code as shown, and its files. */
  private guideSelection(project: Project, req: GuideReq, canRead: boolean) {
    const ws = new Workspace(project);
    const key = guideKey(project, req);
    const src = guideSource(ws, req, (f) => this.bundle(ws, f), canRead);
    const files = src.files;
    const ticked = pickedFiles(ws, req);
    // One note per line and at least GUIDE_MIN_NOTES notes: fewer lines than that can never work.
    if (src.shownLines < GUIDE_MIN_NOTES) throw new UserError(`this selection is too small for a guide: it shows fewer than ${GUIDE_MIN_NOTES} lines`);
    const byRel = new Map(files.map((f) => [ws.rel(f), f]));
    return {
      ws, key, src, files,
      picked: ticked.length !== files.length ? ticked : undefined,
      fileHashes: Object.fromEntries(files.map((f) => [f, src.fileHash(f)])),
      resolve: (rel: string) => byRel.get(rel.replace(/^\.\//, "")),
    };
  }

  /**
   * Save a made guide under its selection's key. The reader's questions on the guide this one replaces come
   * along: the Update target, else the newest guide for exactly this code (Make again).
   */
  private saveGuide(
    project: Project, req: GuideReq, sel: ReturnType<GuideLearn["guideSelection"]>,
    made: { notes: GuideNote[]; route: string[]; title: string; summary: string; order: unknown },
    o: { steer?: string; depth?: GuideDepth; updating?: string },
  ): Guide {
    const { ws, key, src, files, picked, fileHashes, resolve } = sel;
    const { updating } = o;
    const before = updating
      ? this.store.get(project.id, "guides", updating)
      : this.store.list(project.id, "guides").filter((g) => g.scope.key === key).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
    if (before) made.notes = carryReader(normalizeGuide(before), made.notes, src);
    const saved = this.store.put(project.id, "guides", {
      id: newId(), projectId: project.id, createdAt: now(),
      title: made.title || `Guide to ${files.length === 1 ? ws.rel(files[0]) : `${files.length} files`}`,
      summary: made.summary,
      steer: o.steer, depth: o.depth,
      scope: { ...(req.diff ? { kind: "diff" as const, diff: req.diff } : { kind: "files" as const }), files, picked, key, fileHashes },
      notes: made.notes, route: made.route,
      order: placeOrder(made.order, made.notes, made.route, { resolve, files }),
    });
    // "Make again" and Update replace older guides, and the lens moves to the new one. Listed after the
    // save, and only guides made before this one, so two runs that finish close together leave the newer
    // guide and never move a lens onto a guide that is then removed.
    for (const g of this.store.list(project.id, "guides")) {
      if (g.id === saved.id || g.createdAt > saved.createdAt) continue;
      if (g.scope.key === key || g.id === updating) replaceGuide(this.store, project.id, g.id, saved.id);
    }
    return saved;
  }

  /**
   * Before a guide on many files: which of the ticked files matter for the reader's steer. The model sees each
   * file's path and size, with its first lines (files) or its changed line counts (diff); a reading agent may
   * open files too. Nothing is saved: the reader keeps or edits the pick, then makes the guide.
   */
  async guideRefine(project: Project, req: GuideReq & { steer?: string }): Promise<{ files: { file: string; why: string }[]; lines: number }> {
    const steer = (req.steer ?? "").trim().slice(0, 2000);
    if (!steer) throw new UserError("write a steer first: it says what the files are picked for");
    const ws = new Workspace(project);
    const stats = new Map((req.diff ? ws.diff(req.diff) : []).map((d) => [d.path, d]));
    // In a diff, a ticked file with no change can get no notes: it is not offered.
    const ticked = pickedFiles(ws, req).filter((f) => !req.diff || stats.has(f));
    if (ticked.length < 2) throw new UserError("tick at least two files to refine");
    const size = new Map<string, number>();
    // Shorter previews for long lists, so more files fit in one prompt.
    const headLines = ticked.length > 60 ? 4 : 12;
    const rows = ticked.map((f) => {
      const d = stats.get(f);
      if (d) {
        size.set(f, d.additions + d.deletions);
        return `- ${ws.rel(f)} (${d.status}, +${d.additions} -${d.deletions})`;
      }
      const text = ws.read(f).text;
      const lines = text.split("\n");
      // The empty string after a final newline is not a line (as for a guide).
      if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
      size.set(f, lines.length);
      if (text === "(binary file)") return `- ${ws.rel(f)} (binary)`;
      const head = lines.slice(0, headLines).map((l) => `    ${l.slice(0, 160)}`).join("\n");
      return `- ${ws.rel(f)} (${lines.length} lines)\n${head}`;
    });
    const read = this.agent.canRead?.() ?? false;
    // Whole rows up to the prompt limit; the model is told how many did not fit.
    const budget = this.settings()["context.maxBytes"] - steer.length - 200;
    let used = 0;
    const fit = rows.filter((r) => (used += r.length + 1) <= budget);
    const more = rows.length - fit.length;
    const prompt = `THE READER'S STEER:\n${steer}\n\nFILES (${ticked.length}):\n${fit.join("\n")}${more ? `\n(${more} more files not listed: too many to show)` : ""}`;
    const raw = await this.ask(ws, T.guideRefine(read), prompt,
      read ? { timeoutMs: this.settings()["agent.timeoutSec"] * 3000 } : {});
    const byRel = new Map(ticked.map((f) => [ws.rel(f), f]));
    const seen = new Set<string>();
    const files: { file: string; why: string }[] = [];
    for (const x of arr(raw.files)) {
      const named = str((x as { file?: unknown }).file, 1000).replace(/^\.\//, "");
      // Relative as listed; an absolute path to a ticked file is taken too.
      const f = byRel.get(named) ?? ticked.find((t) => t === named);
      if (!f || seen.has(f) || files.length >= GUIDE_READ_MAX_FILES) continue;
      seen.add(f);
      files.push({ file: f, why: str((x as { why?: unknown }).why, 200) });
    }
    if (!files.length) throw new Error("the model picked none of the ticked files; try a clearer steer");
    return { files, lines: files.reduce((n, x) => n + (size.get(x.file) ?? 0), 0) };
  }

  /**
   * The reader's question while reading a guide: on selected lines (the answer becomes a note under the
   * last one) or on a note (the answer joins its thread). The answer may add up to 3 pointer notes at
   * other lines of the guide's files. The guide keeps its id; the answer is merged into the guide as it is
   * saved when the job ends, so two questions asked together both land.
   */
  async guideAsk(
    project: Project, guideId: string,
    req: { question: string } & ({ file: string; side?: "old" | "new"; from: number; to: number } | { noteId: string }),
  ): Promise<Guide> {
    const saved = this.store.get(project.id, "guides", guideId);
    if (!saved) throw notFound("guide");
    const g = normalizeGuide(saved);
    const question = (req.question ?? "").trim();
    if (!question) throw new UserError("ask a question");
    if (question.length > 1000) throw new UserError("the question is too long (at most 1000 characters)");
    const diff = g.scope.kind === "diff" ? g.scope.diff : undefined;
    const ws = new Workspace(project);
    let same = false;
    try {
      same = guideKey(project, { files: g.scope.picked ?? g.scope.files, diff }) === g.scope.key;
    } catch {
      same = false;
    }
    if (!same) throw new UserError("the code changed since this guide was made; update the guide first", 409);
    // Read as a reading agent would, so a big guide made with one still has its lines after a switch of agent.
    const canRead = this.agent.canRead?.() ?? false;
    const src = guideSource(ws, { files: g.scope.files, diff }, (f) => this.bundle(ws, f), true);
    const scope = diff ? "diff" : "files";

    let about: string;
    let file: string;
    let place: { side: "old" | "new"; from: number; to: number } | undefined;
    let note: GuideNote | undefined;
    if ("noteId" in req) {
      note = g.notes.find((n) => n.id === req.noteId);
      if (!note) throw notFound("note");
      if ((note.thread?.length ?? 0) >= GUIDE_THREAD_MAX) throw new UserError(`this note has ${GUIDE_THREAD_MAX} questions already; ask on the lines instead`, 409);
      file = note.file;
      const said = (note.thread ?? []).map((r) => `Q: ${r.question}\nA: ${r.answer}`).join("\n");
      about = `note ${note.id} on ${ws.rel(note.file)}:${note.line} (${note.side}): ${note.title}\n${note.text}${said ? `\nEarlier questions on it:\n${said}` : ""}`;
    } else {
      file = ws.guard(req.file);
      if (!g.scope.files.includes(file)) throw new UserError("that file is not in this guide");
      const side = req.side === "old" ? "old" : "new";
      const from = Math.floor(Number(req.from)), to = Math.floor(Number(req.to));
      if (!(from >= 1) || !(to >= from)) throw new UserError("select the lines to ask about");
      if (to - from + 1 > 80) throw new UserError("select fewer lines (at most 80)");
      const shown = src.linesIn(file, side).filter((l) => l >= from && l <= to);
      if (!shown.length || src.lineText(file, side, to) === undefined) throw new UserError("the selected lines are not in the guide's code");
      place = { side, from, to };
      about = `lines ${from}-${to} (${side}) of ${ws.rel(file)}:\n${shown.map((l) => `${l}| ${src.lineText(file, side, l)}`).join("\n")}`;
    }
    const whole = src.code;
    // A guide too big to paste sends its file map: the agent opens what it needs, and a pointer may sit in any
    // of the files, since every line is checked against the files on disk.
    const reads = canRead && whole.startsWith(GUIDE_READ_HEADER);
    const all = reads || (!whole.startsWith(GUIDE_READ_HEADER) && whole.length <= this.settings()["context.maxBytes"] && !Workspace.bundleCut(whole));
    const code = all ? whole : src.codeFor([file]);
    if (code.startsWith(GUIDE_READ_HEADER) && !reads) {
      throw new UserError("this guide is too big to paste for this agent, which cannot open files itself; switch to an agent that can (Settings)");
    }
    const raw = await this.ask(ws, T.guideAsk(scope, reads), P.guideAskPrompt({
      code, brief: g.summary, about, question,
      notes: g.notes.map((n) => ({ id: n.id, file: ws.rel(n.file), line: n.line, weight: n.weight, title: n.title })),
    }));
    const answer = str(raw.text, 4000);
    if (!answer) throw new Error("the model gave no answer; try again");

    // Merged into the guide as saved now: another question may have finished during the model call.
    const nowSaved = this.store.get(project.id, "guides", guideId);
    if (!nowSaved) throw new UserError("the guide was replaced or deleted while the question was being answered; ask again", 409);
    const cur = normalizeGuide(nowSaved);
    const used = new Set(cur.notes.map((n) => n.id));
    const byRel = new Map(src.files.map((f) => [ws.rel(f), f]));
    const { notes: pointers, rename } = placePointers(raw.pointers, question, {
      // With only the asked file sent, a pointer elsewhere would name lines the model never saw.
      resolve: (rel) => { const f = byRel.get(rel.replace(/^\.\//, "")); return f && (all || f === file) ? f : undefined; },
      lineText: src.lineText, used,
    });
    const known = new Set([...used]);
    let notes: GuideNote[];
    if (note) {
      const target = cur.notes.find((n) => n.id === note!.id);
      if (!target) throw new UserError("the note is gone from this guide", 409);
      // Another question on this note may have finished during the model call.
      if ((target.thread?.length ?? 0) >= GUIDE_THREAD_MAX) throw new UserError(`this note has ${GUIDE_THREAD_MAX} questions already; ask on the lines instead`, 409);
      const links = answerLinks(raw.links, { known, rename, self: target.id });
      const reply = { question, answer, at: now(), links: links.length ? links : undefined };
      notes = cur.notes.map((n) => (n.id === target.id ? { ...n, thread: [...(n.thread ?? []), reply].slice(-GUIDE_THREAD_MAX) } : n));
    } else {
      const id = freshId(used, "q");
      const links = answerLinks(raw.links, { known, rename, self: id });
      const asked: GuideNote = {
        id, file, line: place!.to, side: place!.side,
        anchor: (src.lineText(file, place!.side, place!.to) ?? "").trim().slice(0, ANCHOR_MAX),
        title: str(raw.title, 90) || "Your question",
        weight: weightOf(raw.weight), flags: flagsOf(raw.flags),
        text: answer, links,
        asked: { question, lines: [place!.from, place!.to] },
      };
      notes = [...cur.notes, asked];
    }
    return this.store.put(project.id, "guides", { ...cur, notes: [...notes, ...pointers] });
  }

  /**
   * What an update of an older guide keeps: the notes in files whose code the model would see unchanged
   * (same fingerprint), and which files must go back to the model. Undefined means "make it whole": the
   * old guide is gone, has no fingerprints (made before they existed), covers other files, or every file changed.
   */
  protected guideBase(project: Project, oldId: string, files: string[], hashes: Record<string, string>, max: number) {
    const saved = this.store.get(project.id, "guides", oldId);
    const old = saved && normalizeGuide(saved);
    const was = old?.scope.fileHashes;
    if (!old || !was || [...old.scope.files].sort().join("\n") !== [...files].sort().join("\n")) return undefined;
    const changed = files.filter((f) => was[f] !== hashes[f]);
    if (changed.length === files.length) return undefined;
    const gone = new Set(changed);
    // A file with the same fingerprint shows the same numbered code, so its notes' lines still hold.
    // The reader's asked notes are not the model's: carryReader puts them back after the model call.
    const kept = old.notes.filter((n) => !n.asked && !gone.has(n.file)).map((n) => ({ ...n, links: n.links.filter((l) => !gone.has(old.notes.find((x) => x.id === l.to)?.file ?? "")) }));
    // Too little room left for new notes under the depth's cap: better made again whole.
    if (max - kept.length < GUIDE_MIN_NOTES) return undefined;
    const ids = new Set(kept.map((n) => n.id));
    // In the old reading order, so notes the model's route leaves out keep their places (see placeNotes).
    const rank = new Map(old.route.map((id, i) => [id, i]));
    kept.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
    const ws = new Workspace(project);
    return {
      changed, kept, title: old.title, summary: old.summary,
      route: old.route.filter((id) => ids.has(id)),
      order: old.order.map((o) => ({ file: ws.rel(o.file), why: o.why })),
    };
  }

  /**
   * "Make a lens" on a guide: a lens of the same files (and diff), told what the guide says, with the
   * guide's steer and the matching depth. One per guide: when the guide has a lens, that lens is returned.
   */
  async guideLens(project: Project, guideId: string): Promise<Lens> {
    const saved = this.store.get(project.id, "guides", guideId);
    if (!saved) throw notFound("guide");
    // Older guides have notes with no title or weight; the lens is told the notes in today's shape.
    const g = normalizeGuide(saved);
    const linked = linkedLens(this.store, project.id, g.id);
    if (linked) return linked;
    return this.lens(project, {
      files: g.scope.files, kind: "explain", diff: g.scope.kind === "diff" ? g.scope.diff : undefined,
      steer: g.steer, depth: P.GUIDE_LENS_DEPTH[g.depth ?? "standard"], guide: g,
    });
  }
}
