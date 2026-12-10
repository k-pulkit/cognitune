import { ANCHOR_MAX, normalizeGuide, numberedPatch, patchLineText, patchRows, type LineText, type PatchRow } from "./guide.js";
import type { Store } from "./store.js";
import type { DiffSpec, Guide, GuideDepth, Lens, Project } from "./types.js";
import { hashText, Workspace } from "./workspace.js";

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
}

/** A guide is one model call: above these sizes the notes get vague and the reply slow. */
export const GUIDE_MAX_CHANGED_LINES = 2000;
export const GUIDE_MAX_FILE_LINES = 4000;
export const GUIDE_MIN_NOTES = 3;
/** What Workspace.read() gives for a file that is not text. */
const BINARY_TEXT = "(binary file)";
/** An untracked binary file comes back from Workspace.diff() as one added row holding that text. */
const isBinaryPatch = (rows: PatchRow[]) => rows.length === 1 && rows[0].kind === "add" && rows[0].text === BINARY_TEXT;

/** The picked files as checked absolute paths, each once. */
function pickedFiles(ws: Workspace, req: GuideReq): string[] {
  const files = [...new Set(req.files.map((f) => ws.guard(f)))];
  if (!files.length) throw new Error("pick at least one file");
  return files;
}

/**
 * The key of a guide's selection: equal keys mean the same code is on screen, so a saved guide still
 * fits. Two commits are named by their commit ids (a branch that moves gives a new key). The
 * working tree and the index can change under the same names, so their key holds the patch text.
 */
export function guideKey(project: Project, req: GuideReq): string {
  const ws = new Workspace(project);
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

/** The saved guide for this selection, if its code has not changed since; the newest when there are several. */
export function findGuide(store: Store, project: Project, req: GuideReq): GuideFound {
  const key = guideKey(project, req);
  const newest = (gs: Guide[]) => gs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  const all = store.list(project.id, "guides");
  const hit = newest(all.filter((g) => g.scope.key === key));
  if (hit) return { key, guide: normalizeGuide(hit) };
  const ws = new Workspace(project);
  // A guide's scope holds only the files it could put notes on (not binary or unchanged ones), so the
  // selection is compared the same way. Only the line reader is used; the model's code text is not.
  let source: { files: string[]; lineText: LineText } | undefined;
  try {
    source = guideSource(ws, req, () => "");
  } catch {
    source = undefined; // too big now, or no text: an older guide still shows, with every note hidden
  }
  const files = source?.files ?? pickedFiles(ws, req);
  const old = newest(all.filter((g) => sameSelection(g, files, req.diff)));
  return { key, guide: null, older: old ? olderGuide(normalizeGuide(old), source?.lineText) : undefined };
}

/** What the find route answers: the guide for exactly this code, else the newest one for older code. */
export interface GuideFound {
  key: string;
  guide: Guide | null;
  /** A guide for the same selection made before the code changed: only the notes whose line is still there. */
  older?: { guide: Guide; hidden: number };
}

/** The same files, and for a diff the same repo, From and To as the reader typed them; the code may differ. */
function sameSelection(g: Guide, files: string[], diff: DiffSpec | undefined): boolean {
  if (JSON.stringify([...g.scope.files].sort()) !== JSON.stringify([...files].sort())) return false;
  if (g.scope.kind === "files" || !diff) return g.scope.kind === "files" && !diff;
  const a = g.scope.diff;
  return a.base === diff.base && a.head === diff.head && (a.repo ?? "") === (diff.repo ?? "");
}

/**
 * An older guide as it can be shown over today's code: a note stays only when its line still has the
 * text the note was written for. Line numbers are not moved here (step 8 finds moved lines). With no
 * line reader (the code can no longer be read as a guide's selection) every note is hidden.
 */
function olderGuide(g: Guide, lineText: LineText | undefined): { guide: Guide; hidden: number } {
  const kept = lineText ? g.notes.filter((n) => lineText(n.file, n.side, n.line)?.trim().slice(0, ANCHOR_MAX) === n.anchor) : [];
  const ids = new Set(kept.map((n) => n.id));
  const notes = kept.map((n) => ({ ...n, links: n.links.filter((l) => ids.has(l.to)) }));
  return { guide: { ...g, notes, route: g.route.filter((id) => ids.has(id)) }, hidden: g.notes.length - kept.length };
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
 * Every path that removes a guide goes through here: the delete route and "Make again".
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
}

/** The changed rows of the picked files of a diff. */
function diffSource(ws: Workspace, diff: DiffSpec, picked: string[]): GuideSource {
  const want = new Set(picked);
  const changed = ws.diff(diff).filter((f) => want.has(f.path)).map((f) => ({ ...f, rows: patchRows(f.patch) }));
  // A rename only, a binary file or a mode change has a patch with no code rows.
  const shown = changed.filter((f) => f.rows.length && !isBinaryPatch(f.rows));
  if (!shown.length) throw new Error("these files have no text changes to explain");
  const lines = shown.reduce((n, f) => n + f.additions + f.deletions, 0);
  if (lines > GUIDE_MAX_CHANGED_LINES) {
    throw new Error(`this selection has ${lines} changed lines; a guide takes at most ${GUIDE_MAX_CHANGED_LINES}. Tick fewer files.`);
  }
  const lookups = new Map(shown.map((f) => [f.path, patchLineText(f.rows)]));
  return {
    code: shown.map((f) => `=== FILE ${ws.rel(f.path)} (${f.status}) ===\n${numberedPatch(f.patch)}\n`).join("\n"),
    files: shown.map((f) => f.path),
    lineText: (file, side, line) => lookups.get(file)?.(side, line),
    shownLines: shown.reduce((n, f) => n + f.rows.length, 0),
  };
}

/** Every line of the picked files that are text. `bundle` writes them out with line numbers. */
function filesSource(ws: Workspace, picked: string[], bundle: (files: string[]) => string): GuideSource {
  const texts = new Map<string, string[]>();
  for (const f of picked) {
    const text = ws.read(f).text;
    if (text === BINARY_TEXT) continue;
    const t = text.split("\n");
    // The empty string after a final newline is not a line the reader sees.
    if (t.length > 1 && t[t.length - 1] === "") t.pop();
    texts.set(f, t);
  }
  if (!texts.size) throw new Error("these files have no text to explain");
  const lines = [...texts.values()].reduce((n, t) => n + t.length, 0);
  if (lines > GUIDE_MAX_FILE_LINES) {
    throw new Error(`these files have ${lines} lines; a guide takes at most ${GUIDE_MAX_FILE_LINES}. Tick fewer files.`);
  }
  const files = [...texts.keys()];
  return {
    code: bundle(files),
    files,
    lineText: (file, side, line) => (side === "new" ? texts.get(file)?.[line - 1] : undefined),
    shownLines: lines,
  };
}

/** Read a selection's code. Throws, before any model call, when there is nothing to explain or too much. */
export function guideSource(ws: Workspace, req: GuideReq, bundle: (files: string[]) => string): GuideSource {
  const picked = pickedFiles(ws, req);
  return req.diff ? diffSource(ws, req.diff, picked) : filesSource(ws, picked, bundle);
}
