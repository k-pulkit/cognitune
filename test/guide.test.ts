import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Agent } from "../src/core/agent/index.js";
import { FakeAgent } from "../src/core/agent/fake.js";
import { carryReader, depthOf, normalizeGuide, numberedPatch, patchLineText, patchRows, placeNotes, placeOrder } from "../src/core/guide.js";
import { findGuide, GUIDE_MAX_CHANGED_LINES, GUIDE_MAX_FILE_LINES, GUIDE_READ_HEADER, GUIDE_READ_MAX_FILES, GUIDE_READ_MAX_LINES, guideKey, olderGuide } from "../src/core/guide-source.js";
import { Learn } from "../src/core/services.js";
import { check } from "../src/core/model.js";
import { guide as guideTask } from "../src/core/tasks.js";
import { GUIDE_DEPTH, guidePrompt, guideSystem } from "../src/core/prompts.js";
import { createApi } from "../src/server/app.js";
import { Store } from "../src/core/store.js";
import type { Guide, GuideNote, Project } from "../src/core/types.js";
import { Workspace } from "../src/core/workspace.js";

const PATCH = `diff --git a/a.ts b/a.ts
index 111..222 100644
--- a/a.ts
+++ b/a.ts
@@ -1,4 +1,4 @@
 one
-two
+TWO
 three
 four
@@ -10,3 +10,4 @@ ctx
 ten
+new eleven
 eleven
 twelve
\\ No newline at end of file`;

describe("patch rows", () => {
  it("numbers context, added and deleted rows on both sides across hunks", () => {
    const rows = patchRows(PATCH);
    expect(rows.map((r) => [r.old, r.new, r.kind, r.text])).toEqual([
      [1, 1, "ctx", "one"],
      [2, undefined, "del", "two"],
      [undefined, 2, "add", "TWO"],
      [3, 3, "ctx", "three"],
      [4, 4, "ctx", "four"],
      [10, 10, "ctx", "ten"],
      [undefined, 11, "add", "new eleven"],
      [11, 12, "ctx", "eleven"],
      [12, 13, "ctx", "twelve"],
    ]);
    const text = patchLineText(rows);
    expect([text("old", 2), text("new", 2), text("new", 12), text("old", 11), text("new", 5)]).toEqual(["two", "TWO", "eleven", "eleven", undefined]);
  });

  it("shows the model both numbers in fixed columns", () => {
    expect(numberedPatch(PATCH).split("\n").slice(0, 3)).toEqual([
      "    1     1  | one",
      "    2       -| two",
      "          2 +| TWO",
    ]);
  });

  it("a patch with no hunks has no rows", () => {
    expect(patchRows("diff --git a/x b/y\nsimilarity index 100%\nrename from x\nrename to y")).toEqual([]);
  });
});

