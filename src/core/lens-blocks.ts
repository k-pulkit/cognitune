/** A lens's blocks: length caps on the model's output, and the parts that can be rewritten or undone on their own. */
import { arr, num, str, strs } from "./clean.js";
import { UserError } from "./errors.js";
import type * as P from "./prompts.js";
import { LENS_LIMITS } from "./limits.js";
import type { DeepDive, Lens, LensEdit, Trace } from "./types.js";
import type { Workspace } from "./workspace.js";

// ---- length: the prompts set word budgets; these caps hold the shape when a model overshoots --------

/** The server's caps on what the model sends back, from the same table as the prompt's ranges (limits.ts). */
export const CAPS = Object.fromEntries(
  Object.entries(LENS_LIMITS).map(([d, l]) => [d, { concepts: l.concepts[1], gotchas: l.gotchas[1], noticed: l.noticed, checks: l.checks }]),
) as Record<P.LensDepth, { concepts: number; gotchas: number; noticed: number; checks: boolean }>;
const words = (t: string) => new Set(t.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []);

/** Sentences of `text` that mostly repeat `seen` (word overlap), so the summary does not restate the idea. */
export function dropRepeats(text: string, seen: string): string {
  const known = words(seen);
  if (!known.size || !text.trim() || /\n\s*[|`-]/.test(text)) return text;
  const kept = text.split(/(?<=[.!?])\s+(?=[A-Z`*])/).filter((sentence) => {
    const w = [...words(sentence)];
    return !w.length || w.filter((x) => known.has(x)).length / w.length < 0.7;
  });
  return kept.join(" ").trim();
}

/**
 * Trim a fresh lens to its depth: caps on terms, gotchas and side notes; pitfalls and check questions on at most
 * half the steps (none on an overview); summary sentences that repeat the one-sentence idea go.
 */
export function tighten(l: Lens): Lens {
  const c = CAPS[l.depth ?? "standard"];
  const half = Math.ceil(l.deepDives.length / 2);
  let pitfalls = 0;
  let checks = 0;
  const deepDives = l.deepDives.map((d) => {
    const keepPit = c.checks && !!d.pitfall && pitfalls++ < half;
    const keepChk = c.checks && !!d.check && checks++ < half;
    return { ...d, pitfall: keepPit ? d.pitfall : undefined, check: keepChk ? d.check : undefined };
  });
  return {
    ...l,
    summary: l.tldr ? dropRepeats(l.summary, l.tldr) : l.summary,
    concepts: l.concepts.slice(0, c.concepts),
    gotchas: l.gotchas?.slice(0, c.gotchas),
    alsoNoticed: l.alsoNoticed?.slice(0, c.noticed),
    deepDives,
  };
}

// ---- lens blocks: the parts of a lens that can be rewritten on their own -----------------------


export const LENS_BLOCKS = ["tldr", "summary", "verdict", "intuition", "concepts", "gotchas", "alsoNoticed"] as const;
export const MAX_EDITS = 10;

/** Every block a lens has, in page order (steps after the intuition, as the page shows them). */
export function blockIds(l: Lens): string[] {
  const has = (id: string) => {
    const v = (l as unknown as Record<string, unknown>)[id];
    return Array.isArray(v) ? v.length > 0 : !!v;
  };
  const head = LENS_BLOCKS.filter((b) => b === "tldr" || has(b));
  const at = head.indexOf("intuition") >= 0 ? head.indexOf("intuition") + 1 : head.length;
  return [...head.slice(0, at), ...l.deepDives.map((_, i) => `step:${i}`), ...head.slice(at)];
}

export function stepIndex(id: string): number | undefined {
  const m = /^step:(\d+)$/.exec(id);
  return m ? Number(m[1]) : undefined;
}

/** A dive as the model sees it: relative paths, no empty fields. */
export function diveForModel(d: DeepDive, ws: Workspace) {
  return {
    title: d.title, file: d.file ? ws.rel(d.file) : undefined, startLine: d.startLine, endLine: d.endLine, line: d.line,
    body: d.body, pitfall: d.pitfall, check: d.check, part: d.part,
  };
}

/** One block's content, in the shape the revise prompt asks the model to send back. */
export function blockForModel(l: Lens, id: string, ws: Workspace): Record<string, unknown> {
  const i = stepIndex(id);
  if (i !== undefined) {
    const d = l.deepDives[i];
    if (!d) throw new UserError(`no step ${i + 1} in this lens`);
    return diveForModel(d, ws);
  }
  switch (id) {
    case "tldr": return { tldr: l.tldr ?? "", whyItMatters: l.whyItMatters ?? "" };
    case "concepts": return { concepts: l.concepts.map((c) => ({ ...c, file: c.file ? ws.rel(c.file) : undefined })) };
    case "summary": case "verdict": case "intuition": case "gotchas": case "alsoNoticed":
      return { [id]: (l as unknown as Record<string, unknown>)[id] ?? "" };
    default: throw new Error(`unknown block: ${id}`);
  }
}

