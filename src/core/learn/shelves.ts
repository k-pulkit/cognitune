import * as P from "../prompts.js";
import * as T from "../tasks.js";
import { newId } from "../store.js";
import type { Hunt, Lens, Practice, Guide, Project, Quiz, Shelf, ShelfKind, Shelved, Teachback, Thread, Walk } from "../types.js";
import { SHELF_KINDS } from "../types.js";
import { Workspace } from "../workspace.js";
import { notFound, UserError } from "../errors.js";
import { arr, now, str } from "../clean.js";

import { LensLearn } from "./lens.js";

/** Shelves: grouping saved items by topic, by the model (organize) or by hand (move, merge, rename). The areas form one chain ending in Learn (services.ts). */
export class ShelfLearn extends LensLearn {
  // ---- shelves ----------------------------------------------------------
  // One set of topic shelves for every kind of item; each Library tab shows its own items on them.

  protected shelvedItems(pid: string, kind: ShelfKind): (Shelved & { id: string })[] {
    return this.store.list(pid, kind) as (Shelved & { id: string })[];
  }

  /** Shelves with how many items (of every kind) each holds, and the items of `kind` on no existing shelf. */
  protected shelfState(pid: string, kind: ShelfKind = "lenses") {
    const shelves = this.store.list(pid, "shelves");
    const ids = new Set(shelves.map((s) => s.id));
    const count = new Map<string, number>();
    for (const k of SHELF_KINDS) for (const x of this.shelvedItems(pid, k)) if (x.shelf && ids.has(x.shelf) && !this.shelvedWithGuide(pid, k, x)) count.set(x.shelf, (count.get(x.shelf) ?? 0) + 1);
    const text = shelves.map((s) => `${s.id} | ${s.name} | ${s.about} | ${count.get(s.id) ?? 0}`).join("\n");
    const items = this.shelvedItems(pid, kind);
    return { shelves, ids, count, text, unshelved: items.filter((x) => !x.shelf || !ids.has(x.shelf)) };
  }

  /** Shelves that hold nothing of any kind are noise; they go. */
  protected dropEmptyShelves(pid: string) {
    const st = this.shelfState(pid);
    for (const s of st.shelves) if (!st.count.get(s.id)) this.store.archive(pid, "shelves", s.id);
  }

  protected newShelf(pid: string, name: string, about: string): Shelf {
    const shelves = this.store.list(pid, "shelves");
    const same = shelves.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (same) return same;
    return this.store.put(pid, "shelves", { id: newId(), projectId: pid, createdAt: now(), name: name.slice(0, 60), about: about.slice(0, 300) });
  }

  /** Save an item's shelf. A guide's linked lens is shelved with it, so it moves too. */
  protected putShelved(pid: string, kind: ShelfKind, item: Shelved & { id: string }) {
    this.store.put(pid, kind, item as never);
    if (kind !== "guides") return;
    for (const l of this.store.list(pid, "lenses")) {
      if (l.guideId === item.id && (l.shelf !== item.shelf || l.shelfPinned !== item.shelfPinned)) {
        this.store.put(pid, "lenses", { ...l, shelf: item.shelf, shelfPinned: item.shelfPinned });
      }
    }
  }

  /** A lens made from a guide that still exists: it has no shelf of its own (see putShelved). */
  protected shelvedWithGuide(pid: string, kind: ShelfKind, x: unknown): boolean {
    const guideId = kind === "lenses" ? (x as Lens).guideId : undefined;
    return !!guideId && !!this.store.get(pid, "guides", guideId);
  }

