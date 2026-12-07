import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { namesIn } from "../src/core/names.js";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";

process.env.COGNITUNE_AGENT = "fake";

describe("names for completions", () => {
  it("finds names and the attributes after each name", () => {
    const n = namesIn("def run(state):\n    state.start_at = now()\n    state.status = 'ok'\n    job->retry_count += 1\n");
    expect(n.attrs.state).toEqual(expect.arrayContaining(["start_at", "status"]));
    expect(n.attrs.job).toEqual(["retry_count"]);
    expect(n.words).toEqual(expect.arrayContaining(["state", "start_at", "run"]));
    expect(n.words).not.toContain("ok"); // too short to be worth completing
    expect(n.members).toContain("retry_count");
  });

  it("serves the repo's names, and leaves out excluded files (a practice's originals)", async () => {
    const root = mkdtempSync(join(tmpdir(), "cognitune-names-"));
    const g = (...a: string[]) => execFileSync("git", a, { cwd: root, stdio: "ignore" });
    g("init", "-q", "-b", "main");
    writeFileSync(join(root, "a.py"), "def go(state):\n    state.start_at = 1\n");
    writeFileSync(join(root, "b.py"), "def end(state):\n    state.finished_at = 2\n    secret_helper()\n");
    writeFileSync(join(root, "notes.md"), "state.only_in_docs\n");
    const api = createApi(new Store(mkdtempSync(join(tmpdir(), "cognitune-home-"))));
    const pid = (await (await api.request("/projects", { method: "POST", body: JSON.stringify({ root }), headers: { "content-type": "application/json" } })).json()).id;

    const all = await (await api.request(`/projects/${pid}/names`)).json();
    expect(all.attrs.state).toEqual(expect.arrayContaining(["start_at", "finished_at"]));
    expect(all.attrs.state).not.toContain("only_in_docs"); // code files only
    expect(all.words).toContain("secret_helper");

    const q = `exclude=${encodeURIComponent(join(root, "b.py"))}&exclude=${encodeURIComponent("/etc/passwd")}`;
    const some = await (await api.request(`/projects/${pid}/names?${q}`)).json();
    expect(some.attrs.state).toEqual(["start_at"]);
    expect(some.words).not.toContain("secret_helper");
    expect(some.words).toContain("state"); // still used in a.py
  });
});
