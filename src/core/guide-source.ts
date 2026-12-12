import { ANCHOR_MAX, normalizeGuide, numberedPatch, patchLineText, patchRows, relocate, type LineText, type PatchRow, type Side } from "./guide.js";
import type { Store } from "./store.js";
import type { DiffSpec, Guide, GuideDepth, GuideNote, Lens, Project } from "./types.js";
import { hashText, Workspace } from "./workspace.js";
import { UserError } from "./errors.js";

/**
 * What a guide is made from: the selection's key (is a saved guide still for this code?) and the
 * code as the model sees it, for a diff or for plain files. No model call happens here.
 */

/** A selection: files of a diff when `diff` is given, else plain files. */
export interface GuideReq {
  files: string[];
  diff?: DiffSpec;
}

/** A request to make a guide: the selection, plus how the reader wants it written. Not part of the key. */
export interface GuideMake extends GuideReq {
  steer?: string;
  depth?: GuideDepth;
  /** Update this older guide of the selection: keep its notes in unchanged files, ask only about the rest. */
  update?: string;
  /** Lookup only: the guide a link opened, shown even when the selection is not exactly its own. */
  pin?: string;
}

/** An agent's own guide for a selection: `reply` has the shape the guide task asks a model for. */
export interface GuideImport extends GuideReq {
  reply: unknown;
  /** The guide this one replaces (`cognitune guide import --update <id>`). */
  update?: string;
}

/** A guide is one model call: above these sizes the notes get vague and the reply slow. */
export const GUIDE_MAX_CHANGED_LINES = 2000;
export const GUIDE_MAX_FILE_LINES = 4000;
export const GUIDE_MIN_NOTES = 3;
/**
 * An agent that can open files itself takes more than GUIDE_MAX_FILE_LINES: the prompt lists the files
 * (GUIDE_READ_HEADER, then "- path (N lines)") and the agent reads them. Above these, no guide.
 */
export const GUIDE_READ_MAX_FILES = 50;
export const GUIDE_READ_MAX_LINES = 40_000;
export const GUIDE_READ_HEADER = "FILES TO READ";
/** What Workspace.read() gives for a file that is not text. */
const BINARY_TEXT = "(binary file)";
/** An untracked binary file comes back from Workspace.diff() as one added row holding that text. */
const isBinaryPatch = (rows: PatchRow[]) => rows.length === 1 && rows[0].kind === "add" && rows[0].text === BINARY_TEXT;

/** The picked files as checked absolute paths, each once. */
export function pickedFiles(ws: Workspace, req: GuideReq): string[] {
  const files = [...new Set(req.files.map((f) => ws.guard(f)))];
  if (!files.length) throw new UserError("pick at least one file");
  return files;
}

/**
 * The key of a guide's selection: equal keys mean the same code is on screen, so a saved guide still
 * fits. Two commits are named by their commit ids (a branch that moves gives a new key). The
 * working tree and the index can change under the same names, so their key holds the patch text.
 */
