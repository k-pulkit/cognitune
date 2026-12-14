import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { listFiles } from "../src/core/workspace";

/** A temp folder; realpath so macOS's /var -> /private/var link does not change the paths. */
const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "ct-list-")));
const put = (root: string, rel: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), "x\n");
};
const gitInit = (dir: string) => execFileSync("git", ["init", "-q", dir]);

describe("listFiles on a folder that is not a git repo", () => {
  it("lists each repo inside it with git: its .gitignore holds and worktree copies drop out", () => {
    const root = temp();
    gitInit(join(root, "a"));
    put(root, "a/src.ts");
    put(root, "a/.gitignore");
    writeFileSync(join(root, "a/.gitignore"), "build/\n.claude/worktrees/\n");
    put(root, "a/build/x.js");
    put(root, "a/.claude/worktrees/w/f.ts");
    gitInit(join(root, "z"));
    put(root, "z/f.ts");
    put(root, "notes.md");
    expect(listFiles(root).sort()).toEqual(["a/.gitignore", "a/src.ts", "notes.md", "z/f.ts"]);
  });

  it("skips .claude/worktrees outside any repo", () => {
    const root = temp();
    put(root, ".claude/worktrees/w/f.ts");
    put(root, ".claude/settings.json");
    expect(listFiles(root)).toEqual([".claude/settings.json"]);
  });

  it("stops at the cap, inside a nested repo too", () => {
    const root = temp();
    for (const n of [1, 2, 3, 4, 5]) put(root, `f${n}.ts`);
    expect(listFiles(root, 3)).toHaveLength(3);
    gitInit(join(root, "r"));
    for (const n of [1, 2, 3, 4, 5]) put(root, `r/g${n}.ts`);
    expect(listFiles(root, 7)).toHaveLength(7);
  });
});
