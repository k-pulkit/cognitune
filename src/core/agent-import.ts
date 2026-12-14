import { readFileSync } from "node:fs";
import { arr, num, now, str, strs } from "./clean.js";
import { notFound, UserError } from "./errors.js";
import { cleanDive } from "./lens-blocks.js";
import type { Store } from "./store.js";
import { newId } from "./store.js";
import * as T from "./tasks.js";
import { makeCard } from "./insights.js";
import type { Card, Lens, Project } from "./types.js";
import { Workspace } from "./workspace.js";

/**
 * What coding agents write into cognitune themselves (`cognitune lens import`, `cards import`): checked against the
 * code and saved at once, with no model call. Paths in a reply are relative to the project root (the cli maps them
 * from the folder the agent ran in). Every problem comes back in one list, so the agent fixes them in one pass.
 */

/** Resolves a cited file and checks a line (or range) against it; problems go into `bad`. */
function citer(ws: Workspace, bad: string[]) {
  // Counted from the file itself, not ws.read(): that cuts a big file and shows a binary one as one line of text.
  const lines = new Map<string, number | "binary">();
  const count = (abs: string) => {
    if (!lines.has(abs)) {
      const buf = readFileSync(ws.guard(abs));
      if (buf.subarray(0, 8000).includes(0)) lines.set(abs, "binary");
      else {
        let n = 0;
        for (let i = buf.indexOf(10); i !== -1; i = buf.indexOf(10, i + 1)) n++;
        lines.set(abs, n + (buf.length && buf[buf.length - 1] !== 10 ? 1 : 0));
      }
    }
    return lines.get(abs)!;
  };
  return (where: string, file: unknown, ...at: unknown[]): string | undefined => {
    const rel = str(file, 500);
    if (!rel) return undefined;
    let abs: string | undefined;
    try {
      abs = ws.absFromRel(rel);
    } catch {
      abs = undefined;
    }
    if (!abs) {
      bad.push(`${where}: ${rel} is not a file in this project`);
      return undefined;
    }
    const n = count(abs);
    if (n === "binary") {
      bad.push(`${where}: ${rel} is a binary file; cite source code`);
      return undefined;
    }
    for (const v of at) {
      if (v === undefined || v === null) continue;
      const l = num(v);
      if (!l || l < 1 || l > n) bad.push(`${where}: line ${String(v)} is not in ${rel} (${n} lines)`);
    }
    return abs;
  };
}

const issues = (e: { issues: { path: PropertyKey[]; message: string }[] }) =>
  e.issues.map((i) => `${i.path.map(String).join(".") || "body"}: ${i.message}`).join("; ");

export interface LensImport { reply: unknown; files?: unknown[]; update?: string }

/**
 * A lens from an explanation an agent gave. The reply has the lens task's own shape plus `question`. Every deep dive
 * cites a file and its lines, and a lens always cites project code: an explanation with no file stays in chat.
 */
export function lensImport(store: Store, project: Project, req: LensImport): Lens {
  const parsed = T.lens().output.safeParse(req.reply);
  if (!parsed.success) throw new UserError(`the lens JSON does not fit: ${issues(parsed.error)}`);
  const raw = parsed.data;
  const extra = (req.reply ?? {}) as { question?: unknown };
  const old = req.update ? store.get(project.id, "lenses", req.update) : undefined;
  if (req.update && !old) throw notFound("lens");
  const ws = new Workspace(project);
  const bad: string[] = [];
  const cite = citer(ws, bad);
  const deepDives = raw.deepDives.map((d, i) => {
    const where = `deepDives[${i}]`;
    if (!d.file) bad.push(`${where}: give the file and the lines it explains (file, startLine, endLine)`);
    else if (!d.line && !(d.startLine && d.endLine)) bad.push(`${where}: give the lines it explains (startLine and endLine, or line)`);
    else if (d.startLine && d.endLine && d.endLine < d.startLine) bad.push(`${where}: endLine ${d.endLine} is before startLine ${d.startLine}`);
    cite(where, d.file, d.line, d.startLine, d.endLine);
    return cleanDive(d as Record<string, unknown>, ws);
  });
  const concepts = arr(raw.concepts).map((c, i) => {
    const o = c as Record<string, unknown>;
    return { term: str(o.term, 120), explain: str(o.explain), example: str(o.example, 1000) || undefined, file: cite(`concepts[${i}]`, o.file, o.line), line: num(o.line) };
  }).filter((c) => c.term);
  const nextSteps = arr(raw.nextSteps).map((n, i) => {
    const o = n as Record<string, unknown>;
    return { file: cite(`nextSteps[${i}]`, o.file) ?? "", why: str(o.why, 400) };
  }).filter((n) => n.file).slice(0, 4);
  // `files` can come in the reply (as `lens show` prints it) or beside it.
  const listed = req.files ?? (Array.isArray((req.reply as { files?: unknown })?.files) ? (req.reply as { files: unknown[] }).files : []);
  const named = listed.map((f, i) => cite(`files[${i}]`, f));
  const files = [...new Set([...named, ...deepDives.map((d) => d.file), ...concepts.map((c) => c.file)].filter((f): f is string => !!f))];
  if (!files.length && !bad.length) bad.push("files: a lens explains code in this project; cite the files (deepDives[].file)");
  if (bad.length) throw new UserError(`fix these and send the lens again:\n${bad.join("\n")}`);
  const title = str(raw.title, 120);
  const lens: Lens = {
    id: newId(),
    projectId: project.id,
    createdAt: now(),
    kind: "custom",
    question: str(extra.question, 600) || title,
    files,
    title,
    summary: str(raw.summary),
    tldr: str(raw.tldr, 400) || undefined,
    whyItMatters: str(raw.whyItMatters, 800) || undefined,
    concepts,
    intuition: str(raw.intuition, 12_000),
    deepDives,
    verdict: str(raw.verdict, 4000) || undefined,
    gotchas: strs(raw.gotchas, 400, 12),
    alsoNoticed: strs(raw.alsoNoticed, 600, 6),
    nextSteps,
    depth: "standard",
    fileHashes: Object.fromEntries(files.map((f) => [f, ws.hash(f) ?? ""])),
    by: "agent",
    // An update stays where the reader put the old one.
    shelf: old?.shelf,
    shelfPinned: old?.shelfPinned,
    guideId: old?.guideId,
  };
  const saved = store.put(project.id, "lenses", lens);
  if (old) store.archive(project.id, "lenses", old.id);
  return saved;
}

