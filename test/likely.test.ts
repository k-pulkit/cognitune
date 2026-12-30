import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { Workspace } from "../src/core/workspace.js";
import type { Project } from "../src/core/types.js";
import { foldersOf, likelyFiles, wordsOf, type LikelyFor } from "../src/core/likely.js";

const root = mkdtempSync(join(tmpdir(), "cg-likely-"));
const files: string[] = [];
const put = (rel: string, text: string) => { const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); files.push(f); return f; };
const openText = 'import { delay } from "./backoff";\nexport class Queue { inFlight = new Map(); }\n';
const open = put("src/queue.ts", openText);
put("src/backoff.ts", "export const delay = (n: number) => 2 ** n;\n");
put("src/worker.ts", 'import { Queue } from "./queue";\nnew Queue().inFlight.size;\n');
put("test/queue.test.ts", "expect(queue.inFlight.size).toBe(0);\n");
put("web/invoice.ts", "export const invoice = () => refund();\n");
put("dist/queue.js", "inFlight inFlight\n");
put("package-lock.json", "inFlight\n");
for (let i = 0; i < 60; i++) put(`lib/x${i}.ts`, "export const nothing = 1;\n");
const find = (over: Partial<LikelyFor>) => likelyFiles({ root, files, open: { path: open, text: openText }, ...over });
const rels = async (over: Partial<LikelyFor>) => (await find(over)).map((f) => f.rel);

describe("likely files", () => {
  it("for a name: where it is used, before its tests; never build output, lock files or the open file", async () => {
    const got = await rels({ name: "inFlight" });
    expect(got).toEqual(["src/worker.ts", "test/queue.test.ts", "src/backoff.ts"]);
    for (const f of ["src/queue.ts", "dist/queue.js", "package-lock.json", "lib/x1.ts"]) expect(got).not.toContain(f);
  });
  it("for a question: files whose path or text has its words, far from the open file too", async () => {
    expect((await find({ question: "How are invoices refunded?" }))[0]).toEqual({ rel: "web/invoice.ts", why: "path: invoic; has: invoic, refund" });
    expect((await rels({ question: "and why?", said: "It is set by `refund()` first." }))).toContain("web/invoice.ts");
    expect((await rels({ question: "and why?" }))).not.toContain("web/invoice.ts");
  });
  it("has the change on screen, and works with no file open", async () => {
    expect((await rels({ name: "inFlight", changed: ["lib/x7.ts"] }))).toContain("lib/x7.ts");
    expect(await rels({ open: undefined, question: "invoice" })).toEqual(["web/invoice.ts"]);
  });
  it("in a folder of repositories: the reader's own first, another one when it has the word", async () => {
    const own = put("app/src/pay.ts", "charge();\n"), one = put("app/lib/deep/er/charge.ts", "export const charge = 1;\n"), two = put("shop/src/charge.ts", "export const charge = 1;\n");
    const got = (await likelyFiles({ root, repo: join(root, "app"), files: [two, one, own], open: { path: own, text: "charge();\n" }, name: "charge" })).map((f) => f.rel);
    expect(got).toEqual(["app/lib/deep/er/charge.ts", "shop/src/charge.ts"]);
  });
  it("still answers from paths when there is no time to read, or a file is gone", async () => {
    let t = 0;
    expect(await likelyFiles({ root, files: [...files, join(root, "gone/invoice.ts")], question: "invoice" }, () => (t += 5000))).toHaveLength(2);
  });
  it("keeps the words that say something", () => {
    expect(wordsOf("What happens when the retryQueue is failing in max_attempts files?")).toEqual(["retryqueue", "fail", "max_attempts"]);
    expect(wordsOf("stopped agents")).toEqual(["stop", "agent"]);
    expect(foldersOf(["a.ts", "src/b.ts", "src/x/y/z/c.ts"])).toEqual(["./ (1)", "src/ (1)", "src/x/y/ (1)"]);
  });
});

describe("a folder of several repositories", () => {
  const many = mkdtempSync(join(tmpdir(), "cg-many-"));
  for (const r of ["api", "web"]) { mkdirSync(join(many, r, ".git"), { recursive: true }); writeFileSync(join(many, r, "a.ts"), "x"); }
  writeFileSync(join(many, "notes.md"), "x");
  const ws = new Workspace({ id: "m", name: "m", root: many, contexts: [] } as unknown as Project);
  it("knows the repository of a file, and none for one outside", () => {
    expect(ws.repoOf(join(many, "web/a.ts"))).toBe(join(many, "web"));
    expect(ws.repoOf(join(many, "notes.md"))).toBeUndefined();
    expect(ws.repoOf(join(root, "src/queue.ts"))).toBeUndefined();
  });
  it("lists that repository first, each file once", () => {
    const got = ws.filesFrom(join(many, "web")).map((f) => ws.rel(f));
    expect(got[0]).toBe("web/a.ts");
    expect([...got].sort()).toEqual(["api/a.ts", "notes.md", "web/a.ts"]);
  });
});