export function guideKey(project: Project, req: GuideReq, ws = new Workspace(project)): string {
  const files = pickedFiles(ws, req).sort();
  const rels = files.map((f) => ws.rel(f));
  if (!req.diff) return hashText(JSON.stringify(["files", rels, files.map((f) => ws.hash(f) ?? "")]));
  const at = ws.diffIdentity(req.diff);
  const parts: unknown[] = ["diff", ws.rel(at.repo), at.base, at.head, rels];
  if (!at.fixed) {
    const want = new Set(files);
    const patches = ws.diff(req.diff).filter((f) => want.has(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
    parts.push(patches.map((f) => [ws.rel(f.path), f.patch]));
  }
  return hashText(JSON.stringify(parts));
}

/**
 * A saved guide in the shape `cognitune guide import` takes, paths from the project root: what an agent edits and
 * sends back with `--update`. Notes the reader asked for are left out; the update carries them over.
 */
export function guideReply(ws: Workspace, g: Guide) {
  const n = normalizeGuide(g);
  const notes = n.notes.filter((x) => !x.asked);
  const ids = new Set(notes.map((x) => x.id));
  return {
    title: n.title, summary: n.summary,
    files: (n.scope.picked ?? n.scope.files).map((f) => ws.rel(f)),
    ...(n.scope.kind === "diff" ? { diff: n.scope.diff } : {}),
    notes: notes.map((x) => ({ id: x.id, file: ws.rel(x.file), side: x.side, line: x.line, title: x.title, weight: x.weight, flags: x.flags, text: x.text, links: x.links })),
    route: n.route.filter((id) => ids.has(id)),
    order: n.order.map((o) => ({ file: ws.rel(o.file), why: o.why })),
  };
}

/** Whether a guide still fits its code: the key of its selection now is the key it was made under. */
export function guideCurrent(project: Project, g: Guide, ws?: Workspace): boolean {
  try {
    return guideKey(project, { files: g.scope.picked ?? g.scope.files, diff: g.scope.kind === "diff" ? g.scope.diff : undefined }, ws) === g.scope.key;
  } catch {
    return false; // a file or ref that is gone: the code is not what the guide was made for
  }
}

/** The saved guide for this selection, if its code has not changed since; the newest when there are several. */
export function findGuide(store: Store, project: Project, req: GuideReq, pin?: string): GuideFound {
  const key = guideKey(project, req);
  const newest = (gs: Guide[]) => gs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  const all = store.list(project.id, "guides");
  const hit = newest(all.filter((g) => g.scope.key === key));
  // `pin`: the guide a link opened (the Library, Activity). It wins over another guide for this selection.
  const pinned = pin ? store.get(project.id, "guides", pin) : undefined;
  if (hit && (!pinned || hit.id === pinned.id)) return { key, guide: normalizeGuide(hit) };
  if (pinned?.scope.key === key) return { key, guide: normalizeGuide(pinned) };
  const ws = new Workspace(project);
  // A guide's scope holds only the files it could put notes on (not binary or unchanged ones), so the
  // selection is compared the same way. Only the line reader is used; the model's code text is not.
  let source: GuideSource | undefined;
  try {
    source = guideSource(ws, req, () => "", true);
  } catch {
    source = undefined; // too big now, or no text: an older guide still shows, with every note hidden
  }
  const files = source?.files ?? pickedFiles(ws, req);
  if (pinned && covers(pinned, files, req.diff)) {
    return { key, guide: null, older: { ...olderGuide(normalizeGuide(pinned), source), pinned: !sameSelection(pinned, files, req.diff) } };
  }
  if (hit) return { key, guide: normalizeGuide(hit) }; // the linked guide does not fit this selection
  const old = newest(all.filter((g) => sameSelection(g, files, req.diff)));
  return { key, guide: null, older: old ? olderGuide(normalizeGuide(old), source) : undefined };
}

/** What the find route answers: the guide for exactly this code, else the newest one for older code. */
export interface GuideFound {
  key: string;
  guide: Guide | null;
  /** A guide for the same selection made before the code changed: only the notes whose line is still there. */
  older?: { guide: Guide; hidden: number; pinned?: boolean };
}

/**
 * A linked guide can show over this selection: every ticked file is one of its files, and a diff is its
 * own diff. Plain files show any guide of theirs, a diff guide too (its change committed since): notes
 * go to the lines that still have their text.
 */
function covers(g: Guide, files: string[], diff: DiffSpec | undefined): boolean {
  const mine = new Set(g.scope.files);
  if (!files.length || !files.every((f) => mine.has(f))) return false;
  if (!diff) return true;
  const a = g.scope.kind === "diff" ? g.scope.diff : undefined;
  return !!a && a.base === diff.base && a.head === diff.head && (a.repo ?? "") === (diff.repo ?? "");
}

/** The same files, and for a diff the same repo, From and To as the reader typed them; the code may differ. */
function sameSelection(g: Guide, files: string[], diff: DiffSpec | undefined): boolean {
  if (JSON.stringify([...g.scope.files].sort()) !== JSON.stringify([...files].sort())) return false;
  if (g.scope.kind === "files" || !diff) return g.scope.kind === "files" && !diff;
  const a = g.scope.diff;
  return a.base === diff.base && a.head === diff.head && (a.repo ?? "") === (diff.repo ?? "");
}

/**
 * An older guide as it can be shown over today's code: each note goes to the line that still has the
 * text it was written for (its own line, or the nearest one with that text, see `relocate`); a note whose
 * text is gone is hidden. With no source (the code can no longer be read as a guide's selection) every
 * note is hidden.
 */
export function olderGuide(g: Guide, source: Pick<GuideSource, "lineText" | "linesIn"> | undefined): { guide: Guide; hidden: number } {
  if (!source) return { guide: { ...g, notes: [], route: [] }, hidden: g.notes.length };
  const kept: GuideNote[] = [];
  const taken = new Set<string>();
  // Notes still on their own line first, so a moved note cannot take a line that never moved.
  const stays = (n: GuideNote) => source.lineText(n.file, n.side, n.line)?.trim().slice(0, ANCHOR_MAX) === n.anchor;
  const order = [...g.notes].sort((a, b) => Number(!stays(a)) - Number(!stays(b)));
  for (const n of order) {
    // The reader's asked notes share lines with guide notes, so they neither take nor need a free line.
    const line = relocate(n, source.linesIn(n.file, n.side), source.lineText, n.asked ? new Set() : taken);
    if (line === undefined) continue;
    if (!n.asked) taken.add(`${n.file}\n${n.side}\n${line}`);
    kept.push(line === n.line ? n : { ...n, line });
  }
  // Back in the guide's own order.
  const at = new Map(g.notes.map((n, i) => [n.id, i]));
  kept.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  const ids = new Set(kept.map((n) => n.id));
  const notes = kept.map((n) => ({ ...n, links: n.links.filter((l) => ids.has(l.to)) }));
  return { guide: { ...g, notes, route: g.route.filter((id) => ids.has(id)) }, hidden: g.notes.length - kept.length };
}

/**
 * "Make again" or Update made `newId` for the same selection: the new guide takes the old one's shelf (unless
 * it has one), the lens moves over with that shelf, and the old guide goes.
 */
export function replaceGuide(store: Store, projectId: string, oldId: string, newId: string): void {
  const old = store.get(projectId, "guides", oldId);
  let neu = store.get(projectId, "guides", newId);
  if (old?.shelf && neu && !neu.shelf) neu = store.put(projectId, "guides", { ...neu, shelf: old.shelf, shelfPinned: old.shelfPinned });
  for (const l of store.list(projectId, "lenses")) {
    // A lens made before lenses followed their guide may have its own shelf: kept when the guide has none.
    if (l.guideId === oldId) store.put(projectId, "lenses", neu?.shelf ? { ...l, guideId: newId, shelf: neu.shelf, shelfPinned: neu.shelfPinned } : { ...l, guideId: newId });
  }
  store.archive(projectId, "guides", oldId);
}

/**
 * The lens made from each guide, by guide id. The link is stored only on the lens (`guideId`): a lens
 * refresh gets a new id, so a copy on the guide would go stale. Read once for a whole list of guides.
 */
export function lensesByGuide(store: Store, projectId: string): Map<string, Lens> {
  const m = new Map<string, Lens>();
  for (const l of store.list(projectId, "lenses")) if (l.guideId && !m.has(l.guideId)) m.set(l.guideId, l);
  return m;
}

/** The lens made from a guide, if one is left. */
export function linkedLens(store: Store, projectId: string, guideId: string): Lens | undefined {
  return store.list(projectId, "lenses").find((l) => l.guideId === guideId);
}

/**
 * Remove a guide and every lens made from it (two "Make a lens" jobs started together can leave two).
 * Deleting a guide goes through here; "Make again" and Update use replaceGuide, which keeps the lens.
 */
export function archiveGuide(store: Store, projectId: string, guideId: string): boolean {
  for (const l of store.list(projectId, "lenses")) if (l.guideId === guideId) store.archive(projectId, "lenses", l.id);
  return store.archive(projectId, "guides", guideId);
}

/** The code of a selection, ready for the model, and how to check a note against it. */
export interface GuideSource {
  /** The prompt's code part: every line with its number. */
  code: string;
  /** The files that have lines to put a note on, in the order the reader sees them. */
  files: string[];
  lineText: LineText;
  /** How many lines can hold a note. */
  shownLines: number;
  /** The line numbers of a file's side that can hold a note, in order. */
  linesIn: (file: string, side: Side) => number[];
  /** A hash of one file's part of the prompt: equal hashes mean the model would see the same code. */
  fileHash: (file: string) => string;
  /** The prompt's code part for some of the files (an update sends only the changed ones). */
  codeFor: (files: string[]) => string;
}

/** The changed rows of the picked files of a diff. */
function diffSource(ws: Workspace, diff: DiffSpec, picked: string[]): GuideSource {
  const want = new Set(picked);
  const changed = ws.diff(diff).filter((f) => want.has(f.path)).map((f) => ({ ...f, rows: patchRows(f.patch) }));
  // A rename only, a binary file or a mode change has a patch with no code rows.
  const shown = changed.filter((f) => f.rows.length && !isBinaryPatch(f.rows));
  if (!shown.length) throw new UserError("these files have no text changes to explain");
  const lines = shown.reduce((n, f) => n + f.additions + f.deletions, 0);
  if (lines > GUIDE_MAX_CHANGED_LINES) {
    throw new UserError(`this selection has ${lines} changed lines; a guide takes at most ${GUIDE_MAX_CHANGED_LINES}. Tick fewer files.`);
  }
  const lookups = new Map(shown.map((f) => [f.path, patchLineText(f.rows)]));
  const rowsOf = new Map(shown.map((f) => [f.path, f.rows]));
  const blocks = new Map(shown.map((f) => [f.path, `=== FILE ${ws.rel(f.path)} (${f.status}) ===\n${numberedPatch(f.patch)}\n`]));
  const codeFor = (files: string[]) => files.map((f) => blocks.get(f) ?? "").filter(Boolean).join("\n");
  const files = shown.map((f) => f.path);
  return {
    code: codeFor(files),
    files,
    lineText: (file, side, line) => lookups.get(file)?.(side, line),
    shownLines: shown.reduce((n, f) => n + f.rows.length, 0),
    linesIn: (file, side) => (rowsOf.get(file) ?? []).map((r) => r[side]).filter((n): n is number => n !== undefined),
    fileHash: (file) => hashText(blocks.get(file) ?? ""),
    codeFor,
  };
}

/**
 * Every line of the picked files that are text. `bundle` writes them out with line numbers; above
 * GUIDE_MAX_FILE_LINES, an agent that can `read` files gets a map of them instead.
 */
function filesSource(ws: Workspace, picked: string[], bundle: (files: string[]) => string, read: boolean): GuideSource {
  const texts = new Map<string, string[]>();
  const cut = new Set<string>();
  for (const f of picked) {
    const { text, truncated } = ws.read(f);
    if (text === BINARY_TEXT) continue;
    if (truncated) cut.add(f);
    const t = text.split("\n");
    // The empty string after a final newline is not a line the reader sees.
    if (t.length > 1 && t[t.length - 1] === "") t.pop();
    texts.set(f, t);
  }
  if (!texts.size) throw new UserError("these files have no text to explain");
  const count = (fs: string[]) => fs.reduce((n, f) => n + (texts.get(f)?.length ?? 0), 0);
  const files = [...texts.keys()];
  const lines = count(files);
  if (lines > GUIDE_MAX_FILE_LINES && !read) {
    throw new UserError(`these files have ${lines} lines; a guide takes at most ${GUIDE_MAX_FILE_LINES} with this agent, which cannot open files itself. Tick fewer files.`);
  }
  // Only for the map: a selection that is pasted keeps no file limit.
  if (lines > GUIDE_MAX_FILE_LINES && (files.length > GUIDE_READ_MAX_FILES || lines > GUIDE_READ_MAX_LINES)) {
    throw new UserError(`these are ${files.length} files with ${lines} lines; a guide reads at most ${GUIDE_READ_MAX_FILES} files and ${GUIDE_READ_MAX_LINES} lines. Tick fewer files.`);
  }
  // Pasted when it fits, so a small Update of a big guide stays one quick call.
  // Also a map when the lines fit but the bytes do not (the bundle was cut): long lines, a few big files.
  const codeFor = (subset: string[]) => {
    if (count(subset) <= GUIDE_MAX_FILE_LINES) {
      const pasted = bundle(subset);
      if (!read || !Workspace.bundleCut(pasted)) return pasted;
    }
    return mapOf(subset);
  };
  const mapOf = (subset: string[]) => `${GUIDE_READ_HEADER} (${subset.length}, ${count(subset)} lines):\n${subset.map((f) => `- ${ws.rel(f)} (${texts.get(f)!.length} lines${cut.has(f) ? ", the rest of the file is past the limit: no notes there" : ""})`).join("\n")}`;
  return {
    code: codeFor(files),
    files,
    lineText: (file, side, line) => (side === "new" ? texts.get(file)?.[line - 1] : undefined),
    shownLines: lines,
    linesIn: (file, side) => (side === "new" ? Array.from({ length: texts.get(file)?.length ?? 0 }, (_, i) => i + 1) : []),
    fileHash: (file) => hashText((texts.get(file) ?? []).join("\n")),
    codeFor,
  };
}

/** Read a selection's code. Throws, before any model call, when there is nothing to explain or too much. */
export function guideSource(ws: Workspace, req: GuideReq, bundle: (files: string[]) => string, read = false): GuideSource {
  const picked = pickedFiles(ws, req);
  return req.diff ? diffSource(ws, req.diff, picked) : filesSource(ws, picked, bundle, read);
}
