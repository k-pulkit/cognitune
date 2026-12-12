import { GUIDE_DEPTHS, GUIDE_FLAGS, GUIDE_THREAD_MAX, GUIDE_WEIGHTS, type Guide, type GuideDepth, type GuideFlag, type GuideNote, type GuideWeight } from "./types.js";

export { GUIDE_THREAD_MAX };

/**
 * The parts of a guide that need no model and no files: reading a patch into numbered rows, and
 * checking the model's notes against the code it was shown. A note that names a line the reader
 * cannot see would sit under the wrong code, so it is dropped here.
 */

export interface PatchRow {
  /** Line number in the old file; missing on an added line. */
  old?: number;
  /** Line number in the new file; missing on a deleted line. */
  new?: number;
  kind: "ctx" | "add" | "del";
  text: string;
}

export type Side = "old" | "new";

/** The text of a line the reader can see, or undefined when the line is not shown. */
export type LineText = (file: string, side: Side, line: number) => string | undefined;

export const depthOf = (v: unknown): GuideDepth => (GUIDE_DEPTHS.includes(v as GuideDepth) ? (v as GuideDepth) : "standard");
const MAX_LINKS = 3;
/** A note's anchor is its line's text, trimmed and cut to this length. */
export const ANCHOR_MAX = 400;

/** The code rows of one file's unified patch, each with its line number on both sides. */
export function patchRows(patch: string): PatchRow[] {
  const rows: PatchRow[] = [];
  let old = 0;
  let neu = 0;
  let inHunk = false;
  for (const l of patch.split("\n")) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) {
      old = Number(h[1]);
      neu = Number(h[2]);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    // A second file's header ends the hunk (the caller passes one file, but be safe).
    if (l.startsWith("diff --git ")) {
      inHunk = false;
      continue;
    }
    if (l.startsWith("+")) rows.push({ new: neu++, kind: "add", text: l.slice(1) });
    else if (l.startsWith("-")) rows.push({ old: old++, kind: "del", text: l.slice(1) });
    else if (l.startsWith(" ")) rows.push({ old: old++, new: neu++, kind: "ctx", text: l.slice(1) });
    // "\ No newline at end of file" and a trailing empty string are not code rows.
  }
  return rows;
}

/** A patch as the model sees it: old number, new number, the change sign, then the text. */
export function numberedPatch(patch: string): string {
  const n = (v: number | undefined) => (v === undefined ? "" : String(v)).padStart(5);
  return patchRows(patch)
    .map((r) => `${n(r.old)} ${n(r.new)} ${r.kind === "add" ? "+" : r.kind === "del" ? "-" : " "}| ${r.text}`)
    .join("\n");
}

/** Where a row of `numberedPatch` output sits: the new side when it has a new number, else the old. */
export function numberedRowAt(row: string): { side: Side; line: number } | undefined {
  const m = /^(.{5}) (.{5}) [+ -]\| /.exec(row);
  if (!m) return undefined;
  return m[2].trim() ? { side: "new", line: Number(m[2]) } : { side: "old", line: Number(m[1]) };
}