/** A lens in the shape `lens import` takes, paths from the project root: to edit and send back with `--update`. */
export function lensExport(project: Project, l: Lens) {
  const ws = new Workspace(project);
  const rel = (f?: string) => (f ? ws.rel(f) : undefined);
  return {
    question: l.question, title: l.title, tldr: l.tldr, summary: l.summary, whyItMatters: l.whyItMatters,
    intuition: l.intuition || undefined,
    concepts: l.concepts.map((c) => ({ ...c, file: rel(c.file) })),
    deepDives: l.deepDives.map((d) => ({ title: d.title, file: rel(d.file), startLine: d.startLine, endLine: d.endLine, line: d.line, body: d.body, pitfall: d.pitfall, check: d.check })),
    verdict: l.verdict, gotchas: l.gotchas, nextSteps: l.nextSteps?.map((n) => ({ ...n, file: rel(n.file) })),
    files: l.files.map((f) => ws.rel(f)),
  };
}

export interface CardsImported { added: Card[]; skipped: { front: string; why: string }[] }

/** Case and spacing do not make a card new. */
const sameText = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Review cards an agent wrote (a trap it hit, a fact the user will need again). Each has a front and a back, and may
 * cite a file and line, checked like a lens's. A card whose front and file match one the project already has (or one
 * earlier in the same batch) is skipped and reported: review should not repeat itself. Nothing is saved when any
 * card is bad.
 */
export function cardsImport(store: Store, project: Project, reply: unknown): CardsImported {
  const list = (reply as { cards?: unknown })?.cards;
  if (!Array.isArray(list) || !list.length) throw new UserError('the cards JSON does not fit: give {"cards": [{"front", "back", "file"?, "line"?}, ...]}');
  const ws = new Workspace(project);
  const bad: string[] = [];
  const cite = citer(ws, bad);
  const made = list.map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const where = `cards[${i}]`;
    const front = str(o.front, 2000);
    const back = str(o.back, 4000);
    if (!front) bad.push(`${where}: give a front (the question or cue)`);
    if (!back) bad.push(`${where}: give a back (the answer)`);
    if (o.line !== undefined && !str(o.file)) bad.push(`${where}: a line needs its file`);
    const file = cite(where, o.file, o.line);
    return { front, back, file, line: file ? num(o.line) : undefined };
  });
  if (bad.length) throw new UserError(`fix these and send the cards again:\n${bad.join("\n")}`);
  const key = (c: { front: string; file?: string }) => `${sameText(c.front)}\u0000${c.file ?? ""}`;
  const seen = new Set(store.list(project.id, "cards").map(key));
  const out: CardsImported = { added: [], skipped: [] };
  for (const c of made) {
    if (seen.has(key(c))) {
      out.skipped.push({ front: c.front, why: "the project already has a card with this front" + (c.file ? " on this file" : "") });
      continue;
    }
    seen.add(key(c));
    out.added.push(store.put(project.id, "cards", { ...makeCard(project.id, { kind: "own", ...c }), by: "agent" }));
  }
  return out;
}

/** Every path in a lens reply, in the shape `lens import` takes and `lensExport` gives: one place for the shape. */
export function mapLensPaths(o: Record<string, unknown>, to: (f: string) => string): Record<string, unknown> {
  const one = (f: unknown) => (typeof f === "string" && f ? to(f) : f);
  const each = (v: unknown) => (Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? { ...x, file: one((x as { file?: unknown }).file) } : x)) : v);
  return {
    ...o,
    ...(Array.isArray(o.files) ? { files: o.files.map(one) } : {}),
    ...("deepDives" in o ? { deepDives: each(o.deepDives) } : {}),
    ...("concepts" in o ? { concepts: each(o.concepts) } : {}),
    ...("nextSteps" in o ? { nextSteps: each(o.nextSteps) } : {}),
  };
}

/** The cited file of each card in a `cards import` body. */
export function mapCardPaths(o: Record<string, unknown>, to: (f: string) => string): Record<string, unknown> {
  if (!Array.isArray(o.cards)) return o;
  return { ...o, cards: o.cards.map((c) => (c && typeof c === "object" && typeof (c as { file?: unknown }).file === "string" && (c as { file: string }).file ? { ...c, file: to((c as { file: string }).file) } : c)) };
}
