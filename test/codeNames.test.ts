import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";
import { cardOf, linkCards, splitCards } from "../src/core/answer/cards.js";
import { joinNotes, splitHelp } from "../src/core/answer/notes.js";
import { isName, wordAt, wordsIn } from "../web/src/lib/codeNames.js";

process.env.COGNITUNE_AGENT = "fake";

describe("names in code", () => {
  it("finds the name around an offset, its end included", () => {
    expect(wordAt("  const total = a;", 10)).toEqual({ name: "total", col: 8 });
    expect(wordAt("  const total = a;", 13)).toEqual({ name: "total", col: 8 });
    expect(wordAt("a = 10;", 5)).toBeNull();
    expect(wordAt("$el.größe", 5)).toEqual({ name: "größe", col: 4 });
  });
  it("matches whole words only", () => {
    expect(wordsIn("tokens + this.tokens + tokensLeft", "tokens")).toEqual([0, 14]);
    expect(isName("take")).toBe(true);
    expect(isName("take()")).toBe(false);
  });
});

describe("the helper's notes on other lines", () => {
  it("takes them out of the answer, wherever they point", () => {
    const text = "It caps the refill.\n@190 far away\n@src/b.ts:7 read here\n@12 grows here\n@15: checked here\n@13 itself\n@999 no such line";
    expect(splitHelp(text, 13, 200, true)).toEqual({ text: "It caps the refill.", notes: [
      { line: 12, text: "grows here" }, { line: 15, text: "checked here" }, { line: 190, text: "far away" }, { file: "src/b.ts", line: 7, text: "read here" },
    ] });
  });
  it("adds a later answer's notes to the earlier ones", () => {
    expect(joinNotes([[{ line: 9, text: "a" }], [{ file: "b.ts", line: 2, text: "c" }, { line: 9, text: "new" }, { line: 4, text: "b" }]]))
      .toEqual([{ line: 4, text: "b" }, { line: 9, text: "new" }, { file: "b.ts", line: 2, text: "c" }]);
  });
  it("reads notes however the agent dresses them", () => {
    const at = (l: string) => splitHelp(`Yes.\n${l}`, 13, 200, true);
    const far = { text: "Yes.", notes: [{ file: "a-b/c_d/stack.py", line: 60, text: "passes `self` as scope" }] };
    for (const l of [
      "@a-b/c_d/stack.py:60 passes `self` as scope", "`@a-b/c_d/stack.py:60 passes `self` as scope`", "`@a-b/c_d/stack.py:60` passes `self` as scope",
      "- @a-b/c_d/stack.py:60 passes `self` as scope", "- `@a-b/c_d/stack.py:60`: passes `self` as scope", "**@a-b/c_d/stack.py:60** passes `self` as scope",
      "@a-b/c_d/stack.py:60-64 passes `self` as scope", "`@a-b/c_d/stack.py:60` — passes `self` as scope", "1. `@./a-b/c_d/stack.py:60` passes `self` as scope",
    ]) expect(at(l), l).toEqual(far);
    expect(at("`@12 grows here` `@src/b.ts:7 read here`").notes).toEqual([{ line: 12, text: "grows here" }, { file: "src/b.ts", line: 7, text: "read here" }]);
    expect(at("`@app.route` marks it").notes).toEqual([]);
    expect(at("`@app.route` marks it").text).toContain("@app.route");
    expect(splitHelp("Yes.\n`@src/b.t", 13, 200, false).text).toBe("Yes.");
  });
  it("waits for a note that is still being written", () => {
    expect(splitHelp("Yes.\n@src/b.ts:7 re", 13, 200, false)).toEqual({ text: "Yes.", notes: [] });
    expect(splitHelp("Yes.\n@1", 13, 200, false)).toEqual({ text: "Yes.", notes: [] });
    expect(splitHelp("Yes.\n@12 grows he", 13, 200, false)).toEqual({ text: "Yes.", notes: [] });
  });
  it("stops a runaway answer", () => {
    expect(splitHelp(Array.from({ length: 50 }, (_, i) => `@${i + 1} x`).join("\n"), 99, 200, true).notes).toHaveLength(20);
  });
});