/** Look up a patch's lines by side and number. */
export function patchLineText(rows: PatchRow[]): (side: Side, line: number) => string | undefined {
  const old = new Map<number, string>();
  const neu = new Map<number, string>();
  for (const r of rows) {
    if (r.old !== undefined) old.set(r.old, r.text);
    if (r.new !== undefined) neu.set(r.new, r.text);
  }
  return (side, line) => (side === "old" ? old : neu).get(line);
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Cut to `max` characters (not UTF-16 units, so an emoji is never split), with "…" when cut. */
function clip(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : `${chars.slice(0, max - 3).join("").trimEnd()}…`;
}

/**
 * A title for a note the model gave none: the first sentence of its text, without markdown marks.
 * Text inside backticks is code and is kept as written, so `MAX_NOTES` and `x => y` survive.
 */
function titleFrom(body: string): string {
  const plain = body
    .split(/`([^`]*)`/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
            .replace(/^\s*(?:(?:#+|>+)\s+)+/gm, "")
            .replace(/(\*\*|\*)(\S.*?\S|\S)\1/g, "$2"),
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  // The first sentence, but never a stub: one word ("Note.") or an abbreviation ("e.g.").
  let first = plain;
  for (const m of plain.matchAll(/[.!?](?=\s)/g)) {
    const head = plain.slice(0, m.index);
    if (head.includes(" ") && !/(?:^|[\s(])(?:e\.g|i\.e|vs|etc|cf|approx)$/i.test(head)) {
      first = head;
      break;
    }
  }
  return clip(first.replace(/[.:]$/, ""), 70) || clip(body.trim(), 70) || "Note";
}

export const weightOf = (v: unknown): GuideWeight => (GUIDE_WEIGHTS.includes(v as GuideWeight) ? (v as GuideWeight) : "core");

/** Known flags only, each once, at most two. */
export function flagsOf(v: unknown): GuideFlag[] {
  const out: GuideFlag[] = [];
  for (const f of Array.isArray(v) ? v : []) {
    if (GUIDE_FLAGS.includes(f as GuideFlag) && !out.includes(f as GuideFlag) && out.length < 2) out.push(f as GuideFlag);
  }
  return out;
}

/**
 * Where a note's line is now: its old line if the text there is still its anchor, else the shown line
 * in the same file and side with that text nearest the old number (the earlier one on a tie) that no
 * other note holds. Undefined when the text is nowhere to be seen.
 */
export function relocate(note: GuideNote, lines: number[], lineText: LineText, taken: Set<string>): number | undefined {
  const at = (line: number) => lineText(note.file, note.side, line)?.trim().slice(0, ANCHOR_MAX) === note.anchor;
  const free = (line: number) => !taken.has(`${note.file}\n${note.side}\n${line}`);
  if (at(note.line) && free(note.line)) return note.line;
  let best: number | undefined;
  for (const line of lines) {
    if (!at(line) || !free(line)) continue;
    const d = Math.abs(line - note.line);
    if (best === undefined || d < Math.abs(best - note.line) || (d === Math.abs(best - note.line) && line < best)) best = line;
  }
  return best;
}

/**
 * The files in the order to review them. The model's order comes first (first mention wins, files
 * outside the selection are dropped). Files it missed follow: those with notes in reading order,
 * then those with no notes, each with an empty reason.
 */
export function placeOrder(
  raw: unknown,
  notes: GuideNote[],
  route: string[],
  o: { resolve: (rel: string) => string | undefined; files: string[] },
): { file: string; why: string }[] {
  const out: { file: string; why: string }[] = [];
  const seen = new Set<string>();
  const add = (file: string | undefined, why: string) => {
    if (!file || seen.has(file) || !o.files.includes(file)) return;
    seen.add(file);
    out.push({ file, why });
  };
  for (const r of Array.isArray(raw) ? raw : []) {
    if (r && typeof r === "object") add(o.resolve(text((r as Record<string, unknown>).file, 500)), text((r as Record<string, unknown>).why, 120));
  }
  const byId = new Map(notes.map((n) => [n.id, n]));
  for (const id of route) add(byId.get(id)?.file, "");
  for (const n of notes) add(n.file, "");
  for (const f of o.files) add(f, "");
  return out;
}

/**
 * A saved guide in today's shape. Guides made before notes had a weight carry `kind`
 * (what / why / watch) and no title, flags or file order; the saved file is left as it is.
 */
export function normalizeGuide(g: Guide): Guide {
  const notes = g.notes.map((n) => {
    const { kind, ...rest } = n as GuideNote & { kind?: string };
    const weight = GUIDE_WEIGHTS.includes(rest.weight) ? rest.weight : kind === "watch" ? "attention" : "core";
    const flags = flagsOf(rest.flags);
    const title = typeof rest.title === "string" && rest.title.trim() ? rest.title : titleFrom(String(rest.text ?? ""));
    const same = kind === undefined && weight === rest.weight && title === rest.title
      && Array.isArray(rest.flags) && flags.length === rest.flags.length;
    return same ? n : ({ ...rest, title, weight, flags } as GuideNote);
  });
  const order = g.order ?? placeOrder(undefined, notes, g.route, { resolve: () => undefined, files: g.scope.files });
  const badDepth = g.depth !== undefined && !GUIDE_DEPTHS.includes(g.depth);
  if (notes.every((n, i) => n === g.notes[i]) && order === g.order && !badDepth) return g;
  const out = { ...g, notes, order };
  if (badDepth) delete out.depth;
  return out;
}

/**
 * Keep the notes that sit on a line the reader can see, and make the links and the reading order
 * consistent with what was kept.
 *
 * - A note with no side is tried on the new side, then the old.
 * - The first note on a line wins; a later one on the same line is dropped.
 * - A link to a dropped note, to a note that does not exist, or to the note itself is removed.
 * - The route keeps the model's order for the kept notes, then adds the rest in `order` (the files
 *   as the reader sees them) and line order.
 */
export function placeNotes(
  raw: unknown[],
  rawRoute: unknown,
  o: {
    resolve: (rel: string) => string | undefined; lineText: LineText; order: string[]; max: number;
    /** Notes kept from an earlier guide (an update): their ids and lines are taken, new notes may link to them. */
    kept?: GuideNote[];
    /** Gets one reason per dropped note, for callers that must not drop silently (an agent's import). */
    dropped?: string[];
  },
): { notes: GuideNote[]; route: string[] } {
  const notes: GuideNote[] = [...(o.kept ?? [])];
  const taken = new Set(notes.map((n) => `${n.file}\n${n.side}\n${n.line}`));
  const ids = new Set(notes.map((n) => n.id));
  // A new note named like a kept one gets a fresh id, and the model's links and route that name it follow:
  // an id the model's own notes define means its own note, any other id a kept one.
  const rename = new Map<string, string>();
  if (o.kept?.length) {
    const own = raw.map((r) => (r && typeof r === "object" ? text((r as Record<string, unknown>).id, 40) : ""));
    const used = new Set([...ids, ...own]);
    let next = 1;
    const fresh = () => { while (used.has(`u${next}`)) next++; used.add(`u${next}`); return `u${next}`; };
    for (const id of own) if (id && ids.has(id) && !rename.has(id)) rename.set(id, fresh());
  }
  const named = (id: string) => rename.get(id) ?? id;
  const pending: { note: GuideNote; links: unknown }[] = [];
  raw.forEach((r, i) => {
    const drop = (why: string) => void o.dropped?.push(`note ${i + 1}: ${why}`);
    if (!r || typeof r !== "object") return drop("not an object");
    if (notes.length >= o.max) return drop(`more than ${o.max} notes`);
    const x = r as Record<string, unknown>;
    const rel = text(x.file, 500);
    const file = o.resolve(rel);
    const line = int(x.line);
    const body = text(x.text, 1500);
    if (!file) return drop(`file "${rel}" is not in the selection`);
    if (!line) return drop("no line number");
    if (!body) return drop("no text");
    const sides: Side[] = x.side === "old" ? ["old"] : x.side === "new" ? ["new"] : ["new", "old"];
    const side = sides.find((s) => o.lineText(file, s, line) !== undefined);
    if (!side) return drop(`line ${line} of ${rel} is not shown`);
    const spot = `${file}\n${side}\n${line}`;
    if (taken.has(spot)) return drop(`line ${line} of ${rel} already has a note`);
    let id = named(text(x.id, 40)) || `n${i + 1}`;
    if (ids.has(id)) id = `${id}-${i + 1}`;
    if (ids.has(id)) return drop(`id "${id}" is used twice`);
    taken.add(spot);
    ids.add(id);
    const note: GuideNote = {
      id, file, line, side,
      anchor: (o.lineText(file, side, line) ?? "").trim().slice(0, ANCHOR_MAX),
      title: clip(text(x.title, 300), 90) || titleFrom(body),
      weight: weightOf(x.weight),
      flags: flagsOf(x.flags),
      text: body,
      links: [],
    };
    notes.push(note);
    pending.push({ note, links: x.links });
  });

  for (const { note, links } of pending) {
    const seen = new Set<string>();
    for (const l of Array.isArray(links) ? links : []) {
      if (!l || typeof l !== "object") continue;
      const to = named(text((l as Record<string, unknown>).to, 40));
      if (!ids.has(to) || to === note.id || seen.has(to) || note.links.length >= MAX_LINKS) continue;
      seen.add(to);
      note.links.push({ to, label: text((l as Record<string, unknown>).label, 120) || "Related" });
    }
  }

  const route: string[] = [];
  for (const id of Array.isArray(rawRoute) ? rawRoute : []) {
    if (typeof id === "string" && ids.has(named(id)) && !route.includes(named(id))) route.push(named(id));
  }
  const rank = (f: string) => {
    const i = o.order.indexOf(f);
    return i < 0 ? o.order.length : i;
  };
  // Kept notes the model left out keep their own order (o.kept is in the old reading order), first.
  const keptRest = (o.kept ?? []).filter((n) => !route.includes(n.id));
  const rest = notes
    .slice(o.kept?.length ?? 0)
    .filter((n) => !route.includes(n.id))
    .sort((a, b) => rank(a.file) - rank(b.file) || a.line - b.line);
  return { notes, route: [...route, ...keptRest.map((n) => n.id), ...rest.map((n) => n.id)] };
}

/** A note id not in `used`, as prefix + number; the id is added to `used`. */
export function freshId(used: Set<string>, prefix: string): string {
  let i = 1;
  while (used.has(`${prefix}${i}`)) i++;
  used.add(`${prefix}${i}`);
  return `${prefix}${i}`;
}

/**
 * The reader's asked notes and threads of the guide being replaced, on the new guide's notes.
 *
 * - An asked note goes to the line that still has its text (see `relocate`); it is dropped when the text is gone.
 * - A thread stays on a note kept with the same id and line text (an update), else joins the note now on
 *   the line where its note's text is, else becomes an asked note there holding the old note and its thread.
 * - A clashing id gets a fresh one. Links of carried notes and replies follow the old notes to the new
 *   note on the same line (Make again renumbers the model's notes); a link with no such note is dropped.
 *   The model's own notes' links are left as they are.
 *
 * Asked notes may share a line with other notes, so lines are not marked taken here.
 */
export function carryReader(old: Guide, notes: GuideNote[], src: { lineText: LineText; linesIn: (file: string, side: Side) => number[] }): GuideNote[] {
  const out = notes.map((n) => ({ ...n }));
  const ids = new Set(out.map((n) => n.id));
  const none = new Set<string>();
  // Old note id -> the id of the note that stands for it now.
  const was = new Map<string, string>();
  const idFor = (id: string) => (ids.has(id) ? freshId(ids, "q") : (ids.add(id), id));
  for (const o of old.notes) {
    const line = relocate(o, src.linesIn(o.file, o.side), src.lineText, none);
    if (o.asked) {
      if (line === undefined) continue;
      const id = idFor(o.id);
      was.set(o.id, id);
      out.push({ ...o, id, line });
      continue;
    }
    const kept = out.find((n) => n.id === o.id && n.file === o.file && n.side === o.side && n.anchor === o.anchor && !n.asked);
    const there = kept ?? (line === undefined ? undefined : out.find((n) => n.file === o.file && n.side === o.side && n.line === line && !n.asked));
    if (there) was.set(o.id, there.id);
    if (!o.thread?.length) continue;
    if (kept) kept.thread = o.thread;
    else if (there) there.thread = [...(there.thread ?? []), ...o.thread].slice(-GUIDE_THREAD_MAX);
    else if (line !== undefined) {
      const id = idFor(o.id);
      was.set(o.id, id);
      out.push({ ...o, id, line, asked: { question: o.thread[0].question } });
    }
  }
  const fix = (ls: { to: string; label: string }[] | undefined, self: string) => {
    const r: { to: string; label: string }[] = [];
    for (const l of ls ?? []) {
      const to = was.get(l.to);
      if (to && to !== self && !r.some((x) => x.to === to)) r.push({ ...l, to });
    }
    return r;
  };
  return out.map((n, i) => {
    const thread = n.thread?.map((t) => { const ls = fix(t.links, n.id); return { ...t, links: ls.length ? ls : undefined }; });
    if (i < notes.length) return thread ? { ...n, thread } : n;
    return { ...n, links: fix(n.links, n.id), thread };
  });
}

/** At most this many pointer notes per answer. */
export const GUIDE_POINTERS_MAX = 3;

/**
 * The answer's pointer notes, checked against the code like a guide's own notes: a pointer on a line
 * that is not shown is dropped. Ids are fresh ("q1", "q2", ...); `rename` maps the model's ids to them.
 */
export function placePointers(
  raw: unknown, question: string,
  o: { resolve: (rel: string) => string | undefined; lineText: LineText; used: Set<string> },
): { notes: GuideNote[]; rename: Map<string, string> } {
  const notes: GuideNote[] = [];
  const rename = new Map<string, string>();
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!r || typeof r !== "object" || notes.length >= GUIDE_POINTERS_MAX) continue;
    const x = r as Record<string, unknown>;
    const file = o.resolve(text(x.file, 500));
    const line = int(x.line);
    const body = text(x.text, 1500);
    if (!file || !line || !body) continue;
    const sides: Side[] = x.side === "old" ? ["old"] : x.side === "new" ? ["new"] : ["new", "old"];
    const side = sides.find((sd) => o.lineText(file, sd, line) !== undefined);
    if (!side) continue;
    const id = freshId(o.used, "q");
    const own = text(x.id, 40);
    if (own) rename.set(own, id);
    notes.push({
      id, file, line, side,
      anchor: (o.lineText(file, side, line) ?? "").trim().slice(0, ANCHOR_MAX),
      title: clip(text(x.title, 300), 90) || titleFrom(body),
      weight: "minor", flags: [], text: body, links: [],
      asked: { question },
    });
  }
  return { notes, rename };
}

/** The answer's links: to notes of the guide or to its own pointers, each once, at most 3. */
export function answerLinks(raw: unknown, o: { known: Set<string>; rename: Map<string, string>; self?: string }): { to: string; label: string }[] {
  const out: { to: string; label: string }[] = [];
  for (const l of Array.isArray(raw) ? raw : []) {
    if (!l || typeof l !== "object" || out.length >= 3) continue;
    const x = l as Record<string, unknown>;
    const id = text(x.to, 40);
    const to = o.rename.get(id) ?? id;
    if (!o.known.has(to) || to === o.self || out.some((y) => y.to === to)) continue;
    out.push({ to, label: text(x.label, 120) || "Related" });
  }
  return out;
}