  /** An item as the shelving agent sees it: what it is about, not the whole thing. */
  protected itemCard(ws: Workspace, kind: ShelfKind, x: unknown, full = false): string {
    const files = (fs: (string | undefined)[]) => `  files: ${fs.filter((f): f is string => !!f).slice(0, 8).map((f) => ws.rel(f)).join(", ")}`;
    const clip = (t: string | undefined, n: number) => (t ?? "").replace(/\s+/g, " ").slice(0, n);
    const id = (x as { id: string }).id;
    const lines: (string | false | undefined)[] = [`- id: ${id}`];
    switch (kind) {
      case "lenses": {
        const l = x as Lens;
        lines.push(`  kind: lens`, `  title: ${l.title}`, l.tldr && `  idea: ${l.tldr}`, `  question: ${l.question}`, files(l.files),
          full && l.summary && `  summary: ${clip(l.summary, 600)}`, full && `  steps: ${clip(l.deepDives.map((d) => d.title).join(" / "), 1200)}`);
        break;
      }
      case "quizzes": {
        const q = x as Quiz;
        lines.push(`  kind: quiz`, `  title: ${q.title}`, `  asks: ${clip(q.questions.slice(0, full ? 6 : 3).map((k) => k.prompt).join(" / "), full ? 900 : 400)}`, files(q.files));
        break;
      }
      case "teachbacks": {
        const t = x as Teachback;
        lines.push(`  kind: teach-back (the learner explained the code)`, `  text: ${clip(t.text, full ? 800 : 300)}`, files(t.files));
        break;
      }
      case "walks": {
        const w = x as Walk;
        lines.push(`  kind: walkthrough of one file`, `  blocks: ${clip(w.blocks.map((b) => b.title).join(" / "), full ? 900 : 400)}`, files([w.file]));
        break;
      }
      case "practice": {
        const p = x as Practice;
        lines.push(`  kind: practice (write parts of the code back)`, `  holes: ${clip(p.holes.map((h) => h.intent).join(" / "), 400)}`, files([p.file, ...(p.files ?? []).map((f) => f.path)]));
        break;
      }
      case "hunts": {
        const h = x as Hunt;
        lines.push(`  kind: bug hunt in one file`, files([h.file]));
        break;
      }
      case "guides": {
        // What the guide is about: its brief and its main notes, not every note.
        const g = x as Guide;
        const main = g.notes.filter((n) => n.weight !== "minor").map((n) => n.title);
        lines.push(`  kind: guide (short notes inside ${g.scope.kind === "diff" ? "a code change" : "some files"})`, `  title: ${g.title}`,
          `  brief: ${clip(g.summary, full ? 800 : 400)}`, `  main notes: ${clip(main.join(" / "), full ? 900 : 400)}`, files(g.scope.files));
        break;
      }
      case "threads": {
        const t = x as Thread;
        lines.push(`  kind: tutor chat`, `  title: ${t.title}`, full && `  first: ${clip(t.messages[0]?.text, 500)}`, files(t.files));
        break;
      }
    }
    return lines.filter(Boolean).join("\n");
  }

  /**
   * Put every unshelved item of one kind on a shelf: existing shelves stay as they are, the agent adds shelves only
   * when none fits. Shelved items are not sent, so a second run does not reshuffle anything. A quiz made from a
   * lens goes on that lens's shelf without asking.
   */
  async organize(project: Project, kind: ShelfKind = "lenses"): Promise<{ id: string; placed: number; created: number }> {
    const ws = new Workspace(project);
    const pid = project.id;
    let placed = 0;
    let created = 0;
    // A guide's linked lens follows the guide's shelf; the agent never places it.
    const unshelved = () => this.shelfState(pid, kind).unshelved.filter((x) => !this.shelvedWithGuide(pid, kind, x));
    let todo = unshelved();
    if (kind === "quizzes") {
      const ids = this.shelfState(pid).ids;
      for (const q of todo as Quiz[]) {
        const shelf = q.lensId ? this.store.get(pid, "lenses", q.lensId)?.shelf : undefined;
        if (shelf && ids.has(shelf)) {
          this.putShelved(pid, kind, { ...q, shelf, shelfPinned: false });
          placed++;
        }
      }
      todo = unshelved();
    }
    // A big backlog goes in batches; each batch sees the shelves the last one made.
    for (let i = 0; i < todo.length; i += 40) {
      const batch = todo.slice(i, i + 40);
      const st = this.shelfState(pid, kind);
      const raw = await this.ask(
        ws, T.shelve(), P.shelvePrompt(st.text, batch.map((x) => this.itemCard(ws, kind, x)).join("\n")),
      );
      const keys = new Map<string, string>();
      for (const n of arr(raw.newShelves).map((v) => v as Record<string, unknown>)) {
        const name = str(n.name, 60).trim();
        if (!name) continue;
        const before = this.store.list(pid, "shelves").length;
        keys.set(str(n.key, 40), this.newShelf(pid, name, str(n.about, 300)).id);
        if (this.store.list(pid, "shelves").length > before) created++;
      }
      const want = new Set(batch.map((x) => x.id));
      const ids = new Set(this.store.list(pid, "shelves").map((s) => s.id));
      for (const pl of arr(raw.place).map((v) => v as Record<string, unknown>)) {
        const xid = str(pl.item, 40);
        const target = keys.get(str(pl.shelf, 40)) ?? str(pl.shelf, 40);
        const x = want.has(xid) ? (this.store.get(pid, kind, xid) as (Shelved & { id: string }) | undefined) : undefined;
        if (!x || !ids.has(target)) continue;
        want.delete(xid);
        this.putShelved(pid, kind, { ...x, shelf: target, shelfPinned: false });
        placed++;
      }
    }
    this.dropEmptyShelves(pid);
    return { id: "", placed, created };
  }

