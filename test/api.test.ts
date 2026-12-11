import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";
import { scoreOf } from "../src/core/clean.js";
import { applyHoles, cleanHoles } from "../src/core/practice.js";
import { parseJson } from "../src/core/model.js";

process.env.COGNITUNE_AGENT = "fake";

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "cognitune-repo-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir, stdio: "ignore" });
  g("init", "-q", "-b", "main");
  g("config", "user.email", "t@t");
  g("config", "user.name", "t");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "add.py"), "def add(a, b):\n    total = a + b\n    return total\n");
  writeFileSync(join(dir, ".gitignore"), "ignored/\n");
  mkdirSync(join(dir, "ignored"));
  writeFileSync(join(dir, "ignored", "x.txt"), "x");
  g("add", ".");
  g("commit", "-q", "-m", "first");
  return dir;
}

async function waitJob(api: ReturnType<typeof createApi>, id: string) {
  for (let i = 0; i < 100; i++) {
    const j = await (await api.request(`/jobs/${id}`)).json();
    if (j.status !== "running") return j;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("job did not finish");
}

describe("api", () => {
  let api: ReturnType<typeof createApi>;
  let root: string;
  let pid: string;
  let home: string;
  const file = () => join(root, "src", "add.py");
  const post = (path: string, body: unknown, method = "POST") =>
    api.request(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

  beforeEach(async () => {
    home = mkdtempSync(join(tmpdir(), "cognitune-home-"));
    api = createApi(new Store(home));
    root = repo();
    pid = (await (await post("/projects", { root })).json()).id;
  });

  it("refuses a POST that is not JSON, as a page on another site would send it", async () => {
    const other = repo();
    const count = async () => (await (await api.request("/projects")).json()).length;
    const before = await count();
    for (const type of ["text/plain", "application/x-www-form-urlencoded", undefined]) {
      const r = await api.request("/projects", { method: "POST", body: JSON.stringify({ root: other }), headers: type ? { "content-type": type } : {} });
      expect(r.status).toBe(415);
    }
    expect(await count()).toBe(before);
    expect((await post("/projects", { root: other })).status).toBe(200);
    expect(await count()).toBe(before + 1);
  });

  it("takes the status from the error, with one wording for a missing item", async () => {
    for (const [path, noun] of [["walks", "walkthrough"], ["hunts", "bug hunt"], ["guides", "guide"], ["quizzes", "quiz"], ["cards", "card"]]) {
      const r = await api.request(`/projects/${pid}/${path}/nope`);
      expect([r.status, (await r.json()).error]).toEqual([404, `${noun} not found`]);
    }
    const r = await post(`/projects/${pid}/guides/refine`, { files: [file()], steer: " " });
    expect([r.status, (await r.json()).error]).toEqual([400, "write a steer first: it says what the files are picked for"]);
  });

  it("lists what was made for a file, newest first", async () => {
    await post(`/projects/${pid}/notes`, { file: file(), line: 2, text: "older note" });
    await new Promise((r) => setTimeout(r, 5)); // distinct timestamps, so the order is not a tie
    await post(`/projects/${pid}/notes`, { file: file(), text: "newer note" });
    await post(`/projects/${pid}/notes`, { text: "a note on no file" });
    const r = await (await api.request(`/projects/${pid}/related?file=${encodeURIComponent(file())}`)).json();
    expect(r.map((x: { kind: string; title: string; note?: string }) => [x.kind, x.title, x.note])).toEqual([["note", "newer note", undefined], ["note", "older note", "line 2"]]);
  });

  it("lists files with .gitignore applied", async () => {
    const tree = await (await api.request(`/projects/${pid}/tree`)).json();
    const names = JSON.stringify(tree);
    expect(names).toContain("add.py");
    expect(names).not.toContain("x.txt");
  });

  it("refuses files outside the project", async () => {
    const r = await api.request(`/projects/${pid}/file?path=/etc/passwd`);
    expect(r.status).toBe(400);
  });

  it("reads a context folder added to the project", async () => {
    const ctx = mkdtempSync(join(tmpdir(), "cognitune-ctx-"));
    writeFileSync(join(ctx, "notes.md"), "# notes");
    expect((await post(`/projects/${pid}`, { contexts: [ctx] }, "PATCH")).status).toBe(200);
    const f = await (await api.request(`/projects/${pid}/file?path=${encodeURIComponent(join(ctx, "notes.md"))}`)).json();
    expect(f.text).toBe("# notes");
  });

  it("shows working-tree changes, untracked files included", async () => {
    writeFileSync(file(), "def add(a, b):\n    return a + b\n");
    writeFileSync(join(root, "new.py"), "x = 1\n");
    const diff = await (await api.request(`/projects/${pid}/diff?base=HEAD`)).json();
    const byName = Object.fromEntries(diff.map((d: { path: string; status: string }) => [d.path.split("/").pop(), d.status]));
    expect(byName).toEqual({ "add.py": "modified", "new.py": "added" });
  });

  it("one file with every line as context (the whole-file view)", async () => {
    const long = Array.from({ length: 30 }, (_, i) => `x${i} = ${i}`);
    writeFileSync(file(), long.join("\n") + "\n");
    execFileSync("git", ["commit", "-qam", "long"], { cwd: root });
    writeFileSync(file(), long.map((l, i) => (i === 15 ? "x15 = 99" : l)).join("\n") + "\n");
    writeFileSync(join(root, "new.py"), "y = 1\n");
    const q = async (extra: string) => (await api.request(`/projects/${pid}/diff?base=HEAD&path=${encodeURIComponent(file())}${extra}`)).json();
    const [short] = await q("");
    const [full] = await q("&full=1");
    expect((await q("")).length).toBe(1);
    expect(short.patch).not.toContain(" x0 = 0");
    expect(full.patch).toContain(" x0 = 0");
    expect(full.patch).toContain(" x29 = 29");
    expect(full.additions).toBe(1);
  });

  it("a renamed file with an edit shows only the edit, not a whole new file", async () => {
    const ren = mkdtempSync(join(tmpdir(), "cognitune-ren-"));
    execFileSync("git", ["init", "-q"], { cwd: ren });
    const lines = Array.from({ length: 12 }, (_, i) => `x${i} = ${i}`);
    mkdirSync(join(ren, "src"));
    writeFileSync(join(ren, "src", "old.py"), lines.join("\n") + "\n");
    execFileSync("git", ["add", "."], { cwd: ren });
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: ren });
    execFileSync("git", ["mv", "src/old.py", "src/new.py"], { cwd: ren });
    writeFileSync(join(ren, "src", "new.py"), lines.map((l, i) => (i === 5 ? "x5 = 99" : l)).join("\n") + "\n");
    const id = (await (await post("/projects", { root: ren })).json()).id;
    const diff = await (await api.request(`/projects/${id}/diff?base=HEAD`)).json();
    expect(diff.length).toBe(1);
    const [d] = diff;
    expect([d.path, d.status, d.additions, d.deletions]).toEqual([join(ren, "src", "new.py"), "renamed", 1, 1]);
    expect(d.patch).toContain("rename from src/old.py");
    expect(d.patch).toContain("-x5 = 5");
    expect(d.patch).toContain("+x5 = 99");
    expect(d.patch).not.toContain("+x0 = 0");
  });

  it("a repo with no commits shows every file as added", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "cognitune-new-"));
    execFileSync("git", ["init", "-q"], { cwd: fresh });
    writeFileSync(join(fresh, "a.py"), "x = 1\n");
    const id = (await (await post("/projects", { root: fresh })).json()).id;
    const r = await api.request(`/projects/${id}/diff?base=HEAD`);
    expect(r.status).toBe(200);
    expect((await r.json()).map((d: { status: string }) => d.status)).toEqual(["added"]);
    expect((await api.request(`/projects/${id}/diff?base=nope`)).status).toBe(400);
  });

  it("finds git repos inside a folder that is not one, and diffs each", async () => {
    const ws = mkdtempSync(join(tmpdir(), "cognitune-ws-"));
    mkdirSync(join(ws, "team"));
    execFileSync("git", ["clone", "-q", root, join(ws, "team", "app")]);
    mkdirSync(join(ws, "node_modules", "dep"), { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: join(ws, "node_modules", "dep") });
    writeFileSync(join(ws, "team", "app", "src", "add.py"), "def add(a, b):\n    return 0\n");
    const id = (await (await post("/projects", { root: ws })).json()).id;
    const repos = await (await api.request(`/projects/${id}/repos`)).json();
    expect(repos.map((r: { name: string }) => r.name)).toEqual(["team/app"]);
    const repo = encodeURIComponent(repos[0].path);
    const diff = await (await api.request(`/projects/${id}/diff?base=HEAD&repo=${repo}`)).json();
    expect(diff.map((d: { path: string }) => d.path)).toEqual([join(ws, "team", "app", "src", "add.py")]);
    expect((await api.request(`/projects/${id}/diff?base=HEAD&repo=${encodeURIComponent("/etc")}`)).status).toBe(400);
  });

  it("makes a lens, keeps it, and maps file paths back", async () => {
    const job = await (await post(`/projects/${pid}/lenses`, { files: [file()], kind: "flow" })).json();
    const done = await waitJob(api, job.id);
    expect(done.status).toBe("done");
    const lens = await (await api.request(`/projects/${pid}/lenses/${done.resultId}`)).json();
    expect(lens.kind).toBe("flow");
    expect(lens.deepDives[0].file).toBe(file());
    expect(existsSync(join(home, "projects", pid, "lenses", `${lens.id}.json`))).toBe(true);
  });

  it("quiz -> grade -> progress: understood, then stale after the file changes", async () => {
    const qj = await waitJob(api, (await (await post(`/projects/${pid}/quizzes`, { files: [file()], count: 2 })).json()).id);
    const quiz = await (await api.request(`/projects/${pid}/quizzes/${qj.resultId}`)).json();
    expect(quiz.questions).toHaveLength(2);
    const answers = quiz.questions.map((q: { id: string }) => ({ qid: q.id, answer: "a long enough answer to be right", sure: true }));
    const gj = await waitJob(api, (await (await post(`/projects/${pid}/quizzes/${quiz.id}/attempts`, { answers })).json()).id);
    const graded = await (await api.request(`/projects/${pid}/quizzes/${gj.resultId}`)).json();
    expect(graded.attempts[0].score).toBe(1);
    let prog = await (await api.request(`/projects/${pid}/progress`)).json();
    expect(prog[0].level).toBe("understood");
    writeFileSync(file(), "def add(a, b):\n    return b + a\n");
    prog = await (await api.request(`/projects/${pid}/progress`)).json();
    expect(prog[0].level).toBe("stale");
  });

  it("empty answers are wrong whatever the model says", async () => {
    const qj = await waitJob(api, (await (await post(`/projects/${pid}/quizzes`, { files: [file()], count: 1 })).json()).id);
    const gj = await waitJob(api, (await (await post(`/projects/${pid}/quizzes/${qj.resultId}/attempts`, { answers: [] })).json()).id);
    const q = await (await api.request(`/projects/${pid}/quizzes/${gj.resultId}`)).json();
    expect(q.attempts[0].grades[0].verdict).toBe("wrong");
  });

  it("practice: holes, save attempt, review; the repo is not written", async () => {
    const before = readFileSync(file(), "utf8");
    const pj = await waitJob(api, (await (await post(`/projects/${pid}/practice`, { file: file(), level: 1 })).json()).id);
    const p = await (await api.request(`/projects/${pid}/practice/${pj.resultId}`)).json();
    // The whole body was cut, so the marker gets "pass" to stay valid Python.
    expect(p.holed).toBe("def add(a, b):\n    pass  # HOLE 1: Do the main step.\n");
    expect(p.files).toHaveLength(1);
    expect(p.concept).toBe("Fake concept.");
    await post(`/projects/${pid}/practice/${p.id}/attempt`, { text: "def add(a, b):\n    return a + b\n" }, "PUT");
    const rj = await waitJob(api, (await (await post(`/projects/${pid}/practice/${p.id}/review`, {})).json()).id);
    const reviewed = await (await api.request(`/projects/${pid}/practice/${rj.resultId}`)).json();
    expect(reviewed.attempt).toContain("return a + b");
    expect(reviewed.review.holes[0].verdict).toBe("partial");
    expect(readFileSync(file(), "utf8")).toBe(before);
  });

  it("practice: several files, holes tagged by file, context read only, per-file saves", async () => {
    const use = join(root, "src", "use.py");
    writeFileSync(use, "from add import add\n\ndef twice(a):\n    x = add(a, a)\n    return x\n");
    const notes = join(root, "notes.md");
    writeFileSync(notes, "# notes\n");
    const pj = await waitJob(api, (await (await post(`/projects/${pid}/practice`, { files: [file(), use, notes], level: 1, concept: "adding" })).json()).id);
    const p = await (await api.request(`/projects/${pid}/practice/${pj.resultId}`)).json();
    expect(p.concept).toBe("adding");
    expect(p.files.map((f: { path: string }) => f.path)).toEqual([file(), use, notes]);
    expect(p.holes.map((h: { id: number; file: string }) => [h.id, h.file])).toEqual([[1, file()]]);
    // Files with no hole keep their text: they are context.
    expect(p.files[2].holed).toBe("# notes\n");
    await post(`/projects/${pid}/practice/${p.id}/attempt`, { file: file(), text: "def add(a, b):\n    return a + b\n" }, "PUT");
    const again = await (await api.request(`/projects/${pid}/practice/${p.id}`)).json();
    expect(again.files[0].attempt).toContain("return a + b");
    expect(again.files[1].attempt).toBe(again.files[1].holed);
  });

  it("practice refuses a set of only data or text files", async () => {
    const notes = join(root, "notes.md");
    writeFileSync(notes, "# notes\n");
    const res = await post(`/projects/${pid}/practice`, { files: [notes], level: 1 });
    const j = await res.json();
    const done = j.id ? await waitJob(api, j.id).catch((e: Error) => ({ error: e.message })) : j;
    expect(JSON.stringify(done)).toMatch(/at least one file with logic/);
  });

  it("archive moves, never erases", async () => {
    const lj = await waitJob(api, (await (await post(`/projects/${pid}/lenses`, { files: [file()], kind: "explain" })).json()).id);
    await api.request(`/projects/${pid}/lenses/${lj.resultId}`, { method: "DELETE" });
    expect((await api.request(`/projects/${pid}/lenses/${lj.resultId}`)).status).toBe(404);
    expect(existsSync(join(home, "projects", pid, "archive", "lenses", `${lj.resultId}.json`))).toBe(true);
  });
});