describe("placing notes", () => {
  const text = patchLineText(patchRows(PATCH));
  const o = {
    resolve: (rel: string) => (rel === "a.ts" ? "/p/a.ts" : rel === "b.ts" ? "/p/b.ts" : undefined),
    lineText: (file: string, side: "old" | "new", line: number) => (file === "/p/a.ts" ? text(side, line) : file === "/p/b.ts" && side === "new" && line === 1 ? "  b one  " : undefined),
    order: ["/p/a.ts", "/p/b.ts"],
    max: 20,
  };
  const note = (x: Record<string, unknown>) => ({ file: "a.ts", text: "A note.", ...x });

  it("keeps a note on a real line with the line's text as its anchor", () => {
    const { notes } = placeNotes([note({ id: "n1", side: "new", line: 2, weight: "attention" }), note({ id: "n2", file: "b.ts", line: 1 })], undefined, o);
    expect(notes.map((n) => [n.id, n.file, n.side, n.line, n.anchor, n.weight])).toEqual([
      ["n1", "/p/a.ts", "new", 2, "TWO", "attention"],
      ["n2", "/p/b.ts", "new", 1, "b one", "core"],
    ]);
  });

  it("drops a note on a line that is not shown, and the links to it", () => {
    const { notes, route } = placeNotes([
      note({ id: "n1", side: "new", line: 1, links: [{ to: "n2", label: "gone" }, { to: "n3", label: "stays" }, { to: "n1", label: "self" }, { to: "nope", label: "unknown" }] }),
      note({ id: "n2", side: "new", line: 500 }),
      note({ id: "n3", side: "old", line: 2 }),
      note({ id: "n4", file: "c.ts", line: 1 }),
      note({ id: "n5", side: "new", line: 3, text: "   " }),
    ], ["n2", "n3", "n1", "n3", "zz"], o);
    expect(notes.map((n) => n.id)).toEqual(["n1", "n3"]);
    expect(notes[0].links).toEqual([{ to: "n3", label: "stays" }]);
    expect(route).toEqual(["n3", "n1"]);
  });

  it("a note with no side goes on the new side, or the old side for a deleted line", () => {
    // Line 2 is on both sides with different text; old line 2 was deleted. Line 11 new is the added row.
    const { notes } = placeNotes([note({ id: "a", line: 2 }), note({ id: "b", line: 11 })], undefined, o);
    expect(notes.map((n) => [n.side, n.anchor])).toEqual([["new", "TWO"], ["new", "new eleven"]]);
    const old = placeNotes([note({ id: "c", side: "old", line: 2 })], undefined, o).notes[0];
    expect([old.side, old.anchor]).toEqual(["old", "two"]);
    expect(placeNotes([note({ id: "d", side: "old", line: 13 })], undefined, o).notes).toEqual([]);
  });

  it("the first note on a line wins, ids stay unique, a bad weight becomes core", () => {
    const { notes } = placeNotes([
      note({ id: "n1", side: "new", line: 1, weight: "shout" }),
      note({ id: "n9", side: "new", line: 1 }),
      note({ id: "n1", side: "new", line: 3 }),
      note({ side: "new", line: 4 }),
    ], undefined, o);
    expect(notes.map((n) => [n.id, n.line, n.weight])).toEqual([["n1", 1, "core"], ["n1-3", 3, "core"], ["n4", 4, "core"]]);
  });

  it("fills in a title, keeps only known flags (each once, two at most)", () => {
    const { notes } = placeNotes([
      note({ id: "a", side: "new", line: 1, text: "The `WAITS` list **grows** by one. More text here.", flags: ["perf", "shiny", "perf", "todo", "api"] }),
      note({ id: "b", side: "new", line: 3, title: "  A given title  ", flags: "error" }),
      note({ id: "c", side: "new", line: 4, text: "A very long first sentence that keeps going and going well past the length a folded row can show in one line" }),
    ], undefined, o);
    expect(notes.map((n) => [n.title, n.flags])).toEqual([
      ["The WAITS list grows by one", ["perf", "todo"]],
      ["A given title", []],
      ["A very long first sentence that keeps going and going well past the…", []],
    ]);
  });

  it("a title made from the text keeps code and names whole", () => {
    const title = (text: string) => placeNotes([note({ id: "a", side: "new", line: 1, text })], undefined, o).notes[0].title;
    expect(title("Sets `MAX_NOTES` to the `__init__` value.")).toBe("Sets MAX_NOTES to the __init__ value");
    expect(title("The snake_case name and `x => y` stay, a * b too.")).toBe("The snake_case name and x => y stay, a * b too");
    expect(title("e.g. this one breaks. Then more.")).toBe("e.g. this one breaks");
    expect(title("Note: the retry count is fixed. More.")).toBe("Note: the retry count is fixed");
    expect(title("See [the docs](https://x.y/z) for this.")).toBe("See the docs for this");
    expect(title("> ## A quoted heading")).toBe("A quoted heading");
    expect(title("**")).toBe("**");
    // A cut never splits an emoji in two.
    const cut = title(`${"a".repeat(66)}\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}`);
    expect(cut).toBe(`${"a".repeat(66)}\u{1F600}…`);
    const long = placeNotes([note({ id: "a", side: "new", line: 1, title: "t".repeat(120) })], undefined, o).notes[0].title;
    expect(long).toBe(`${"t".repeat(87)}…`);
  });

  it("a new note named like a kept one gets a fresh id; its links and route follow it", () => {
    const kept = placeNotes([note({ id: "u1", file: "b.ts", line: 1 })], undefined, o).notes;
    const { notes, route } = placeNotes([
      note({ id: "u1", side: "new", line: 2, links: [{ to: "u2", label: "next" }] }),
      note({ id: "u2", side: "new", line: 11, links: [{ to: "u1", label: "back" }] }),
    ], ["u2", "u1"], { ...o, kept });
    expect(notes.map((n) => [n.id, n.file, n.links.map((l) => l.to)])).toEqual([
      ["u1", "/p/b.ts", []], ["u3", "/p/a.ts", ["u2"]], ["u2", "/p/a.ts", ["u3"]],
    ]);
    expect(route).toEqual(["u2", "u3", "u1"]);
  });

  it("the depth's cap limits how many notes are kept", () => {
    // Every line of a.ts is shown: 40 notes on 40 lines, so only the cap stops them.
    const all = { ...o, lineText: (file: string) => (file === "/p/a.ts" ? "x" : undefined) };
    const many = Array.from({ length: 40 }, (_, i) => note({ id: `n${i}`, side: "new", line: i + 1 }));
    expect(placeNotes(many, undefined, { ...all, max: GUIDE_DEPTH.standard.max }).notes.length).toBe(20);
    expect(placeNotes(many, undefined, { ...all, max: GUIDE_DEPTH.thorough.max }).notes.length).toBe(30);
  });

  it("the depth sets the note range and the steer goes into the prompt", () => {
    expect(guideSystem("diff", "light")).toContain("Write 5-8 notes");
    expect(guideSystem("files", "thorough")).toContain("Write 15-30 notes");
    expect(guideSystem("files")).toContain("Write 8-15 notes");
    expect(guideSystem("files")).toContain('"What this code does"');
    expect(GUIDE_DEPTH.thorough.max).toBe(30);
    expect(guidePrompt("CODE_HERE", "focus on errors")).toMatch(/^THE READER'S STEER:\nfocus on errors\n\nCODE:\nCODE_HERE$/);
    expect(guidePrompt("CODE_HERE")).toBe("CODE:\nCODE_HERE");
    expect([depthOf("thorough"), depthOf("deep"), depthOf(undefined)]).toEqual(["thorough", "standard", "standard"]);
  });

  it("the reply check keeps a note's known flags and the file order when one item is off", () => {
    const n = (id: string, line: number, x: object = {}) => ({ id, file: "a.ts", line, text: "A note.", ...x });
    const r = check(guideTask("diff"), {
      title: "t", summary: "s",
      notes: [n("n1", 1, { flags: ["perf", "shiny"] }), n("n2", 2), n("n3", 3)],
      order: [{ file: "a.ts", why: "start" }, { file: "b.ts" }],
    });
    if (!("value" in r)) throw new Error(r.issue);
    expect(r.value.notes[0].flags).toEqual(["perf", "shiny"]);
    expect(r.value.order).toEqual([{ file: "a.ts", why: "start" }, { file: "b.ts" }]);
    expect(placeNotes(r.value.notes, undefined, o).notes[0].flags).toEqual(["perf"]);
  });

  it("a saved note with a bad weight or flags, or a leftover kind, is repaired", () => {
    const g = normalizeGuide({
      id: "g1", projectId: "p", createdAt: "2026-12-09T00:00:00.000Z", title: "t", summary: "s",
      scope: { kind: "files", files: ["/p/a.ts"], key: "k" },
      notes: [
        { id: "n1", file: "/p/a.ts", line: 1, side: "new", anchor: "x", kind: "watch", title: "T", weight: "high", flags: "perf", text: "x", links: [] },
        { id: "n2", file: "/p/a.ts", line: 2, side: "new", anchor: "y", kind: "why", title: "T", weight: "minor", flags: ["api", "nope"], text: "x", links: [] },
      ],
      route: ["n1", "n2"], order: [{ file: "/p/a.ts", why: "" }],
    } as unknown as Guide);
    expect(g.notes.map((x) => [x.weight, x.flags, "kind" in x])).toEqual([["attention", [], false], ["minor", ["api"], false]]);
  });

  it("the file order: the model's first, then missed files with notes, then files with none", () => {
    const { notes, route } = placeNotes([note({ id: "n1", side: "new", line: 1 }), note({ id: "n2", file: "b.ts", line: 1 })], ["n2", "n1"], o);
    const files = ["/p/a.ts", "/p/b.ts", "/p/c.ts"];
    const oo = { resolve: (rel: string) => (rel === "c.ts" ? "/p/c.ts" : o.resolve(rel)), files };
    expect(placeOrder([{ file: "a.ts", why: "start here" }, { file: "a.ts", why: "again" }, { file: "zz.ts", why: "unknown" }], notes, route, oo)).toEqual([
      { file: "/p/a.ts", why: "start here" },
      { file: "/p/b.ts", why: "" },
      { file: "/p/c.ts", why: "" },
    ]);
    // No order from the model: the reading order decides, files with no notes last.
    expect(placeOrder(undefined, notes, route, oo).map((x) => x.file)).toEqual(["/p/b.ts", "/p/a.ts", "/p/c.ts"]);
    // A file that is not part of the selection is dropped even when it resolves.
    expect(placeOrder([{ file: "c.ts", why: "x" }], notes, route, { ...oo, files: ["/p/a.ts", "/p/b.ts"] }).map((x) => x.file)).toEqual(["/p/b.ts", "/p/a.ts"]);
  });

  it("a guide saved in the old shape is read in the new one; a new guide is left as it is", () => {
    const old = {
      id: "g1", projectId: "p", createdAt: "2026-12-09T00:00:00.000Z", title: "t", summary: "s",
      scope: { kind: "files", files: ["/p/a.ts", "/p/b.ts"], key: "k" },
      notes: [
        { id: "n1", file: "/p/b.ts", line: 1, side: "new", anchor: "x", kind: "watch", text: "Careful here. More.", links: [] },
        { id: "n2", file: "/p/a.ts", line: 2, side: "new", anchor: "y", kind: "why", text: "Because of that.", links: [] },
      ],
      route: ["n2", "n1"],
    } as unknown as Guide;
    const g = normalizeGuide(old);
    expect(g.notes.map((n) => [n.weight, n.title, n.flags, "kind" in n])).toEqual([["attention", "Careful here", [], false], ["core", "Because of that", [], false]]);
    expect(g.order).toEqual([{ file: "/p/a.ts", why: "" }, { file: "/p/b.ts", why: "" }]);
    expect(normalizeGuide(g)).toBe(g);
    expect(g.depth).toBeUndefined();
    const deep = normalizeGuide({ ...g, depth: "deep" } as unknown as Guide);
    expect("depth" in deep).toBe(false);
    const thorough = { ...g, depth: "thorough" as const, steer: "s" };
    expect(normalizeGuide(thorough)).toBe(thorough);
  });

  it("the route keeps the model's order, then adds the rest by file and line", () => {
    const { route } = placeNotes([
      note({ id: "n1", file: "b.ts", line: 1 }),
      note({ id: "n2", side: "new", line: 12 }),
      note({ id: "n3", side: "new", line: 1 }),
      note({ id: "n4", side: "new", line: 3 }),
    ], ["n4"], o);
    expect(route).toEqual(["n4", "n3", "n2", "n1"]);
  });
});

describe("the reader's notes over new code", () => {
  const code = ["a1", "a2", "a3", "a4"];
  const src = { lineText: (_f: string, _s: string, l: number) => code[l - 1], linesIn: () => [1, 2, 3, 4] };
  const n = (id: string, line: number, more: Partial<GuideNote> = {}): GuideNote =>
    ({ id, file: "a.ts", side: "new", line, anchor: code[line - 1], title: id, weight: "core", flags: [], text: id, links: [], ...more });
  const reply = (q: string, to?: string) => ({ question: q, answer: "A", at: "t", links: to ? [{ to, label: "see" }] : undefined });

  it("Make again: carried links follow old notes to the note now on their line; the model's links stay", () => {
    const old = { notes: [
      n("n1", 3),
      n("n2", 1, { thread: [reply("on a1", "n1")] }),
      n("n3", 4, { thread: [reply("on a4")] }),
      n("q1", 2, { asked: { question: "a2?" }, links: [{ to: "n1", label: "x" }, { to: "n3", label: "y" }] }),
    ] } as unknown as Guide;
    // The model renumbered: the note on "a3" is n3 now, and n2 links to that new n3.
    const made = [n("n1", 2), n("n2", 1, { links: [{ to: "n3", label: "next" }] }), n("n3", 3)];
    const out = carryReader(old, made, src);
    const by = (id: string) => out.find((x) => x.id === id)!;
    expect(by("n2").links.map((l) => l.to)).toEqual(["n3"]);
    expect(by("n2").thread![0].links!.map((l) => l.to)).toEqual(["n3"]);
    // Old n3's thread had no note left on "a4": it is an asked note with a fresh id.
    const a4 = out.find((x) => x.anchor === "a4")!;
    expect([a4.id, a4.asked?.question]).toEqual(["q1", "on a4"]);
    const asked = out.find((x) => x.asked?.question === "a2?")!;
    expect([asked.id, asked.links.map((l) => l.to)]).toEqual(["q2", ["n3", "q1"]]);
  });

  it("the older view keeps an asked note on a line that has a guide note", () => {
    const g = { notes: [n("n1", 1), n("n2", 3), n("q1", 3, { asked: { question: "?" } })], route: ["n1", "n2"] } as unknown as Guide;
    const { guide, hidden } = olderGuide(g, src);
    expect([guide.notes.map((x) => x.id), hidden]).toEqual([["n1", "n2", "q1"], 0]);
  });
});

describe("guide service", () => {
  let store: Store;
  let root: string;
  let project: Project;
  const g = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "ignore" });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cognitune-guide-"));
    g("init", "-q", "-b", "main");
    g("config", "user.email", "t@t");
    g("config", "user.name", "t");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "add.ts"), "export function add(a: number) {\n  const total = a + 2;\n  return total;\n}\n");
    writeFileSync(join(root, "src", "big.ts"), "x\n");
    g("add", ".");
    g("commit", "-q", "-m", "first");
    store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
    project = store.openProject(root);
  });

  it("makes a guide for a diff: notes sit on real lines of the patch", async () => {
    writeFileSync(join(root, "src", "add.ts"), "export function add(a: number) {\n  const total = a + 3;\n  return total;\n}\n");
    const file = join(root, "src", "add.ts");
    const diff = { base: "HEAD", head: "" };
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file], diff });
    expect(guide.scope).toEqual({ kind: "diff", diff, files: [file], key: guideKey(project, { files: [file], diff }), fileHashes: { [file]: expect.any(String) } });
    expect(guide.notes.length).toBe(3);
    // Rows in order: line 1 (context), old line 2 (deleted), new line 2 (added).
    expect(guide.notes.map((n) => [n.side, n.line, n.anchor])).toEqual([
      ["new", 1, "export function add(a: number) {"],
      ["old", 2, "const total = a + 2;"],
      ["new", 2, "const total = a + 3;"],
    ]);
    expect(guide.notes.map((n) => [n.title, n.weight, n.flags])).toEqual([
      ["Fake title 1", "core", ["behavior"]],
      ["Fake title 2", "attention", ["error", "todo"]],
      ["Fake title 3", "minor", []],
    ]);
    expect(guide.order).toEqual([{ file, why: "start here" }]);
    expect(guide.notes[0].links).toEqual([{ to: "n2", label: "Read this next" }]);
    expect(guide.route).toEqual(["n1", "n2", "n3"]);
    expect(store.list(project.id, "guides").map((x) => x.id)).toEqual([guide.id]);
  });

  describe("an agent's own guide (import)", () => {
    const note = (line: number, text = `why line ${line}`) => ({ id: `n${line}`, file: "src/add.ts", line, text, weight: "core" });
    const reply = (notes: unknown[]) => ({ title: "Add", summary: "Adds two.", notes });

    it("saves a normal guide under the selection's key, with no model", () => {
      const file = join(root, "src", "add.ts");
      const g = new Learn(store, { name: "none", complete: async () => "" }).guideImport(project, { files: [file], reply: reply([note(1), note(2), note(3)]) });
      expect(g.scope.key).toBe(guideKey(project, { files: [file] }));
      expect(g.notes.map((n) => [n.line, n.anchor])).toEqual([[1, "export function add(a: number) {"], [2, "const total = a + 2;"], [3, "return total;"]]);
      expect(g.title).toBe("Add");
    });

    it("fails whole, naming each bad note, and saves nothing", () => {
      const file = join(root, "src", "add.ts");
      const learn = new Learn(store, new FakeAgent());
      const bad = reply([note(1), note(99), { ...note(2), file: "src/other.ts" }, note(3, "")]);
      expect(() => learn.guideImport(project, { files: [file], reply: bad })).toThrow(
        /note 2: line 99 of src\/add.ts is not shown\nnote 3: file "src\/other.ts" is not in the selection\nnote 4: no text/);
      expect(() => learn.guideImport(project, { files: [file], reply: { notes: [] } })).toThrow(/does not fit/);
      expect(store.list(project.id, "guides")).toEqual([]);
    });

    it("a second import replaces the first and keeps the reader's notes", () => {
      const file = join(root, "src", "add.ts");
      const learn = new Learn(store, new FakeAgent());
      const first = learn.guideImport(project, { files: [file], reply: reply([note(1), note(2), note(3)]) });
      const asked = { ...first.notes[0], id: "q1", line: 4, anchor: "}", asked: { question: "why?" } };
      store.put(project.id, "guides", { ...first, notes: [...first.notes, asked] });
      const second = learn.guideImport(project, { files: [file], reply: reply([note(1), note(2), note(3)]) });
      expect(store.list(project.id, "guides").map((x) => x.id)).toEqual([second.id]);
      expect(second.notes.find((n) => n.asked)?.line).toBe(4);
    });

    it("the route answers 400 with the reasons", async () => {
      const file = join(root, "src", "add.ts");
      const post = (b: unknown) => createApi(store).request(`/projects/${project.id}/guides/import`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } });
      const bad = await post({ files: [file], reply: reply([note(1), note(2), note(99)]) });
      expect(bad.status).toBe(400);
      expect(((await bad.json()) as { error: string }).error).toMatch(/note 3: line 99/);
      const ok = await post({ files: [file], reply: reply([note(1), note(2), note(3)]) });
      expect(((await ok.json()) as Guide).notes.length).toBe(3);
    });
  });

  it("makes a guide for plain files: every note on the new side", async () => {
    const file = join(root, "src", "add.ts");
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file] });
    expect(guide.scope).toEqual({ kind: "files", files: [file], key: guideKey(project, { files: [file] }), fileHashes: { [file]: expect.any(String) } });
    expect(guide.notes.map((n) => [n.side, n.line, n.anchor])).toEqual([
      ["new", 1, "export function add(a: number) {"],
      ["new", 2, "const total = a + 2;"],
      ["new", 3, "return total;"],
    ]);
  });

  it("fails and saves nothing when the notes do not match the code", async () => {
    writeFileSync(join(root, "src", "add.ts"), "export function add(a: number) {\n  return a + 3;\n}\n");
    const lost: Agent = {
      name: "lost",
      complete: async () => "```json\n" + JSON.stringify({
        title: "t", summary: "s",
        notes: [1, 2, 3].map((i) => ({ id: `n${i}`, file: "src/add.ts", side: "new", line: 900 + i, weight: "core", text: "Nowhere." })),
      }) + "\n```",
    };
    await expect(new Learn(store, lost).guide(project, { files: [join(root, "src", "add.ts")], diff: { base: "HEAD", head: "" } }))
      .rejects.toThrow(/did not match/);
    expect(store.list(project.id, "guides")).toEqual([]);
  });

  it("asks the model again after a reply that did not fit (no cached reply)", async () => {
    writeFileSync(join(root, "src", "add.ts"), "export function add(a: number) {\n  return a + 3;\n}\n");
    let calls = 0;
    const lost: Agent = {
      name: "lost",
      complete: async () => {
        calls++;
        return "```json\n" + JSON.stringify({ title: "t", summary: "s", notes: [1, 2, 3].map((i) => ({ id: `n${i}`, file: "src/add.ts", line: 900 + i, weight: "core", text: "Nowhere." })) }) + "\n```";
      },
    };
    const learn = new Learn(store, lost);
    const req = { files: [join(root, "src", "add.ts")], diff: { base: "HEAD", head: "" } };
    await expect(learn.guide(project, req)).rejects.toThrow(/did not match/);
    const before = calls;
    await expect(learn.guide(project, req)).rejects.toThrow(/did not match/);
    expect(calls).toBeGreaterThan(before);
  });

  it("code that holds the bundle's own cut marker is not refused as too big", async () => {
    const file = join(root, "src", "marker.ts");
    writeFileSync(file, "const a = 1;\nconst note = \"(Not included, too large for one prompt: x)\";\nconst b = 2;\n");
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file] });
    expect(guide.notes.length).toBe(3);
  });

  it("an untracked file has no empty last row, and a final newline is not a line", async () => {
    const file = join(root, "src", "fresh.ts");
    writeFileSync(file, "one\ntwo\nthree\n");
    const learn = new Learn(store, new FakeAgent());
    const guide = await learn.guide(project, { files: [file], diff: { base: "HEAD", head: "" } });
    expect(guide.notes.map((n) => [n.line, n.anchor])).toEqual([[1, "one"], [2, "two"], [3, "three"]]);
    const stray: Agent = {
      name: "stray",
      complete: async () => "```json\n" + JSON.stringify({ title: "t", summary: "s", notes: [1, 2, 3, 4].map((i) => ({ id: `n${i}`, file: "src/fresh.ts", line: i, weight: "core", text: "A note." })) }) + "\n```",
    };
    // Line 4 is the empty string after the final newline: no note can sit there, in either scope.
    expect((await new Learn(store, stray).guide(project, { files: [file], diff: { base: "HEAD", head: "" } })).notes.map((n) => n.line)).toEqual([1, 2, 3]);
    expect((await new Learn(store, stray).guide(project, { files: [file] })).notes.map((n) => n.line)).toEqual([1, 2, 3]);
  });

  it("a blank line keeps its row when git is set to strip the space before it", () => {
    execFileSync("git", ["config", "diff.suppressBlankEmpty", "true"], { cwd: root });
    const file = join(root, "src", "gap.ts");
    writeFileSync(file, "a\n\nb\n");
    execFileSync("git", ["add", "."], { cwd: root });
    execFileSync("git", ["commit", "-qm", "gap"], { cwd: root });
    writeFileSync(file, "a\n\nB\n");
    const patch = new Workspace(project).diff({ base: "HEAD", head: "" }).find((f) => f.path === file)!.patch;
    expect(patchRows(patch).map((r) => [r.old, r.new, r.text])).toEqual([[1, 1, "a"], [2, 2, ""], [3, undefined, "b"], [undefined, 3, "B"]]);
  });

  it("refuses a selection with fewer than 3 lines, or only binary files, before any model call", async () => {
    let calls = 0;
    const counting: Agent = { name: "counting", complete: async () => { calls++; return "{}"; } };
    const learn = new Learn(store, counting);
    const tiny = join(root, "src", "tiny.ts");
    writeFileSync(tiny, "only\n");
    const bin = join(root, "src", "blob.bin");
    writeFileSync(bin, Buffer.from([1, 0, 2, 0, 3]));
    await expect(learn.guide(project, { files: [tiny] })).rejects.toThrow(/too small/);
    await expect(learn.guide(project, { files: [tiny], diff: { base: "HEAD", head: "" } })).rejects.toThrow(/too small/);
    await expect(learn.guide(project, { files: [bin] })).rejects.toThrow(/no text to explain/);
    await expect(learn.guide(project, { files: [bin], diff: { base: "HEAD", head: "" } })).rejects.toThrow(/no text changes/);
    expect(calls).toBe(0);
  });

  it("refuses a selection that is too big, or has no text changes, before any model call", async () => {
    let calls = 0;
    const counting: Agent = { name: "counting", complete: async () => { calls++; return "{}"; } };
    const learn = new Learn(store, counting);
    const big = join(root, "src", "big.ts");
    writeFileSync(big, Array.from({ length: GUIDE_MAX_CHANGED_LINES + 5 }, (_, i) => `line ${i}`).join("\n") + "\n");
    await expect(learn.guide(project, { files: [big], diff: { base: "HEAD", head: "" } })).rejects.toThrow(/at most 2000/);
    await expect(learn.guide(project, { files: [join(root, "src", "add.ts")], diff: { base: "HEAD", head: "" } })).rejects.toThrow(/no text changes/);
    await expect(learn.guide(project, { files: [] })).rejects.toThrow(/at least one file/);
    expect(calls).toBe(0);
  });

  describe("files above the paste limit", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `const v${i} = ${i};`).join("\n") + "\n";
    const bigFiles = (n: number, each: number) => Array.from({ length: n }, (_, i) => {
      const p = join(root, "src", `part${i}.ts`);
      writeFileSync(p, lines(each));
      return p;
    });

    it("sends a reading agent a map of the files, with a longer time limit, and keeps notes on real lines", async () => {
      const seen: { prompt: string; system: string; timeoutMs?: number }[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", canRead: () => true, complete: (r) => { seen.push(r); return fake.complete(r); } };
      const files = bigFiles(2, GUIDE_MAX_FILE_LINES / 2 + 1);
      const guide = await new Learn(store, reading).guide(project, { files });
      expect(seen[0].prompt).toContain(`${GUIDE_READ_HEADER} (2, ${GUIDE_MAX_FILE_LINES + 2} lines):\n- src/part0.ts (${GUIDE_MAX_FILE_LINES / 2 + 1} lines)\n- src/part1.ts`);
      expect(seen[0].prompt).not.toContain("=== FILE");
      expect(seen[0].system).toMatch(/Open every listed\s+file with your Read tool/);
      expect(seen[0].timeoutMs).toBe(store.settings()["agent.timeoutSec"] * 3000);
      expect(guide.notes.map((n) => [n.file, n.line, n.anchor])).toEqual([[files[0], 1, "const v0 = 0;"], [files[0], 2, "const v1 = 1;"], [files[0], 3, "const v2 = 2;"]]);
    });

    it("sends the map when the lines fit but the bytes do not", async () => {
      const seen: string[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", canRead: () => true, complete: (r) => { seen.push(r.prompt); return fake.complete(r); } };
      // 3 x 1,000 lines of about 100 bytes: 3,000 lines, but about 300 KB, over the 160 KB prompt limit.
      const files = [0, 1, 2].map((i) => { const p = join(root, "src", `wide${i}.ts`); writeFileSync(p, Array.from({ length: 1000 }, (_, j) => `const w${j} = "${"w".repeat(90)}";`).join("\n") + "\n"); return p; });
      const guide = await new Learn(store, reading).guide(project, { files });
      expect(seen[0]).toContain(`${GUIDE_READ_HEADER} (3, 3000 lines)`);
      expect(guide.notes).toHaveLength(3);
    });

    it("pastes the code as before when it fits", async () => {
      const seen: string[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", canRead: () => true, complete: (r) => { seen.push(r.prompt); return fake.complete(r); } };
      await new Learn(store, reading).guide(project, { files: bigFiles(1, 50) });
      expect(seen[0]).toContain("=== FILE src/part0.ts");
      expect(seen[0]).not.toContain(GUIDE_READ_HEADER);
    });

    it("refuses before any model call: above the paste limit for an agent that cannot read, above the reading limits for one that can", async () => {
      let calls = 0;
      const pasting: Agent = { name: "pasting", complete: async () => { calls++; return "{}"; } };
      const reading: Agent = { ...pasting, name: "reading", canRead: () => true };
      const two = bigFiles(2, GUIDE_MAX_FILE_LINES / 2 + 1);
      await expect(new Learn(store, pasting).guide(project, { files: two })).rejects.toThrow(/at most 4000 with this agent, which cannot open files itself/);
      // A file limit only for the map: many small files are still pasted.
      expect((await new Learn(store, new FakeAgent()).guide(project, { files: bigFiles(GUIDE_READ_MAX_FILES + 1, 3) })).notes.length).toBe(3);
      const many = bigFiles(GUIDE_READ_MAX_FILES + 1, Math.ceil(GUIDE_MAX_FILE_LINES / GUIDE_READ_MAX_FILES));
      await expect(new Learn(store, reading).guide(project, { files: many })).rejects.toThrow(/reads at most 50 files and 40000 lines/);
      // Short lines: a file above 400 KB is read only in part, which would hide lines from the count.
      const long = [0, 1].map((i) => { const p = join(root, "src", `long${i}.ts`); writeFileSync(p, "x\n".repeat(GUIDE_READ_MAX_LINES / 2 + 1)); return p; });
      await expect(new Learn(store, reading).guide(project, { files: long })).rejects.toThrow(/reads at most 50 files and 40000 lines/);
      expect(calls).toBe(0);
    });

    it("answers a question on a big guide from the map, with pointers allowed in any of its files", async () => {
      const seen: { prompt: string; system: string }[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", canRead: () => true, complete: (r) => { seen.push(r); return fake.complete(r); } };
      const learn = new Learn(store, reading);
      const files = bigFiles(2, GUIDE_MAX_FILE_LINES / 2 + 1);
      const g1 = await learn.guide(project, { files });
      const after = await learn.guideAsk(project, g1.id, { file: files[1], side: "new", from: 10, to: 11, question: "why?" });
      expect(seen[1].prompt).toContain(GUIDE_READ_HEADER);
      expect(seen[1].system).toMatch(/Open the ones you need with your Read tool/);
      expect(after.notes.some((n) => n.asked?.question === "why?" && n.file === files[1] && n.line === 11)).toBe(true);
      // The same guide with an agent that cannot read: the asked file alone fits, so it is pasted.
      const pasted: string[] = [];
      const pasting: Agent = { name: "pasting", complete: (r) => { pasted.push(r.prompt); return fake.complete(r); } };
      await new Learn(store, pasting).guideAsk(project, g1.id, { file: files[1], side: "new", from: 5, to: 5, question: "and?" });
      expect(pasted[0]).toContain("=== FILE src/part1.ts");
      expect(pasted[0]).not.toContain(GUIDE_READ_HEADER);
    });

    it("refines a selection for a steer: ticked files only, each once, with reasons", async () => {
      const seen: string[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", canRead: () => true, complete: (r) => { seen.push(r.prompt); return fake.complete(r); } };
      const files = bigFiles(3, 20);
      const r = await new Learn(store, reading).guideRefine(project, { files, steer: "the error paths" });
      expect(r.files).toEqual([{ file: files[0], why: "fake pick for the steer" }, { file: files[1], why: "fake pick for the steer" }]);
      expect(r.lines).toBe(40);
      expect(seen[0]).toMatch(/^THE READER'S STEER:\nthe error paths\n\nFILES \(3\):\n- src\/part0\.ts \(20 lines\)\n {4}const v0 = 0;/);
      // A pick of a file that was not ticked, or the same file twice, is dropped.
      const odd: Agent = { name: "odd", complete: async () => JSON.stringify({ files: [{ file: "src/other.ts", why: "x" }, { file: "src/part2.ts", why: "y" }, { file: "./src/part2.ts", why: "z" }] }) };
      expect((await new Learn(store, odd).guideRefine(project, { files, steer: "s" })).files).toEqual([{ file: files[2], why: "y" }]);
    });

    it("refines a diff from its changed files only, with their change counts", async () => {
      const seen: string[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", complete: (r) => { seen.push(r.prompt); return fake.complete(r); } };
      const changed = bigFiles(2, 5);
      const unchanged = join(root, "src", "add.ts");
      const r = await new Learn(store, reading).guideRefine(project, { files: [unchanged, ...changed], diff: { base: "HEAD", head: "" }, steer: "s" });
      expect(seen[0]).not.toContain("src/add.ts");
      expect(seen[0]).toMatch(/- src\/part0\.ts \(added, \+5 -0\)/);
      expect(r).toEqual({ files: changed.map((file) => ({ file, why: "fake pick for the steer" })), lines: 10 });
    });

    it("refuses to refine without a steer or with one file, before any model call", async () => {
      let calls = 0;
      const counting: Agent = { name: "counting", complete: async () => { calls++; return "{}"; } };
      const files = bigFiles(2, 5);
      await expect(new Learn(store, counting).guideRefine(project, { files, steer: "  " })).rejects.toThrow(/write a steer first/);
      await expect(new Learn(store, counting).guideRefine(project, { files: files.slice(0, 1), steer: "s" })).rejects.toThrow(/at least two files/);
      expect(calls).toBe(0);
    });

    it("marks a file cut at the read limit in the map", async () => {
      const seen: string[] = [];
      const fake = new FakeAgent();
      const reading: Agent = { name: "reading", canRead: () => true, complete: (r) => { seen.push(r.prompt); return fake.complete(r); } };
      const huge = join(root, "src", "huge.ts");
      writeFileSync(huge, `${"y".repeat(49)}\n`.repeat(10000));
      // Only the prompt matters here; notes on identical lines may not place.
      await new Learn(store, reading).guide(project, { files: [huge] }).catch(() => undefined);
      expect(seen[0]).toMatch(/- src\/huge\.ts \(\d+ lines, the rest of the file is past the limit: no notes there\)/);
    });
  });
});

describe("guide key and routes", () => {
  let store: Store;
  let root: string;
  let project: Project;
  const g = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "ignore" });
  const out = (...a: string[]) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
  const f = (name: string) => join(root, "src", name);
  const edit = (name: string, text: string) => writeFileSync(f(name), text);

  beforeEach(() => {
    process.env.COGNITUNE_AGENT = "fake";
    root = mkdtempSync(join(tmpdir(), "cognitune-guidekey-"));
    g("init", "-q", "-b", "main");
    g("config", "user.email", "t@t");
    g("config", "user.name", "t");
    mkdirSync(join(root, "src"));
    edit("a.ts", "a1\na2\na3\na4\n");
    edit("b.ts", "b1\nb2\nb3\nb4\n");
    g("add", ".");
    g("commit", "-q", "-m", "first");
    store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
    project = store.openProject(root);
  });

  it("the same selection gives the same key; file order does not matter; another file does", () => {
    edit("a.ts", "a1\nA2\na3\na4\n");
    edit("b.ts", "b1\nB2\nb3\nb4\n");
    const diff = { base: "HEAD", head: "" };
    const k = guideKey(project, { files: [f("a.ts"), f("b.ts")], diff });
    expect(guideKey(project, { files: [f("b.ts"), f("a.ts"), f("a.ts")], diff })).toBe(k);
    expect(guideKey(project, { files: [f("a.ts")], diff })).not.toBe(k);
    expect(guideKey(project, { files: [f("a.ts"), f("b.ts")] })).not.toBe(k);
    expect(() => guideKey(project, { files: [], diff })).toThrow(/at least one file/);
    expect(() => guideKey(project, { files: ["/etc/passwd"], diff })).toThrow(/outside the project/);
  });

  it("uncommitted: an edit to a picked file changes the key, an edit elsewhere does not", () => {
    edit("a.ts", "a1\nA2\na3\na4\n");
    const req = { files: [f("a.ts")], diff: { base: "HEAD", head: "" } };
    const k = guideKey(project, req);
    edit("b.ts", "b1\nB2\nb3\nb4\n");
    expect(guideKey(project, req)).toBe(k);
    edit("a.ts", "a1\nA2\na3\nA4\n");
    expect(guideKey(project, req)).not.toBe(k);
  });

  it("staged and uncommitted are different selections", () => {
    edit("a.ts", "a1\nA2\na3\na4\n");
    g("add", ".");
    const staged = guideKey(project, { files: [f("a.ts")], diff: { base: "HEAD", head: "STAGED" } });
    expect(guideKey(project, { files: [f("a.ts")], diff: { base: "HEAD", head: "" } })).not.toBe(staged);
    edit("a.ts", "a1\nA2\na3\nA4\n");
    // The index did not change, so the staged key holds.
    expect(guideKey(project, { files: [f("a.ts")], diff: { base: "HEAD", head: "STAGED" } })).toBe(staged);
  });

  it("two commits: commit ids hold for good, a branch name follows the branch", () => {
    const first = out("rev-parse", "HEAD");
    edit("a.ts", "a1\nA2\na3\na4\n");
    g("commit", "-qam", "second");
    const second = out("rev-parse", "HEAD");
    const byId = guideKey(project, { files: [f("a.ts")], diff: { base: first, head: second } });
    const byName = guideKey(project, { files: [f("a.ts")], diff: { base: first, head: "main" } });
    expect(byName).toBe(byId);
    edit("a.ts", "a1\nA2\na3\nA4\n");
    g("commit", "-qam", "third");
    expect(guideKey(project, { files: [f("a.ts")], diff: { base: first, head: second } })).toBe(byId);
    expect(guideKey(project, { files: [f("a.ts")], diff: { base: first, head: "main" } })).not.toBe(byId);
  });

  it("a guide is saved under the key of the code the model was shown, not of a later edit", async () => {
    edit("a.ts", "a1\nA2\na3\na4\n");
    const req = { files: [f("a.ts")], diff: { base: "HEAD", head: "" } };
    const before = guideKey(project, req);
    const fake = new FakeAgent();
    // The file changes while the model is "thinking".
    const slow: Agent = { name: "slow", complete: async (r) => { edit("a.ts", "a1\nA2\na3\nA4\n"); return fake.complete(r); } };
    const guide = await new Learn(store, slow).guide(project, req);
    expect(guide.scope.key).toBe(before);
    expect(guideKey(project, req)).not.toBe(before);
    expect(findGuide(store, project, req).guide).toBeNull();
  });

  it("after an edit, find offers the older guide with only the notes whose line is unchanged", async () => {
    const learn = new Learn(store, new FakeAgent());
    const sel = { files: [f("a.ts")] };
    const made = await learn.guide(project, sel);
    expect(made.notes.map((n) => n.line)).toEqual([1, 2, 3]);
    expect(findGuide(store, project, sel).older).toBeUndefined();

    edit("a.ts", "a1\nchanged\na3\na4\n");
    const found = findGuide(store, project, sel);
    expect(found.guide).toBeNull();
    expect(found.older?.guide.id).toBe(made.id);
    expect(found.older?.guide.notes.map((n) => n.line)).toEqual([1, 3]);
    expect(found.older?.hidden).toBe(1);
    // The link from note 1 to the hidden note 2 is gone, and so is note 2 in the reading order.
    expect(found.older?.guide.notes[0].links).toEqual([]);
    expect(found.older?.guide.route).toEqual(made.route.filter((id) => id !== made.notes[1].id));

    // A diff with a ticked file that has no change: the guide covers only a.ts, and is still found.
    edit("a.ts", "a1\nA2\na3\na4\n");
    const dsel = { files: [f("a.ts"), f("b.ts")], diff: { base: "HEAD", head: "" } };
    const dmade = await learn.guide(project, dsel);
    expect(dmade.scope.files).toEqual([f("a.ts")]);
    edit("a.ts", "a1\nA2\na3\nA4\n");
    expect(findGuide(store, project, dsel).older?.guide.id).toBe(dmade.id);
    edit("a.ts", "a1\nchanged\na3\na4\n");

    // Another selection, or the same files with another From, is not "older code" of this one.
    expect(findGuide(store, project, { files: [f("b.ts")] }).older).toBeUndefined();
    expect(findGuide(store, project, { files: [f("a.ts"), f("b.ts")], diff: { base: "main", head: "" } }).older).toBeUndefined();
  });

  it("a pinned guide (a link from the Library) shows over part of its files, or its files after a commit", async () => {
    const learn = new Learn(store, new FakeAgent());
    edit("a.ts", "a1\nA2\na3\na4\n");
    edit("b.ts", "b1\nB2\nb3\n");
    g("add", ".");
    const staged = { base: "HEAD", head: "STAGED" };
    const made = await learn.guide(project, { files: [f("a.ts"), f("b.ts")], diff: staged });
    expect(made.scope.files.sort()).toEqual([f("a.ts"), f("b.ts")]);
    // Unpinned, only a.ts ticked is another selection: nothing to show.
    expect(findGuide(store, project, { files: [f("a.ts")], diff: staged }).older).toBeUndefined();
    // Pinned: the guide shows, with b.ts's notes hidden, and says it is not its own selection.
    const part = findGuide(store, project, { files: [f("a.ts")], diff: staged }, made.id);
    expect(part.older?.guide.id).toBe(made.id);
    expect(part.older?.pinned).toBe(true);
    expect(part.older?.guide.notes.every((n) => n.file === f("a.ts"))).toBe(true);
    expect(part.older?.hidden).toBe(made.notes.filter((n) => n.file === f("b.ts")).length);
    // Its exact selection, pinned: the guide itself, not "older".
    expect(findGuide(store, project, { files: [f("a.ts"), f("b.ts")], diff: staged }, made.id).guide?.id).toBe(made.id);
    // Committed: the staged diff is empty, the files themselves show the guide (notes found by their text).
    g("commit", "-qm", "staged work");
    const files = findGuide(store, project, { files: [f("a.ts"), f("b.ts")] }, made.id);
    expect(files.older?.guide.id).toBe(made.id);
    // Only a note on a removed line has nowhere to go in the file as it is now.
    expect(files.older?.hidden).toBe(made.notes.filter((n) => n.side === "old").length);
    expect(files.older?.guide.notes.length).toBeGreaterThan(0);
    // A file outside the guide, or another diff, does not take the pin.
    expect(findGuide(store, project, { files: [f("a.ts"), f("c.ts")] }, made.id).older).toBeUndefined();
    expect(findGuide(store, project, { files: [f("a.ts")], diff: { base: "main", head: "" } }, made.id).older).toBeUndefined();
  });

  it("a note whose line moved follows its text; Update asks the model only about changed files", async () => {
    const prompts: string[] = [];
    const fake = new FakeAgent();
    const recording: Agent = { name: "recording", complete: async (r) => { prompts.push(r.prompt); return fake.complete(r); } };
    const learn = new Learn(store, recording);
    const sel = { files: [f("a.ts"), f("b.ts")] };
    const made = await learn.guide(project, sel);
    const onA = made.notes.filter((n) => n.file === f("a.ts"));
    expect(onA.map((n) => n.line)).toEqual([1, 2, 3]);

    // A line added at the top of a.ts: its notes move down with their text.
    edit("a.ts", "top\na1\na2\na3\na4\n");
    const moved = findGuide(store, project, sel).older!;
    expect([moved.hidden, moved.guide.notes.filter((n) => n.file === f("a.ts")).map((n) => n.line)]).toEqual([0, [2, 3, 4]]);
    edit("a.ts", "a1\na2\na3\na4\n");

    // Only b.ts changes: Update sends only b.ts and keeps a.ts's notes as they were.
    edit("b.ts", "b1\nB2\nb3\nb4\n");
    prompts.length = 0;
    const updated = await learn.guide(project, { ...sel, update: made.id });
    const code = prompts[0].split("CODE:")[1];
    expect([code.includes("B2"), code.includes("a2")]).toEqual([true, false]);
    expect(prompts[0]).toContain("NOTES ALREADY ON THE OTHER FILES");
    expect(updated.notes.filter((n) => n.file === f("a.ts")).map((n) => [n.id, n.line])).toEqual(onA.map((n) => [n.id, n.line]));
    expect(updated.notes.some((n) => n.file === f("b.ts"))).toBe(true);
    expect(new Set(updated.notes.map((n) => n.id)).size).toBe(updated.notes.length);
    expect(store.get(project.id, "guides", made.id)).toBeUndefined();

    // Update with nothing changed: no model call, the notes stand.
    prompts.length = 0;
    const same = await learn.guide(project, { ...sel, update: updated.id });
    expect([prompts.length, same.notes.length]).toEqual([0, updated.notes.length]);

    // A guide saved before fingerprints existed is made again whole.
    const bare = { ...same, scope: { ...same.scope, fileHashes: undefined } };
    store.put(project.id, "guides", bare);
    edit("b.ts", "b1\nB2\nB3\nb4\n");
    prompts.length = 0;
    store.put(project.id, "lenses", { ...(await learn.guideLens(project, same.id)) });
    prompts.length = 0;
    const whole = await learn.guide(project, { ...sel, update: same.id });
    expect(prompts[0].split("CODE:")[1]).toContain("a2");
    // Made again whole, it still replaces the guide it updates, and the lens moves over.
    expect(store.get(project.id, "guides", same.id)).toBeUndefined();
    expect(store.list(project.id, "lenses").filter((l) => l.guideId).map((l) => l.guideId)).toEqual([whole.id]);

    // A model reply that places nothing in the changed file is an error, not a guide of kept notes only.
    edit("b.ts", "b1\nB2\nB3\nB4\n");
    const empty: Agent = { name: "empty", complete: async () => JSON.stringify({ title: "t", summary: "s", notes: [] }) };
    await expect(new Learn(store, empty).guide(project, { ...sel, update: whole.id })).rejects.toThrow();
  });

  it("guides sit on shelves; the linked lens is shelved with its guide; the list marks changed code", async () => {
    const prompts: string[] = [];
    const fake = new FakeAgent();
    const learn = new Learn(store, { name: "rec", complete: async (r) => { prompts.push(r.prompt); return fake.complete(r); } });
    const sel = { files: [f("a.ts")] };
    const g1 = await learn.guide(project, sel);
    const lens = await learn.guideLens(project, g1.id);

    // Organize the guides: the shelving model is told the guide's title, brief, files and main notes.
    prompts.length = 0;
    await learn.organize(project, "guides");
    const card = prompts[0];
    expect(card).toContain("kind: guide");
    expect(card).toContain(`title: ${g1.title}`);
    expect(card).toContain("brief: ");
    expect(card).toContain("main notes: Fake title 1");
    expect(card).toContain("files: src/a.ts");
    const shelf = store.get(project.id, "guides", g1.id)!.shelf;
    expect(shelf).toBeTruthy();
    // The lens moved with it, and Organize on lenses does not send it to the model.
    expect(store.get(project.id, "lenses", lens.id)!.shelf).toBe(shelf);
    store.put(project.id, "lenses", { ...store.get(project.id, "lenses", lens.id)!, shelf: undefined });
    prompts.length = 0;
    await learn.organize(project, "lenses");
    expect(prompts.join("\n")).not.toContain(lens.id);
    expect(() => learn.moveItem(project, "lenses", lens.id, null)).toThrow(/shelved with its guide/);
    store.put(project.id, "lenses", { ...store.get(project.id, "lenses", lens.id)!, shelf });

    // Make again: the new guide keeps the shelf, and the lens follows it.
    const g2 = await learn.guide(project, sel);
    expect(store.get(project.id, "guides", g2.id)!.shelf).toBe(shelf);
    expect([store.get(project.id, "lenses", lens.id)!.guideId, store.get(project.id, "lenses", lens.id)!.shelf]).toEqual([g2.id, shelf]);

    // The list says whether the code changed since.
    const api = createApi(store);
    const list = async () => (await (await api.request(`/projects/${project.id}/guides`)).json()) as { id: string; changed: boolean }[];
    expect((await list()).map((x) => [x.id, x.changed])).toEqual([[g2.id, false]]);
    edit("a.ts", "a1\nchanged\na3\na4\n");
    expect((await list()).map((x) => x.changed)).toEqual([true]);
    // Moving the guide by hand moves its lens, through the route too.
    const r = await api.request(`/projects/${project.id}/guides/${g2.id}/shelf`, { method: "PUT", body: JSON.stringify({ shelf: null }), headers: { "content-type": "application/json" } });
    expect(r.status).toBe(200);
    expect(store.get(project.id, "lenses", lens.id)!.shelf).toBeUndefined();
  });

  it("a ticked file with no notes still counts: the list does not mark the guide changed; a shelf quiz uses the guide", async () => {
    // b.ts is ticked but unchanged in the diff, so the guide has no notes on it.
    edit("a.ts", "a1\nA2\na3\na4\n");
    const learn = new Learn(store, new FakeAgent());
    const sel = { files: [f("a.ts"), f("b.ts")], diff: { base: "HEAD", head: "" } };
    const made = await learn.guide(project, sel);
    expect(made.scope.files).toEqual([f("a.ts")]);
    expect(made.scope.picked).toEqual([f("a.ts"), f("b.ts")]);
    const api = createApi(store);
    const list = (await (await api.request(`/projects/${project.id}/guides`)).json()) as { changed: boolean }[];
    expect(list.map((x) => x.changed)).toEqual([false]);
    // Opened again with the ticked files (what the guide's link sends), the same guide is found.
    expect(findGuide(store, project, sel).guide?.id).toBe(made.id);

    // A shelf that holds only this guide can be quizzed: its files are the guide's.
    await learn.organize(project, "guides");
    const shelf = store.get(project.id, "guides", made.id)!.shelf!;
    const quiz = await learn.quiz(project, { files: [], shelfId: shelf });
    expect(quiz.shelf).toBe(shelf);
  });

  it("a lens made while its guide moved lands on the guide's shelf now", async () => {
    const learn = new Learn(store, new FakeAgent());
    const g1 = await learn.guide(project, { files: [f("a.ts")] });
    await learn.organize(project, "guides");
    const shelf = store.get(project.id, "guides", g1.id)!.shelf!;
    // The job read the guide unshelved; the guide was shelved before the lens was saved.
    const lens = await learn.lens(project, { kind: "custom", question: "q", files: [f("a.ts")], guide: { ...g1, shelf: undefined } });
    expect(store.get(project.id, "lenses", lens.id)!.shelf).toBe(shelf);
  });

  it("ask on lines: the answer is a note under the last line, with a pointer it links to; the guide keeps its id", async () => {
    const learn = new Learn(store, new FakeAgent());
    const g = await learn.guide(project, { files: [f("a.ts")] });
    const after = await learn.guideAsk(project, g.id, { file: f("a.ts"), side: "new", from: 2, to: 3, question: "why two?" });
    expect(after.id).toBe(g.id);
    const asked = after.notes.filter((n) => n.asked);
    const answer = asked.find((n) => n.asked!.lines)!;
    expect([answer.line, answer.asked, answer.text, answer.anchor]).toEqual([3, { question: "why two?", lines: [2, 3] }, "Fake answer to: why two? See a.ts:2.", "a3"]);
    const pointer = asked.find((n) => !n.asked!.lines)!;
    expect([pointer.line, pointer.weight, pointer.asked]).toEqual([1, "minor", { question: "why two?" }]);
    expect(answer.links.map((l) => l.to)).toEqual([pointer.id, "n1"]);
    // Asked notes are not in the reading route, and the guide's own notes are unchanged.
    expect(after.route).toEqual(g.route);
    expect(store.get(project.id, "guides", g.id)!.notes).toHaveLength(g.notes.length + 2);
  });

  it("ask on a note: the answer joins its thread, at most 10; bad asks are refused", async () => {
    const learn = new Learn(store, new FakeAgent());
    const g = await learn.guide(project, { files: [f("a.ts")] });
    const after = await learn.guideAsk(project, g.id, { noteId: "n1", question: "what is a1?" });
    const n1 = after.notes.find((n) => n.id === "n1")!;
    expect(n1.thread!.map((r) => [r.question, r.answer])).toEqual([["what is a1?", "Fake answer to: what is a1? See a.ts:2."]]);
    expect(n1.thread![0].links!.length).toBeGreaterThan(0);
    for (let i = 1; i < 10; i++) await learn.guideAsk(project, g.id, { noteId: "n1", question: `q${i}` });
    await expect(learn.guideAsk(project, g.id, { noteId: "n1", question: "one more" })).rejects.toThrow(/10 questions/);
    await expect(learn.guideAsk(project, g.id, { noteId: "nope", question: "x" })).rejects.toThrow(/note not found/);
    await expect(learn.guideAsk(project, g.id, { file: f("a.ts"), from: 1, to: 81, question: "x" })).rejects.toThrow(/fewer lines/);
    await expect(learn.guideAsk(project, g.id, { file: f("b.ts"), from: 1, to: 1, question: "x" })).rejects.toThrow(/not in this guide/);
    await expect(learn.guideAsk(project, g.id, { file: f("a.ts"), from: 9, to: 9, question: "x" })).rejects.toThrow(/not in the guide's code/);
    await expect(learn.guideAsk(project, g.id, { file: f("a.ts"), from: 1, to: 1, question: " " })).rejects.toThrow(/ask a question/);
    edit("a.ts", "a1\nchanged\na3\na4\n");
    await expect(learn.guideAsk(project, g.id, { file: f("a.ts"), from: 1, to: 1, question: "x" })).rejects.toThrow(/update the guide first/);
  });

  it("asked notes and threads are kept by Make again and by Update after an edit", async () => {
    const learn = new Learn(store, new FakeAgent());
    const sel = { files: [f("a.ts")] };
    const g1 = await learn.guide(project, sel);
    await learn.guideAsk(project, g1.id, { file: f("a.ts"), from: 4, to: 4, question: "and a4?" });
    // Make again on the same code: the new guide has the asked notes.
    const g2 = await learn.guide(project, sel);
    expect(g2.notes.filter((n) => n.asked).map((n) => [n.line, n.asked!.question])).toEqual([[4, "and a4?"], [1, "and a4?"]]);
    await learn.guideAsk(project, g2.id, { noteId: "n1", question: "about a1" });
    await learn.guideAsk(project, g2.id, { noteId: "n3", question: "about a3" });
    // Three lines added on top: the guide's own notes land on the new lines 1-3, so the threads of n1 ("a1")
    // and n3 ("a3") have no note on their lines any more and become asked notes there.
    edit("a.ts", "x\ny\nz\na1\na2\na3\na4\n");
    const g3 = await learn.guide(project, { ...sel, update: g2.id });
    expect(store.get(project.id, "guides", g2.id)).toBeUndefined();
    const asked = g3.notes.filter((n) => n.asked).map((n) => [n.anchor, n.line, n.asked!.question, n.thread?.map((r) => r.question)]);
    // The threads first (in the old guide's note order), then the asked notes; each answer's pointer sat on "a1".
    expect(asked).toEqual([
      ["a1", 4, "about a1", ["about a1"]],
      ["a3", 6, "about a3", ["about a3"]],
      ["a4", 7, "and a4?", undefined],
      ["a1", 4, "and a4?", undefined],
      ["a1", 4, "about a1", undefined],
      ["a1", 4, "about a3", undefined],
    ]);
    // Links point only at notes that exist.
    const ids = new Set(g3.notes.map((n) => n.id));
    expect(g3.notes.every((n) => n.links.every((l) => ids.has(l.to)) && (n.thread ?? []).every((r) => (r.links ?? []).every((l) => ids.has(l.to))))).toBe(true);
    expect(new Set(g3.notes.map((n) => n.id)).size).toBe(g3.notes.length);
  });

  it("ask routes: start a job for lines or a note; unknown guide or note is a 404", async () => {
    const api = createApi(store);
    const learn = new Learn(store, new FakeAgent());
    const g = await learn.guide(project, { files: [f("a.ts")] });
    const post = (path: string, b: unknown) => api.request(`/projects/${project.id}${path}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } });
    expect((await post(`/guides/${g.id}/ask`, { file: f("a.ts"), from: 1, to: 2, question: "q" })).status).toBe(202);
    expect((await post(`/guides/${g.id}/notes/n1/ask`, { question: "q" })).status).toBe(202);
    expect((await post(`/guides/${g.id}/notes/zz/ask`, { question: "q" })).status).toBe(404);
    expect((await post(`/guides/nope/ask`, { file: f("a.ts"), from: 1, to: 2, question: "q" })).status).toBe(404);
    expect((await post(`/guides/${g.id}/ask`, { file: f("a.ts"), from: 1, to: 2 })).status).toBe(400);
  });

  it("files: an edit changes the key", () => {
    const k = guideKey(project, { files: [f("a.ts")] });
    expect(guideKey(project, { files: [f("a.ts")] })).toBe(k);
    edit("a.ts", "a1\nchanged\na3\na4\n");
    expect(guideKey(project, { files: [f("a.ts")] })).not.toBe(k);
  });

  it("a lens made from a guide is linked: one per guide, kept by a refresh, deleted with the guide only", async () => {
    const api = createApi(store);
    const call = (method: string, path: string, body?: unknown) =>
      api.request(`/projects/${project.id}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });
    const run = async (path: string, body: unknown = {}) => {
      const r = await call("POST", path, body);
      expect(r.status).toBe(202);
      const { id } = await r.json();
      for (let i = 0; i < 200; i++) {
        const j = await (await api.request(`/jobs/${id}`)).json();
        if (j.status !== "running") return j;
        await new Promise((res) => setTimeout(res, 15));
      }
      throw new Error("job did not finish");
    };
    edit("a.ts", "a1\nA2\na3\na4\n");
    const sel = { files: [f("a.ts")], diff: { base: "HEAD", head: "" } };
    const guide = (await run("/guides", { ...sel, steer: "errors first", depth: "thorough" })).resultId as string;
    const made = await run(`/guides/${guide}/lens`);
    expect(made.status).toBe("done");
    const lens = store.get(project.id, "lenses", made.resultId)!;
    expect([lens.guideId, lens.files, lens.diff?.base, lens.steer, lens.depth]).toEqual([guide, [f("a.ts")], "HEAD", "errors first", "deep"]);
    const find = async () => (await (await call("POST", "/guides/find", sel)).json()).guide;
    expect((await find()).lensId).toBe(lens.id);
    expect((await (await call("GET", `/guides/${guide}`)).json()).lensId).toBe(lens.id);

    // Asked again: the same lens, not a second one.
    expect((await run(`/guides/${guide}/lens`)).resultId).toBe(lens.id);
    expect(store.list(project.id, "lenses").filter((l) => l.guideId === guide).length).toBe(1);

    // A refresh makes a new lens id; the guide follows it.
    const refreshed = (await run(`/lenses/${lens.id}/refresh`)).resultId as string;
    expect(refreshed).not.toBe(lens.id);
    expect((await find()).lensId).toBe(refreshed);

    // Deleting the lens alone keeps the guide, unlinked; a new lens can be made.
    await call("DELETE", `/lenses/${refreshed}`);
    const kept = await find();
    expect([kept.id, kept.lensId]).toEqual([guide, undefined]);
    const again = (await run(`/guides/${guide}/lens`)).resultId as string;

    // "Make again" replaces the guide, and the lens moves over to the new one.
    const remade = (await run("/guides", sel)).resultId as string;
    expect(store.get(project.id, "lenses", again)?.guideId).toBe(remade);
    expect((await find()).lensId).toBe(again);

    // Deleting the guide deletes every lens made from it (two jobs started together can leave two).
    const one = again;
    const two = store.put(project.id, "lenses", { ...store.get(project.id, "lenses", one)!, id: "secondlens" });
    await call("DELETE", `/guides/${remade}`);
    expect([store.get(project.id, "lenses", one), store.get(project.id, "lenses", two.id)]).toEqual([undefined, undefined]);
    expect((await call("POST", `/guides/${remade}/lens`, {})).status).toBe(404);
  });

  it("routes: find misses, make runs a job, find hits, make again replaces, delete removes", async () => {
    const api = createApi(store);
    const send = (path: string, body: unknown) =>
      api.request(`/projects/${project.id}${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    const run = async (body: unknown) => {
      const r = await send("/guides", body);
      expect(r.status).toBe(202);
      const { id } = await r.json();
      for (let i = 0; i < 200; i++) {
        const j = await (await api.request(`/jobs/${id}`)).json();
        if (j.status !== "running") return j;
        await new Promise((res) => setTimeout(res, 15));
      }
      throw new Error("job did not finish");
    };
    edit("a.ts", "a1\nA2\na3\na4\n");
    const body = { files: [f("a.ts")], diff: { base: "HEAD", head: "" } };

    const miss = await (await send("/guides/find", body)).json();
    expect(miss.guide).toBeNull();
    expect(miss.key).toBe(guideKey(project, body));

    const job = await run({ ...body, steer: "  focus on errors  ", depth: "thorough" });
    expect([job.status, job.kind]).toEqual(["done", "guide"]);
    const made = store.get(project.id, "guides", job.resultId);
    expect([made?.steer, made?.depth]).toEqual(["focus on errors", "thorough"]);
    const hit = await (await send("/guides/find", body)).json();
    expect(hit.guide.id).toBe(job.resultId);
    expect(hit.guide.scope.key).toBe(miss.key);

    const again = await run(body);
    const list = await (await api.request(`/projects/${project.id}/guides`)).json();
    expect(list.map((x: { id: string }) => x.id)).toEqual([again.resultId]);
    expect(findGuide(store, project, body).guide?.id).toBe(again.resultId);

    edit("a.ts", "a1\nA2\na3\nA4\n");
    expect((await (await send("/guides/find", body)).json()).guide).toBeNull();

    // A guide file saved before notes had a weight is listed in today's shape.
    const { writeFileSync: write } = await import("node:fs");
    const oldShape = { ...hit.guide, id: "oldshape1", scope: { ...hit.guide.scope, key: "old-key" }, order: undefined,
      notes: hit.guide.notes.map(({ title: _t, weight: _w, flags: _f, ...n }: Record<string, unknown>) => ({ ...n, kind: "watch" })) };
    write(join(store.home, "projects", project.id, "guides", "oldshape1.json"), JSON.stringify(oldShape));
    const listed = (await (await api.request(`/projects/${project.id}/guides/oldshape1`)).json());
    expect(listed.notes.every((n: { weight: string; title: string; flags: string[] }) => n.weight === "attention" && n.title && Array.isArray(n.flags))).toBe(true);
    expect(listed.order.length).toBeGreaterThan(0);
    await api.request(`/projects/${project.id}/guides/oldshape1`, { method: "DELETE" });

    // Two runs for one selection, started together: one guide is left.
    const [one, two] = await Promise.all([run(body), run(body)]);
    // The file was edited above, so these two share a new key; the guide for the old code stays.
    const newKey = guideKey(project, body);
    const left = (await (await api.request(`/projects/${project.id}/guides`)).json())
      .filter((x: { scope: { key: string } }) => x.scope.key === newKey).map((x: { id: string }) => x.id);
    expect(left.length).toBe(1);
    expect([one.resultId, two.resultId]).toContain(left[0]);

    // Bad input is a 400, never a 500 or a guide of the wrong kind.
    const raw = (text: string) => api.request(`/projects/${project.id}/guides/find`, { method: "POST", body: text, headers: { "content-type": "application/json" } });
    expect((await raw("null")).status).toBe(400);
    expect((await send("/guides/find", { files: [f("a.ts")], diff: { head: "STAGED" } })).status).toBe(400);
    expect((await send("/guides/find", { files: [f("a.ts")], diff: { base: "HEAD", head: 7 } })).status).toBe(400);
    expect((await send("/guides", { files: [f("a.ts")], diff: { base: "nope", head: "" } })).status).toBe(400);
    const plain = store.openProject(mkdtempSync(join(tmpdir(), "cognitune-plain-")));
    writeFileSync(join(plain.root, "x.ts"), "x\n");
    const notRepo = await api.request(`/projects/${plain.id}/guides/find`, { method: "POST", body: JSON.stringify({ files: [join(plain.root, "x.ts")], diff: { base: "HEAD", head: "" } }), headers: { "content-type": "application/json" } });
    expect(notRepo.status).toBe(400);

    expect((await send("/guides/find", { files: [] })).status).toBe(400);
    expect((await send("/guides", { files: "nope" })).status).toBe(400);
    expect((await api.request(`/projects/${project.id}/guides/${again.resultId}`, { method: "DELETE" })).status).toBe(200);
    expect((await (await api.request(`/projects/${project.id}/guides`)).json()).map((x: { id: string }) => x.id)).not.toContain(again.resultId);
  });
});
