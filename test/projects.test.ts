import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { choices, holding, ownFolder, repoOf, rootFor } from "../extension/src/projects";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "cg-pick-")));
const put = (p: string) => { mkdirSync(join(dir, p, ".."), { recursive: true }); writeFileSync(join(dir, p), "x"); return join(dir, p); };
const file = put("repo/packages/a/src/x.ts");
mkdirSync(join(dir, "repo/.git"));
put("tree/.git"); // a linked worktree has a file there
const inTree = put("tree/src/y.ts"), loose = put("notes/z.md");

describe("the project of a file in a window with no folder", () => {
  it("is the innermost known folder that holds it", () => {
    const [repo, a] = [join(dir, "repo"), join(dir, "repo/packages/a")];
    expect(holding(file, [repo, a, dir])).toBe(a);
    expect(holding(file, [join(dir, "rep"), join(dir, "notes")])).toBeUndefined();
    symlinkSync(repo, join(dir, "link"));
    expect(holding(file, [join(dir, "link")])).toBe(join(dir, "link"));
  });
  it("offers the repository or worktree the file is in, else its folder", () => {
    expect([file, inTree].map(ownFolder)).toEqual([join(dir, "repo"), join(dir, "tree")]);
    expect(ownFolder(loose)).toBe(join(dir, "notes"));
    expect(repoOf(loose)).toBeUndefined();
    expect([repoOf(file, dir), repoOf(file, join(dir, "repo"))]).toEqual([join(dir, "repo"), undefined]); // a home folder kept in git is no project
    expect(ownFolder(join(dir, "repo"))).toBe(join(dir, "repo"));
  });
  it("for an answer is its repository, or an open or known folder of several repositories", () => {
    const repo = join(dir, "repo"), part = join(repo, "packages/a");
    expect(rootFor(file, [], [])).toBe(repo);
    expect(rootFor(file, [part], [part])).toBe(repo); // a part of the repository is open: the answer may be outside it
    expect(rootFor(file, [dir], [repo])).toBe(dir);
    expect(rootFor(file, [], [dir, repo])).toBe(repo);
    expect(rootFor(file, [], [dir])).toBe(dir);
    expect(rootFor(loose, [dir], [dir])).toBeUndefined();
  });
  it("lists that folder first, then the known projects that still exist, then any other folder", () => {
    const known = [{ name: "Repo", root: join(dir, "repo") }, { name: "Notes", root: join(dir, "notes") }, { name: "Gone", root: join(dir, "gone") }];
    expect(choices(known, file).map((c) => c.label)).toEqual(["repo", "Notes", "Open another folder…"]);
    expect(choices(known).map((c) => c.label)).toEqual(["Repo", "Notes", "Open another folder…"]);
    expect(choices(known, undefined, false, [known[1]]).map((c) => c.label)).toEqual(["Notes", "Repo", "Open another folder…"]);
    expect(choices(known, file, true).map((c) => c.label)).toEqual(["repo", "Open another folder…"]);
  });
});