describe("helpers", () => {
  it("parseJson takes the last json fence, or the outer braces", () => {
    expect(parseJson('x ```json\n{"a":1}\n``` y ```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(parseJson('sure: {"a": {"b": 3}} done')).toEqual({ a: { b: 3 } });
    expect(() => parseJson("no json")).toThrow();
  });

  it("cleanHoles drops overlaps and out-of-range holes, numbers in order", () => {
    const holes = cleanHoles(
      [
        { startLine: 5, endLine: 6, intent: "b" },
        { startLine: 1, endLine: 2, intent: "a" },
        { startLine: 2, endLine: 3, intent: "overlap" },
        { startLine: 9, endLine: 20, intent: "too far" },
      ],
      10,
    );
    expect(holes.map((h) => [h.id, h.intent])).toEqual([[1, "a"], [2, "b"]]);
  });

  it("cleanHoles drops holes made of braces, comments and imports", () => {
    const lines = ["import x from 'y';", "// note", "}", "if (a) {", "  return b + 1;", "}"];
    const holes = cleanHoles(
      [
        { startLine: 1, endLine: 3, intent: "trivial" },
        { startLine: 4, endLine: 5, intent: "real" },
      ],
      lines.length,
      lines,
    );
    expect(holes.map((h) => h.intent)).toEqual(["real"]);
  });

  it("applyHoles adds pass only when a Python block would be left empty", () => {
    const src = "def f(x):\n    y = x + 1\n    z = y * 2\n    return z\n";
    const hole = (startLine: number, endLine: number) => [{ id: 1, startLine, endLine, intent: "i", hints: [] }];
    expect(applyHoles(src, hole(2, 3), "python")).toBe("def f(x):\n    # HOLE 1: i\n    return z\n");
    expect(applyHoles(src, hole(2, 4), "python")).toBe("def f(x):\n    pass  # HOLE 1: i\n");
  });

  it("applyHoles keeps indent and uses the language's comment", () => {
    const out = applyHoles("a\n  b\n  c\nd", [{ id: 1, startLine: 2, endLine: 3, intent: "x", hints: [] }], "typescript");
    expect(out).toBe("a\n  // HOLE 1: x\nd");
    expect(applyHoles("<p>\n</p>", [{ id: 1, startLine: 1, endLine: 1, intent: "y", hints: [] }], "html")).toBe("<!-- HOLE 1: y -->\n</p>");
  });

  it("scoreOf counts partial as half", () => {
    expect(scoreOf([
      { qid: "q1", verdict: "right", feedback: "", modelAnswer: "" },
      { qid: "q2", verdict: "partial", feedback: "", modelAnswer: "" },
    ])).toBe(0.75);
  });
});
