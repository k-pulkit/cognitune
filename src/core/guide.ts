import type { GuideNote } from "./types.js";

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

const KINDS: GuideNote["kind"][] = ["what", "why", "watch"];
export const MAX_NOTES = 20;
const MAX_LINKS = 3;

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
  o: { resolve: (rel: string) => string | undefined; lineText: LineText; order: string[] },
): { notes: GuideNote[]; route: string[] } {
  const notes: GuideNote[] = [];
  const taken = new Set<string>();
  const ids = new Set<string>();
  const pending: { note: GuideNote; links: unknown }[] = [];
  raw.forEach((r, i) => {
    if (!r || typeof r !== "object" || notes.length >= MAX_NOTES) return;
    const x = r as Record<string, unknown>;
    const file = o.resolve(text(x.file, 500));
    const line = int(x.line);
    const body = text(x.text, 1500);
    if (!file || !line || !body) return;
    const sides: Side[] = x.side === "old" ? ["old"] : x.side === "new" ? ["new"] : ["new", "old"];
    const side = sides.find((s) => o.lineText(file, s, line) !== undefined);
    if (!side) return;
    const spot = `${file}\n${side}\n${line}`;
    if (taken.has(spot)) return;
    let id = text(x.id, 40) || `n${i + 1}`;
    if (ids.has(id)) id = `${id}-${i + 1}`;
    if (ids.has(id)) return;
    taken.add(spot);
    ids.add(id);
    const note: GuideNote = {
      id, file, line, side,
      anchor: (o.lineText(file, side, line) ?? "").trim().slice(0, 400),
      kind: KINDS.includes(x.kind as GuideNote["kind"]) ? (x.kind as GuideNote["kind"]) : "what",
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
      const to = text((l as Record<string, unknown>).to, 40);
      if (!ids.has(to) || to === note.id || seen.has(to) || note.links.length >= MAX_LINKS) continue;
      seen.add(to);
      note.links.push({ to, label: text((l as Record<string, unknown>).label, 120) || "Related" });
    }
  }

  const route: string[] = [];
  for (const id of Array.isArray(rawRoute) ? rawRoute : []) {
    if (typeof id === "string" && ids.has(id) && !route.includes(id)) route.push(id);
  }
  const rank = (f: string) => {
    const i = o.order.indexOf(f);
    return i < 0 ? o.order.length : i;
  };
  const rest = notes
    .filter((n) => !route.includes(n.id))
    .sort((a, b) => rank(a.file) - rank(b.file) || a.line - b.line);
  return { notes, route: [...route, ...rest.map((n) => n.id)] };
}
