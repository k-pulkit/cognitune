import { guideCurrent } from "./guide-source.js";
import type { Store } from "./store.js";
import type { Project } from "./types.js";
import { Workspace } from "./workspace.js";

/**
 * Library items whose code changed since they were made: item id -> the files that changed (a file that is gone
 * counts). Each kind is checked against the hashes it saved; guides by their selection key, so a diff guide counts
 * only its diff. Tutor chats and practice keep no hash and never show.
 */
export function changedItems(store: Store, project: Project): Record<string, string[]> {
  const ws = new Workspace(project).snapshot();
  const hash = (f: string) => { try { return ws.hash(f); } catch { return undefined; } };
  const out: Record<string, string[]> = {};
  const check = (id: string, hashes: Record<string, string> | undefined) => {
    const files = Object.entries(hashes ?? {}).filter(([f, h]) => hash(f) !== h).map(([f]) => f);
    if (files.length) out[id] = files;
  };
  const pid = project.id;
  for (const x of store.list(pid, "lenses")) check(x.id, x.fileHashes);
  for (const x of store.list(pid, "quizzes")) check(x.id, x.fileHashes);
  for (const x of store.list(pid, "teachbacks")) check(x.id, x.fileHashes);
  for (const x of store.list(pid, "walks")) check(x.id, { [x.file]: x.fileHash });
  for (const x of store.list(pid, "hunts")) check(x.id, { [x.file]: x.fileHash });
  for (const g of store.list(pid, "guides")) if (!guideCurrent(project, g, ws)) out[g.id] = g.scope.files;
  return out;
}
