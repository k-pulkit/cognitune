import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// homedir() is read inside path-setup, so point HOME at a scratch folder before importing it.
describe("the agent launcher on PATH", () => {
  let home: string;
  const env = { HOME: process.env.HOME, SHELL: process.env.SHELL, PATH: process.env.PATH };
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "cognitune-userhome-"));
    process.env.HOME = home;
    process.env.SHELL = "/bin/zsh";
    vi.resetModules();
  });
  afterEach(() => Object.assign(process.env, env));

  it("adds one marked block to .zshrc, keeps what was there, and removes exactly that", async () => {
    const { addToPath, pathStatus, removeFromPath } = await import("../src/core/path-setup.js");
    const rc = join(home, ".zshrc");
    const before = "export FOO=1\nalias ll='ls -l'";
    writeFileSync(rc, before);
    const ch = join(home, ".cognitune");
    expect(pathStatus(ch).files).toEqual([{ file: rc, added: false }]);
    addToPath(ch);
    addToPath(ch); // twice adds once
    const text = readFileSync(rc, "utf8");
    expect(text.startsWith(before)).toBe(true);
    expect(text.match(/>>> cognitune/g)).toHaveLength(1);
    expect(text).toContain('export PATH="$HOME/.cognitune/bin:$PATH"');
    expect(pathStatus(ch).files[0].added).toBe(true);
    removeFromPath(ch);
    expect(readFileSync(rc, "utf8")).toBe(before + "\n");
    expect(pathStatus(ch).files[0].added).toBe(false);
  });

  it("knows when the folder is already on PATH, and creates the file when there is none", async () => {
    const { addToPath, pathStatus } = await import("../src/core/path-setup.js");
    const ch = join(home, ".cognitune");
    process.env.PATH = `${join(ch, "bin")}:/usr/bin`;
    expect(pathStatus(ch).inPath).toBe(true);
    addToPath(ch);
    expect(readFileSync(join(home, ".zshrc"), "utf8")).toContain("# <<< cognitune <<<");
  });

  it("the block works in a shell: a plain cognitune is found", async () => {
    const { addToPath } = await import("../src/core/path-setup.js");
    const ch = join(home, ".cognitune");
    addToPath(ch);
    const { execFileSync } = await import("node:child_process");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(ch, "bin"), { recursive: true });
    writeFileSync(join(ch, "bin", "cognitune"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
    const out = execFileSync("/bin/sh", ["-c", `HOME=${home}; PATH=/usr/bin:/bin; . ${join(home, ".zshrc")}; command -v cognitune`]).toString().trim();
    expect(out).toBe(join(ch, "bin", "cognitune"));
  });
});
