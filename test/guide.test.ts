import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Agent } from "../src/core/agent/index.js";
import { FakeAgent } from "../src/core/agent/fake.js";
import { numberedPatch, patchLineText, patchRows, placeNotes } from "../src/core/guide.js";
import { GUIDE_MAX_CHANGED_LINES, Learn } from "../src/core/services.js";
import { Store } from "../src/core/store.js";
import type { Project } from "../src/core/types.js";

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
  };
  const note = (x: Record<string, unknown>) => ({ file: "a.ts", kind: "what", text: "A note.", ...x });

  it("keeps a note on a real line with the line's text as its anchor", () => {
    const { notes } = placeNotes([note({ id: "n1", side: "new", line: 2, kind: "why" }), note({ id: "n2", file: "b.ts", line: 1 })], undefined, o);
    expect(notes.map((n) => [n.id, n.file, n.side, n.line, n.anchor, n.kind])).toEqual([
      ["n1", "/p/a.ts", "new", 2, "TWO", "why"],
      ["n2", "/p/b.ts", "new", 1, "b one", "what"],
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

  it("the first note on a line wins, ids stay unique, a bad kind becomes what", () => {
    const { notes } = placeNotes([
      note({ id: "n1", side: "new", line: 1, kind: "shout" }),
      note({ id: "n9", side: "new", line: 1 }),
      note({ id: "n1", side: "new", line: 3 }),
      note({ side: "new", line: 4 }),
    ], undefined, o);
    expect(notes.map((n) => [n.id, n.line, n.kind])).toEqual([["n1", 1, "what"], ["n1-3", 3, "what"], ["n4", 4, "what"]]);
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
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file], diff }, "key-1");
    expect(guide.scope).toEqual({ kind: "diff", diff, files: [file], key: "key-1" });
    expect(guide.notes.length).toBe(3);
    // Rows in order: line 1 (context), old line 2 (deleted), new line 2 (added).
    expect(guide.notes.map((n) => [n.side, n.line, n.anchor])).toEqual([
      ["new", 1, "export function add(a: number) {"],
      ["old", 2, "const total = a + 2;"],
      ["new", 2, "const total = a + 3;"],
    ]);
    expect(guide.notes[0].links).toEqual([{ to: "n2", label: "Read this next" }]);
    expect(guide.route).toEqual(["n1", "n2", "n3"]);
    expect(store.list(project.id, "guides").map((x) => x.id)).toEqual([guide.id]);
  });

  it("makes a guide for plain files: every note on the new side", async () => {
    const file = join(root, "src", "add.ts");
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file] }, "key-2");
    expect(guide.scope).toEqual({ kind: "files", files: [file], key: "key-2" });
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
        notes: [1, 2, 3].map((i) => ({ id: `n${i}`, file: "src/add.ts", side: "new", line: 900 + i, kind: "what", text: "Nowhere." })),
      }) + "\n```",
    };
    await expect(new Learn(store, lost).guide(project, { files: [join(root, "src", "add.ts")], diff: { base: "HEAD", head: "" } }, "k"))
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
        return "```json\n" + JSON.stringify({ title: "t", summary: "s", notes: [1, 2, 3].map((i) => ({ id: `n${i}`, file: "src/add.ts", line: 900 + i, kind: "what", text: "Nowhere." })) }) + "\n```";
      },
    };
    const learn = new Learn(store, lost);
    const req = { files: [join(root, "src", "add.ts")], diff: { base: "HEAD", head: "" } };
    await expect(learn.guide(project, req, "k")).rejects.toThrow(/did not match/);
    const before = calls;
    await expect(learn.guide(project, req, "k")).rejects.toThrow(/did not match/);
    expect(calls).toBeGreaterThan(before);
  });

  it("code that holds the bundle's own cut marker is not refused as too big", async () => {
    const file = join(root, "src", "marker.ts");
    writeFileSync(file, "const a = 1;\nconst note = \"(Not included, too large for one prompt: x)\";\nconst b = 2;\n");
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file] }, "k");
    expect(guide.notes.length).toBe(3);
  });

  it("an untracked file has no empty last row, and a final newline is not a line", async () => {
    const file = join(root, "src", "fresh.ts");
    writeFileSync(file, "one\ntwo\nthree\n");
    const learn = new Learn(store, new FakeAgent());
    const guide = await learn.guide(project, { files: [file], diff: { base: "HEAD", head: "" } }, "k");
    expect(guide.notes.map((n) => [n.line, n.anchor])).toEqual([[1, "one"], [2, "two"], [3, "three"]]);
    const stray: Agent = {
      name: "stray",
      complete: async () => "```json\n" + JSON.stringify({ title: "t", summary: "s", notes: [1, 2, 3, 4].map((i) => ({ id: `n${i}`, file: "src/fresh.ts", line: i, kind: "what", text: "A note." })) }) + "\n```",
    };
    // Line 4 is the empty string after the final newline: no note can sit there, in either scope.
    expect((await new Learn(store, stray).guide(project, { files: [file], diff: { base: "HEAD", head: "" } }, "k")).notes.map((n) => n.line)).toEqual([1, 2, 3]);
    expect((await new Learn(store, stray).guide(project, { files: [file] }, "k")).notes.map((n) => n.line)).toEqual([1, 2, 3]);
  });

  it("refuses a selection with fewer than 3 lines, or only binary files, before any model call", async () => {
    let calls = 0;
    const counting: Agent = { name: "counting", complete: async () => { calls++; return "{}"; } };
    const learn = new Learn(store, counting);
    const tiny = join(root, "src", "tiny.ts");
    writeFileSync(tiny, "only\n");
    const bin = join(root, "src", "blob.bin");
    writeFileSync(bin, Buffer.from([1, 0, 2, 0, 3]));
    await expect(learn.guide(project, { files: [tiny] }, "k")).rejects.toThrow(/too small/);
    await expect(learn.guide(project, { files: [tiny], diff: { base: "HEAD", head: "" } }, "k")).rejects.toThrow(/too small/);
    await expect(learn.guide(project, { files: [bin] }, "k")).rejects.toThrow(/no text to explain/);
    await expect(learn.guide(project, { files: [bin], diff: { base: "HEAD", head: "" } }, "k")).rejects.toThrow(/no text changes/);
    expect(calls).toBe(0);
  });

  it("refuses a selection that is too big, or has no text changes, before any model call", async () => {
    let calls = 0;
    const counting: Agent = { name: "counting", complete: async () => { calls++; return "{}"; } };
    const learn = new Learn(store, counting);
    const big = join(root, "src", "big.ts");
    writeFileSync(big, Array.from({ length: GUIDE_MAX_CHANGED_LINES + 5 }, (_, i) => `line ${i}`).join("\n") + "\n");
    await expect(learn.guide(project, { files: [big], diff: { base: "HEAD", head: "" } }, "k")).rejects.toThrow(/at most 2000/);
    await expect(learn.guide(project, { files: [join(root, "src", "add.ts")], diff: { base: "HEAD", head: "" } }, "k")).rejects.toThrow(/no text changes/);
    await expect(learn.guide(project, { files: [] }, "k")).rejects.toThrow(/at least one file/);
    expect(calls).toBe(0);
  });
});