  /** Take a shelf apart and sort what is on it again (every kind); items you placed yourself stay put. */
  async reworkShelf(project: Project, shelfId: string): Promise<{ id: string; placed: number; created: number }> {
    const pid = project.id;
    if (!this.store.get(pid, "shelves", shelfId)) throw notFound("shelf");
    const kinds: ShelfKind[] = [];
    let pinned = false;
    for (const k of SHELF_KINDS) {
      for (const x of this.shelvedItems(pid, k).filter((i) => i.shelf === shelfId)) {
        if (x.shelfPinned) pinned = true;
        else {
          this.putShelved(pid, k, { ...x, shelf: undefined, shelfPinned: false });
          if (!kinds.includes(k)) kinds.push(k);
        }
      }
    }
    // With nothing pinned left on it, the shelf itself goes too, so the agent can name the topic afresh.
    if (!pinned) this.store.archive(pid, "shelves", shelfId);
    const total = { id: "", placed: 0, created: 0 };
    for (const k of kinds) {
      const r = await this.organize(project, k);
      total.placed += r.placed;
      total.created += r.created;
    }
    return total;
  }

  /** Move everything from the other shelves onto `into`, and drop the emptied shelves. */
  mergeShelves(project: Project, into: string, from: string[]): Shelf {
    const pid = project.id;
    const target = this.store.get(pid, "shelves", into);
    if (!target) throw notFound("shelf");
    const gone = new Set(from.filter((id) => id !== into && this.store.get(pid, "shelves", id)));
    if (!gone.size) throw new UserError("pick a shelf to merge");
    for (const k of SHELF_KINDS) for (const x of this.shelvedItems(pid, k)) if (x.shelf && gone.has(x.shelf)) this.putShelved(pid, k, { ...x, shelf: into });
    for (const id of gone) this.store.archive(pid, "shelves", id);
    return target;
  }

  /** Put an item on a shelf by hand (pinned), or back on Unshelved (null; unpinned, so Organize may place it). */
  moveItem(project: Project, kind: ShelfKind, id: string, shelfId: string | null): Shelved & { id: string } {
    const pid = project.id;
    const x = this.store.get(pid, kind, id) as (Shelved & { id: string }) | undefined;
    if (!x) throw notFound("item");
    if (this.shelvedWithGuide(pid, kind, x)) throw new UserError("a lens made from a guide is shelved with its guide; move the guide");
    if (shelfId && !this.store.get(pid, "shelves", shelfId)) throw notFound("shelf");
    const next = { ...x, shelf: shelfId ?? undefined, shelfPinned: !!shelfId };
    this.putShelved(pid, kind, next);
    if (x.shelf && x.shelf !== shelfId) this.dropEmptyShelves(pid);
    return next;
  }

  moveLens(project: Project, lensId: string, shelfId: string | null): Lens {
    return this.moveItem(project, "lenses", lensId, shelfId) as Lens;
  }

  /** Ask the agent where one item belongs, with the reader's steer weighing most. The result is pinned. */
  async reshelve(project: Project, kind: ShelfKind, id: string, steer?: string): Promise<{ id: string }> {
    const ws = new Workspace(project);
    const pid = project.id;
    const x = this.store.get(pid, kind, id) as (Shelved & { id: string }) | undefined;
    if (!x) throw notFound("item");
    if (this.shelvedWithGuide(pid, kind, x)) throw new UserError("a lens made from a guide is shelved with its guide; move the guide");
    const st = this.shelfState(pid);
    const raw = await this.ask(
      ws, T.shelveOne(), P.shelveOnePrompt(st.text, this.itemCard(ws, kind, x, true), steer?.trim().slice(0, 1000) || undefined),
    );
    let target = str(raw.shelf, 40);
    if (target === "new" || !st.ids.has(target)) {
      const name = str(raw.name, 60).trim();
      if (!name) throw new Error("the model did not pick a shelf");
      target = this.newShelf(pid, name, str(raw.about, 300)).id;
    }
    const next = { ...x, shelf: target, shelfPinned: true };
    this.putShelved(pid, kind, next);
    if (x.shelf && x.shelf !== target) this.dropEmptyShelves(pid);
    return next;
  }
}
