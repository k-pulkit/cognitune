import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Workspace } from "../src/core/workspace.js";
import type { Project } from "../src/core/types.js";

describe("a project opened through a symlink", () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "ct-link-")));
  const real = join(base, "real");
  mkdirSync(join(real, "src"), { recursive: true });
  writeFileSync(join(real, "src", "a.ts"), "x\n");
  const link = join(base, "link");
  symlinkSync(real, link);
  const p: Project = { id: "p", name: "p", root: link, contexts: [], addedAt: "", openedAt: "" };
  const ws = new Workspace(p);

  it("accepts a path given by its real location and spells it from the folder it was opened as", () => {
    expect(ws.guard(join(real, "src", "a.ts"))).toBe(join(link, "src", "a.ts"));
    expect(ws.rel(join(real, "src", "a.ts"))).toBe(join("src", "a.ts"));
    expect(ws.guard(real)).toBe(link);
  });

  it("still refuses a path outside it", () => {
    expect(() => ws.guard(join(base, "elsewhere.ts"))).toThrow(/outside the project/);
  });
});
