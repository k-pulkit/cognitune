import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Agent } from "../src/core/agent/index.js";
import { FakeAgent } from "../src/core/agent/fake.js";
import { numberedPatch, patchLineText, patchRows, placeNotes } from "../src/core/guide.js";
import { findGuide, GUIDE_MAX_CHANGED_LINES, guideKey, Learn } from "../src/core/services.js";
import { createApi } from "../src/server/app.js";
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
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file], diff });
    expect(guide.scope).toEqual({ kind: "diff", diff, files: [file], key: guideKey(project, { files: [file], diff }) });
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
    const guide = await new Learn(store, new FakeAgent()).guide(project, { files: [file] });
    expect(guide.scope).toEqual({ kind: "files", files: [file], key: guideKey(project, { files: [file] }) });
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
        return "```json\n" + JSON.stringify({ title: "t", summary: "s", notes: [1, 2, 3].map((i) => ({ id: `n${i}`, file: "src/add.ts", line: 900 + i, kind: "what", text: "Nowhere." })) }) + "\n```";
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
      complete: async () => "```json\n" + JSON.stringify({ title: "t", summary: "s", notes: [1, 2, 3, 4].map((i) => ({ id: `n${i}`, file: "src/fresh.ts", line: i, kind: "what", text: "A note." })) }) + "\n```",
    };
    // Line 4 is the empty string after the final newline: no note can sit there, in either scope.
    expect((await new Learn(store, stray).guide(project, { files: [file], diff: { base: "HEAD", head: "" } })).notes.map((n) => n.line)).toEqual([1, 2, 3]);
    expect((await new Learn(store, stray).guide(project, { files: [file] })).notes.map((n) => n.line)).toEqual([1, 2, 3]);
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

  it("files: an edit changes the key", () => {
    const k = guideKey(project, { files: [f("a.ts")] });
    expect(guideKey(project, { files: [f("a.ts")] })).toBe(k);
    edit("a.ts", "a1\nchanged\na3\na4\n");
    expect(guideKey(project, { files: [f("a.ts")] })).not.toBe(k);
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

    const job = await run(body);
    expect([job.status, job.kind]).toEqual(["done", "guide"]);
    const hit = await (await send("/guides/find", body)).json();
    expect(hit.guide.id).toBe(job.resultId);
    expect(hit.guide.scope.key).toBe(miss.key);

    const again = await run(body);
    const list = await (await api.request(`/projects/${project.id}/guides`)).json();
    expect(list.map((x: { id: string }) => x.id)).toEqual([again.resultId]);
    expect(findGuide(store, project, body).guide?.id).toBe(again.resultId);

    edit("a.ts", "a1\nA2\na3\nA4\n");
    expect((await (await send("/guides/find", body)).json()).guide).toBeNull();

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
