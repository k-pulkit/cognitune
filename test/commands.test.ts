import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runCommand } from "../src/commands.js";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";

describe("cognitune guide import", () => {
  const root = mkdtempSync(join(tmpdir(), "cognitune-cmd-"));
  const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
  let server: ReturnType<typeof serve>;
  let port = 0;
  writeFileSync(join(root, "add.ts"), "export function add(a: number) {\n  const total = a + 2;\n  return total;\n}\n");
  const note = (line: number) => ({ id: `n${line}`, file: "add.ts", line, text: `why line ${line}` });
  const json = (notes: unknown[]) => {
    const f = join(root, "guide.json");
    writeFileSync(f, JSON.stringify({ title: "Add", summary: "Adds two.", notes }));
    return f;
  };
  /** Runs the command and returns its exit code with what it printed. */
  const run = async (args: string[], cwd = root) => {
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const code = await runCommand(["guide", "import", ...args], cwd);
      return { code, out: out.mock.calls.join("\n"), err: err.mock.calls.join("\n") };
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
  };

  beforeAll(async () => {
    const app = new Hono().route("/api", createApi(store));
    await new Promise<void>((done) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) => { port = info.port; done(); });
    });
  });
  afterAll(() => { server.close(); });

  it("is not a command for other argv", () => {
    expect(runCommand(["."])).toBeUndefined();
  });

  it("saves the guide for the current folder and prints its link", async () => {
    const r = await run([json([note(1), note(2), note(3)]), "--port", String(port)]);
    expect(r.code).toBe(0);
    const [p] = store.projects();
    const [g] = store.list(p.id, "guides");
    expect(r.out).toBe(`saved in project ${p.name} (${root})\nhttp://127.0.0.1:${port}/p/${p.id}/guide/${g.id}`);
    expect(g.scope.files).toEqual([join(root, "add.ts")]);
  });

  it("from a subfolder, uses the open project that holds it", async () => {
    mkdirSync(join(root, "sub"), { recursive: true });
    writeFileSync(join(root, "sub", "b.ts"), "one\ntwo\nthree\n");
    const f = join(root, "sub", "g.json");
    writeFileSync(f, JSON.stringify({ title: "B", summary: "B.", notes: [1, 2, 3].map((l) => ({ id: `n${l}`, file: "b.ts", line: l, text: "t" })) }));
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await runCommand(["guide", "import", f, "--port", String(port)], join(root, "sub"))).toBe(0);
    } finally {
      out.mockRestore();
    }
    expect(store.projects().map((p) => p.root)).toEqual([root]);
  });

  it("a folder inside two open projects: lists them and saves nothing until --project picks one", async () => {
    const sub = join(root, "sub");
    const inner = store.openProject(sub);
    const f = join(sub, "g.json");
    const before = store.list(inner.id, "guides").length;
    const r = await run([f, "--port", String(port)].concat([]), sub);
    expect(r.code).toBe(2);
    expect(r.err).toContain("more than one open project holds this folder");
    expect(r.err).toContain(`"${inner.name}"  ${sub}  (id ${inner.id})`);
    const ok = await run([f, "--port", String(port), "--project", inner.id], sub);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain(`saved in project ${inner.name} (${sub})`);
    expect(store.list(inner.id, "guides").length).toBe(before + 1);
  });

  it("a diff guide in a project rooted above its git repo: the diff is taken in the repo that holds the folder", async () => {
    const outer = mkdtempSync(join(tmpdir(), "cognitune-ws-"));
    const repo = join(outer, "repo");
    mkdirSync(repo);
    const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "ignore" });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@t");
    git("config", "user.name", "t");
    writeFileSync(join(repo, "c.ts"), "a\nb\nc\n");
    git("add", ".");
    git("commit", "-q", "-m", "first");
    writeFileSync(join(repo, "c.ts"), "a\nB\nc\nd\n");
    const ws = store.openProject(outer);
    const f = join(repo, "g.json");
    writeFileSync(f, JSON.stringify({ title: "C", summary: "C.", diff: { base: "HEAD", head: "" }, notes: [1, 2, 4].map((l) => ({ id: `n${l}`, file: "c.ts", line: l, text: "t" })) }));
    const bad = JSON.parse(readFileSync(f, "utf8"));
    bad.notes[2].line = 99; // not a row of the diff
    writeFileSync(join(repo, "bad.json"), JSON.stringify(bad));
    const no = await run([join(repo, "bad.json"), "--port", String(port), "--project", ws.id], repo);
    expect(no.err).toContain("note 3: line 99 of c.ts is not shown"); // named from this folder, not "repo/c.ts"
    const r = await run([f, "--port", String(port), "--project", ws.id], repo);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    const [g] = store.list(ws.id, "guides");
    expect(g.scope).toMatchObject({ kind: "diff", diff: { repo, base: "HEAD", head: "" } });
  });

  it("list, show, import --update and delete: an agent reads, replaces and removes its guide", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cognitune-cmd2-"));
    writeFileSync(join(dir, "x.ts"), "one\ntwo\nthree\n");
    const cmd = async (args: string[]) => {
      const out = vi.spyOn(console, "log").mockImplementation(() => {});
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const code = await runCommand(["guide", ...args, "--port", String(port), "--project", dir], dir);
        return { code, out: out.mock.calls.join("\n"), err: err.mock.calls.join("\n") };
      } finally {
        out.mockRestore();
        err.mockRestore();
      }
    };
    const f = join(dir, "g.json");
    writeFileSync(f, JSON.stringify({ title: "X", summary: "X.", notes: [1, 2, 3].map((l) => ({ id: `n${l}`, file: "x.ts", line: l, text: `t${l}` })) }));
    expect((await cmd(["import", f])).code).toBe(0);
    const p = store.projects().find((x) => x.root === dir)!;
    const [g] = store.list(p.id, "guides");
    expect((await cmd(["list"])).out).toContain(`${g.id}  X  (3 notes)  x.ts`);

    const shown = JSON.parse((await cmd(["show", g.id])).out);
    expect(shown).toMatchObject({ title: "X", files: ["x.ts"], notes: [{ id: "n1", file: "x.ts", line: 1, text: "t1" }, {}, {}] });
    // The code changes, so a plain import would make a second guide; --update replaces this one.
    writeFileSync(join(dir, "x.ts"), "zero\none\ntwo\nthree\n");
    shown.notes = shown.notes.map((n: { line: number }) => ({ ...n, line: n.line + 1 }));
    shown.notes[0].text = "new text";
    writeFileSync(f, JSON.stringify(shown));
    const up = await cmd(["import", f, "--update", g.id]);
    expect(up.out).toContain(`replaced guide ${g.id}`);
    const now = store.list(p.id, "guides");
    expect(now.map((x) => x.notes[0].text)).toEqual(["new text"]);
    expect((await cmd(["import", f, "--update", "nope"])).err).toContain("guide not found");

    expect((await cmd(["delete", now[0].id])).code).toBe(0);
    expect(store.list(p.id, "guides")).toEqual([]);
    expect((await cmd(["show", now[0].id])).err).toContain("guide not found");
    expect((await cmd(["show"])).code).toBe(2);
  });

  it("lens import, list, show, --update and delete: paths from a subfolder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cognitune-cmd3-"));
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "q.ts"), "one\ntwo\nthree\nfour\n");
    const here = join(dir, "src");
    const cmd = async (args: string[]) => {
      const out = vi.spyOn(console, "log").mockImplementation(() => {});
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const code = await runCommand(["lens", ...args, "--port", String(port), "--project", dir], here);
        return { code, out: out.mock.calls.join("\n"), err: err.mock.calls.join("\n") };
      } finally {
        out.mockRestore();
        err.mockRestore();
      }
    };
    const f = join(here, "l.json");
    const lens = { question: "Why?", title: "Q", tldr: "It reads four lines in order.", summary: "S.", deepDives: [{ title: "Reads", file: "q.ts", startLine: 1, endLine: 3, body: "b" }] };
    writeFileSync(f, JSON.stringify(lens));
    const saved = await cmd(["import", f]);
    expect(saved.code).toBe(0);
    const p = store.projects().find((x) => x.root === dir)!;
    const [l] = store.list(p.id, "lenses");
    expect(saved.out).toContain(`/p/${p.id}/lens/${l.id}`);
    expect(l.deepDives[0].file).toBe(join(dir, "src", "q.ts"));
    expect((await cmd(["list"])).out).toContain(`${l.id}  Q  (by an agent)  q.ts`);
    const shown = JSON.parse((await cmd(["show", l.id])).out);
    expect(shown).toMatchObject({ files: ["q.ts"], deepDives: [{ file: "q.ts", startLine: 1 }] });
    writeFileSync(f, JSON.stringify({ ...shown, deepDives: [{ ...shown.deepDives[0], endLine: 9 }] }));
    const bad = await cmd(["import", f, "--update", l.id]);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("deepDives[0]: line 9 is not in q.ts (4 lines)");
    writeFileSync(f, JSON.stringify({ ...shown, title: "Q2" }));
    expect((await cmd(["import", f, "--update", l.id])).out).toContain(`replaced lens ${l.id}`);
    const [l2] = store.list(p.id, "lenses");
    expect(l2.title).toBe("Q2");
    expect((await cmd(["delete", l2.id])).code).toBe(0);
    expect(store.list(p.id, "lenses")).toEqual([]);
    writeFileSync(f, "not json");
    expect((await cmd(["import", f])).code).toBe(2);
  });

  it("cards import from a subfolder: added and skipped", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cognitune-cmd4-"));
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "r.ts"), "one\ntwo\n");
    const f = join(dir, "lib", "c.json");
    writeFileSync(f, JSON.stringify({ cards: [{ front: "Cap?", back: "Two.", file: "r.ts", line: 2 }, { front: "cap?", back: "dup", file: "r.ts" }] }));
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await runCommand(["cards", "import", f, "--port", String(port), "--project", dir], join(dir, "lib"))).toBe(0);
      const printed = out.mock.calls.join("\n");
      expect(printed).toContain("added 1 card to review");
      expect(printed).toContain('skipped "cap?"');
    } finally {
      out.mockRestore();
    }
    const p = store.projects().find((x) => x.root === dir)!;
    expect(store.list(p.id, "cards").map((c) => c.file)).toEqual([join(dir, "lib", "r.ts")]);
  });

  it("prints each bad note and exits 1", async () => {
    const r = await run([json([note(1), note(2), note(99)]), "--port", String(port)]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/note 3: line 99 of add.ts is not shown/);
  });

  it("says how to start cognitune when nothing listens, after retrying a few seconds", { timeout: 15000 }, async () => {
    const r = await run([json([note(1), note(2), note(3)]), "--port", "1"]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/cognitune is not running on port 1/);
  });
});