describe("cards in an answer about the project", () => {
  const full = "It starts in [1].\n## 1. The entry\n`src/server.ts:4-9`\nCalls [2].\n## The bucket\nsrc/bucket.ts:11\nTakes one.\n## Why\nNo code here.";
  it("reads titles, places and text", () => {
    expect(splitCards(full)).toEqual({ intro: "It starts in [1].", cards: [
      { title: "The entry", path: "src/server.ts", from: 4, to: 9, text: "Calls [2]." },
      { title: "The bucket", path: "src/bucket.ts", from: 11, to: 11, text: "Takes one." },
      { title: "Why", text: "No code here." },
    ] });
  });
  it("is safe on every prefix of an answer", () => {
    for (let i = 0; i <= full.length; i++) expect(splitCards(full.slice(0, i)).intro).not.toMatch(/\n#/);
  });
  it("links [n] to a card that exists, and leaves code and links alone", () => {
    const out = linkCards("see [2], a[9] and [1](http://x)", 2);
    expect(out).toContain("a[9] and [1](http://x)");
    expect(out).toContain("[card 2](card:2)");
    expect(["card:2", "code:a.ts@1-1", undefined].map(cardOf)).toEqual([2, null, null]);
  });
});

describe("uses and helper routes", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cognitune-uses-")));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.ts"), "import { take } from './b';\ntake(taken);\n");
  writeFileSync(join(root, "src/b.ts"), "export const take = 1;\n");
  writeFileSync(join(root, "README.md"), "take it\n");
  execFileSync("git", ["init", "-q"], { cwd: root });
  const api = createApi(new Store(mkdtempSync(join(tmpdir(), "cognitune-home-"))));
  const json = { "content-type": "application/json" };
  const project = async () => (await (await api.request("/projects", { method: "POST", headers: json, body: JSON.stringify({ root }) })).json()).id as string;
  const post = (path: string, b: unknown) => api.request(path, { method: "POST", headers: json, body: JSON.stringify(b) });

  it("lists every place a word stands in code, the open file first", async () => {
    const pid = await project();
    const r = await (await api.request(`/projects/${pid}/uses?name=take&from=${encodeURIComponent(join(root, "src/b.ts"))}`)).json();
    expect(r.uses.map((u: { path: string; line: number; col: number }) => [u.path.slice(root.length + 1), u.line, u.col])).toEqual([["src/b.ts", 1, 13], ["src/a.ts", 1, 9], ["src/a.ts", 2, 0]]);
    expect((await api.request(`/projects/${pid}/uses?name=${encodeURIComponent("a|b")}`)).status).toBe(400);
  });

  it("adds the text to a server's places and leaves out files beyond the project", async () => {
    const pid = await project();
    const r = await (await post(`/projects/${pid}/uses`, { at: [{ path: join(root, "src/a.ts"), line: 2, col: 0 }, { path: "/etc/hosts", line: 1, col: 0 }] })).json();
    expect(r.uses).toEqual([{ path: join(root, "src/a.ts"), line: 2, col: 0, text: "take(taken);" }]);
  });

  it("streams the helper's answer as JSON lines", async () => {
    const pid = await project();
    const r = await post(`/projects/${pid}/helper`, { file: join(root, "src/a.ts"), name: "take", line: 2 });
    const lines = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines[0]).toEqual({ by: "fake" });
    expect(lines.map((l) => l.text ?? "").join("")).toBe("Fake help 1: `take` holds a value used on this line.\n@3 A fake note on the next line.");
    expect(lines.at(-1)).toEqual({ done: true });
    expect((await post(`/projects/${pid}/helper`, { file: "/etc/hosts", name: "x", line: 1 })).status).toBeGreaterThanOrEqual(400);
    // An editor's text may be of a file that is not on disk (yet, or any more), but never of one outside the project.
    const read = async (b: object) => (await post(`/projects/${pid}/helper`, { name: "x", line: 1, ...b })).status;
    expect(await read({ file: join(root, "src/gone.ts") })).toBe(404);
    expect(await read({ file: join(root, "src/gone.ts"), content: "x" })).toBe(200);
    expect(await read({ file: "/etc/hosts", content: "x" })).toBeGreaterThanOrEqual(400);
    expect((await post(`/projects/${pid}/helper`, { file: join(root, "src/a.ts"), name: "take", line: 0 })).status).toBe(400);
  });
});