/** The lens's own fields for a block, to undo an edit. */
export function snapshot(l: Lens, id: string): LensEdit["before"] {
  const i = stepIndex(id);
  if (i !== undefined) return { step: i, dive: l.deepDives[i] };
  if (id === "tldr") return { tldr: l.tldr, whyItMatters: l.whyItMatters };
  return { [id]: (l as unknown as Record<string, unknown>)[id] } as Partial<Lens>;
}

export function restore(l: Lens, before: LensEdit["before"]): Lens {
  if ("step" in before && "dive" in before) {
    const deepDives = [...l.deepDives];
    deepDives[before.step] = before.dive;
    return { ...l, deepDives };
  }
  return { ...l, ...(before as Partial<Lens>) };
}

/** A lens with one block replaced by the model's rewrite. Empty or missing fields keep the old text. */
export function applyBlock(l: Lens, id: string, raw: Record<string, unknown>, ws: Workspace): Lens {
  const i = stepIndex(id);
  if (i !== undefined) {
    const old = l.deepDives[i];
    const d = cleanDive({ ...diveForModel(old, ws), ...raw }, ws);
    const deepDives = [...l.deepDives];
    deepDives[i] = { ...d, file: d.file ?? old.file, body: d.body || old.body, title: d.title || old.title, part: d.part ?? old.part };
    return { ...l, deepDives };
  }
  switch (id) {
    case "tldr": return { ...l, tldr: str(raw.tldr, 400) || l.tldr, whyItMatters: str(raw.whyItMatters, 800) || l.whyItMatters };
    case "summary": return { ...l, summary: str(raw.summary) || l.summary };
    case "verdict": return { ...l, verdict: str(raw.verdict, 4000) || l.verdict };
    case "intuition": return { ...l, intuition: str(raw.intuition, 12_000) || l.intuition };
    case "gotchas": { const g = strs(raw.gotchas, 400, 10); return { ...l, gotchas: g.length ? g : l.gotchas }; }
    case "alsoNoticed": { const a = strs(raw.alsoNoticed, 600, 8); return { ...l, alsoNoticed: a.length ? a : l.alsoNoticed }; }
    case "concepts": {
      const c = arr(raw.concepts).map((x) => {
        const o = x as Record<string, unknown>;
        return { term: str(o.term, 120), explain: str(o.explain), example: str(o.example, 1000) || undefined, file: ws.absFromRel(str(o.file, 500)), line: num(o.line) };
      }).filter((x) => x.term);
      return { ...l, concepts: c.length ? c : l.concepts };
    }
    default: throw new Error(`unknown block: ${id}`);
  }
}

/** The whole lesson as blocks, for context (`skip` leaves the block being rewritten out). */
export function lessonText(l: Lens, ws: Workspace, opts: { skip?: string; max?: number } = {}): string {
  const head = [`=== TITLE\n${l.title}`];
  const blocks = blockIds(l).filter((b) => b !== opts.skip).map((b) => `=== BLOCK ${b}\n${JSON.stringify(blockForModel(l, b, ws))}`);
  return [...head, ...blocks].join("\n\n").slice(0, opts.max ?? 30_000);
}

export function cleanDive(o: Record<string, unknown>, ws: Workspace) {
  const file = ws.absFromRel(str(o.file, 500));
  const line = num(o.line);
  let startLine = num(o.startLine);
  let endLine = num(o.endLine);
  if (!startLine || !endLine || endLine < startLine) {
    startLine = line ? Math.max(1, line - 3) : undefined;
    endLine = line ? line + 6 : undefined;
  }
  if (startLine && endLine && endLine - startLine > 40) endLine = startLine + 40;
  const chk = (o.check ?? {}) as Record<string, unknown>;
  const q = str(chk.q, 600);
  const a = str(chk.a, 1000);
  return {
    title: str(o.title, 200), file, line: line ?? startLine, startLine, endLine, body: str(o.body, 12_000),
    pitfall: str(o.pitfall, 800) || undefined,
    check: q && a ? { q, a } : undefined,
    part: str(o.part, 120) || undefined,
  };
}

export function cleanTrace(v: unknown, ws: Workspace): Trace | undefined {
  const o = (v ?? {}) as Record<string, unknown>;
  const steps = arr(o.steps).slice(0, 60).map((s) => {
    const x = s as Record<string, unknown>;
    const state = Object.fromEntries(
      Object.entries((x.state ?? {}) as Record<string, unknown>).slice(0, 16).map(([k, val]) => [k.slice(0, 60), (typeof val === "string" ? val : JSON.stringify(val) ?? "").slice(0, 200)]),
    );
    return { file: ws.absFromRel(str(x.file, 500)), line: num(x.line), state, note: str(x.note, 600) };
  });
  return steps.length ? { input: str(o.input, 600), steps } : undefined;
}
