import type { Store } from "./store.js";
import type { RelatedItem } from "./types.js";

/** Everything made for one file (guides, lenses, quizzes, walks, practice, hunts, teach-backs, threads, cards, notes), newest first. */
export function relatedTo(store: Store, pid: string, file: string): RelatedItem[] {
  const has = (files: (string | undefined)[] = []) => files.includes(file);
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const out: RelatedItem[] = [
    ...store.list(pid, "guides").filter((g) => has(g.scope.files)).map((g) => {
      const here = g.notes.filter((n) => n.file === file && !n.asked).length;
      return { kind: "guide" as const, id: g.id, title: g.title, createdAt: g.createdAt, note: `${here} note${here === 1 ? "" : "s"} here` };
    }),
    ...store.list(pid, "lenses").filter((l) => has(l.files)).map((l) => ({ kind: "lens" as const, id: l.id, title: l.title, createdAt: l.createdAt, note: l.kind })),
    ...store.list(pid, "quizzes").filter((q) => has(q.files)).map((q) => ({
      kind: "quiz" as const, id: q.id, title: q.title, createdAt: q.createdAt,
      note: q.attempts.length ? `best ${pct(Math.max(...q.attempts.map((a) => a.score)))}` : "not taken",
    })),
    ...store.list(pid, "walks").filter((w) => w.file === file).map((w) => ({
      kind: "walk" as const, id: w.id, title: "Walkthrough", createdAt: w.createdAt, note: `${w.blocks.filter((b) => b.verdict).length}/${w.blocks.length} checked`,
    })),
    ...store.list(pid, "practice").filter((x) => x.file === file || has(x.files?.map((f) => f.path))).map((x) => ({
      kind: "practice" as const, id: x.id, title: `Practice, level ${x.level}`, createdAt: x.createdAt, note: x.review ? "reviewed" : "open",
    })),
    ...store.list(pid, "hunts").filter((h) => h.file === file).map((h) => ({
      kind: "hunt" as const, id: h.id, title: "Bug hunt", createdAt: h.createdAt, note: h.grade ? pct(h.grade.score) : "open",
    })),
    ...store.list(pid, "teachbacks").filter((t) => has(t.files)).map((t) => ({
      kind: "teachback" as const, id: t.id, title: t.text.slice(0, 80) || "Teach-back", createdAt: t.createdAt, note: t.grade ? `${t.grade.score}/5` : undefined,
    })),
    ...store.list(pid, "threads").filter((t) => has(t.files)).map((t) => ({ kind: "tutor" as const, id: t.id, title: t.title, createdAt: t.createdAt })),
    ...store.list(pid, "cards").filter((x) => x.file === file).map((x) => ({ kind: "card" as const, id: x.id, title: x.front, createdAt: x.createdAt, note: x.kind })),
    ...store.list(pid, "notes").filter((n) => n.file === file).map((n) => ({
      kind: "note" as const, id: n.id, title: n.text.slice(0, 100), createdAt: n.createdAt, note: n.line ? `line ${n.line}` : undefined,
    })),
  ];
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
