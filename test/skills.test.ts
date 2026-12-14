import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { cardsSkillText, installSkill, lensSkillText, launcherPath, removeSkill, skillArchive, skillPath, skillPaths, skillStatus, skillText, writeLauncher } from "../src/core/skills.js";
import { items, prune, usage } from "../src/core/storage.js";
import { Store } from "../src/core/store.js";
import { createApi } from "../src/server/app.js";

describe("cognitune-guide skill", () => {
  it("text: the command, the version mark, the model's guide rules and the reply shape", () => {
    const t = skillText("1.2.3", "/h/bin/cognitune");
    expect(t).toMatch(/^---\nname: cognitune-guide\n/);
    expect(t).toContain("cognitune-skill-version: 1.2.3");
    expect(t).toContain("cognitune guide import [--project <id or folder>] <<'JSON'");
    expect(t).toContain('`"/h/bin/cognitune"` in its place');
    expect(t).toContain("The guide is a set of short notes");
    expect(t).toContain('"notes": [');
    expect(t).toContain("## When the code spans files");
    expect(t).toContain("command -v cognitune");
    expect(t).toContain("cognitune guide import [--project <id or folder>] <<'JSON'");
    expect(t).not.toContain("/tmp/cognitune-");
  });

  it("lens skill text: when, the command, the model's lens rules and the reply shape", () => {
    const t = lensSkillText("1.2.3", "/h/bin/cognitune");
    expect(t).toMatch(/^---\nname: cognitune-lens\n/);
    expect(t).toContain("cognitune-skill-version: 1.2.3");
    expect(t).toContain("cognitune lens import [--project <id or folder>] <<'JSON'");
    expect(t).toContain('`"/h/bin/cognitune"` in its place');
    expect(t).toContain("Lead with the mental model");
    expect(t).toContain('"deepDives": [{');
  });

  it("cards skill text: when, how to write a card, the command", () => {
    const t = cardsSkillText("1.2.3", "/h/bin/cognitune");
    expect(t).toMatch(/^---\nname: cognitune-cards\n/);
    expect(t).toContain("cognitune-skill-version: 1.2.3");
    expect(t).toContain("cognitune cards import [--project <id or folder>] <<'JSON'");
    expect(t).toContain('`"/h/bin/cognitune"` in its place');
    expect(t).toContain("One idea per card");
  });

  it("each skill installs and removes on its own folder", () => {
    const root = mkdtempSync(join(tmpdir(), "cognitune-skill-"));
    installSkill("cognitune-lens", "project", { version: "1.0.0", command: "c", root });
    expect(skillStatus("cognitune-lens", "project", "1.0.0", root)).toMatchObject({ installed: true, current: true });
    expect(skillStatus("cognitune-guide", "project", "1.0.0", root).installed).toBe(false);
    expect(readFileSync(skillPath("cognitune-lens", "project", root), "utf8")).toContain("name: cognitune-lens");
    removeSkill("cognitune-lens", "project", { version: "1.0.0", archiveDir: join(root, "archive"), root });
    expect(skillStatus("cognitune-lens", "project", "1.0.0", root).installed).toBe(false);
  });

  it("install, out of date after an upgrade, update, remove to the archive", () => {
    const root = mkdtempSync(join(tmpdir(), "cognitune-skill-"));
    const archiveDir = join(root, "archive");
    expect(skillStatus("cognitune-guide", "project", "1.0.0", root)).toMatchObject({ installed: false, current: false });
    expect(installSkill("cognitune-guide", "project", { version: "1.0.0", command: "cognitune", root })).toMatchObject({ installed: true, version: "1.0.0", current: true });
    expect(skillPaths("cognitune-guide", "project", root)).toEqual([".claude", ".agents"].map((f) => join(root, f, "skills", "cognitune-guide", "SKILL.md")));
    expect(skillPaths("cognitune-guide", "project", root).every((p) => existsSync(p))).toBe(true);
    expect(skillStatus("cognitune-guide", "project", "1.1.0", root)).toMatchObject({ installed: true, version: "1.0.0", current: false });
    expect(installSkill("cognitune-guide", "project", { version: "1.1.0", command: "cognitune", root }).current).toBe(true);
    // An install from before the .agents copy: installed, but out of date until Update adds it.
    renameSync(dirname(skillPaths("cognitune-guide", "project", root)[1]), join(root, "gone"));
    expect(skillStatus("cognitune-guide", "project", "1.1.0", root)).toMatchObject({ installed: true, current: false });
    expect(installSkill("cognitune-guide", "project", { version: "1.1.0", command: "cognitune", root }).current).toBe(true);
    expect(removeSkill("cognitune-guide", "project", { version: "1.1.0", archiveDir, root }).installed).toBe(false);
    const [moved, ...more] = readdirSync(archiveDir);
    expect(more).toEqual([]);
    for (const f of ["claude", "agents"]) expect(readFileSync(join(archiveDir, moved, f, "SKILL.md"), "utf8")).toContain("cognitune-skill-version: 1.1.0");
  });

  it("launcher: runs this cli with the server's port as the default, rewritten on each start", () => {
    const home = mkdtempSync(join(tmpdir(), "cognitune-home-"));
    const path = writeLauncher(home, 4721);
    expect(path).toBe(launcherPath(home));
    const text = readFileSync(path, "utf8");
    expect(text).toContain('export COGNITUNE_PORT="${COGNITUNE_PORT:-4721}"');
    expect(text).toContain(`exec "${process.execPath}" "${process.argv[1]}" "$@"`);
    expect(statSync(path).mode & 0o111).toBeTruthy();
    expect(readFileSync(writeLauncher(home, 4800), "utf8")).toContain(":-4800}");
  });

  it("routes: status, install and remove for a project; a bad scope is a 400", async () => {
    const root = mkdtempSync(join(tmpdir(), "cognitune-skill-"));
    writeFileSync(join(root, "a.ts"), "x\n");
    const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
    const p = store.openProject(root);
    const api = createApi(store);
    const call = async (method: string, path: string) => (await api.request(path, { method })).json() as Promise<Record<string, unknown>>;
    const status = await call("GET", `/skills?project=${p.id}`);
    expect((status.skills as { name: string; scope: string }[]).map((s) => `${s.name}:${s.scope}`)).toEqual(
      ["cognitune-guide:user", "cognitune-guide:project", "cognitune-lens:user", "cognitune-lens:project", "cognitune-cards:user", "cognitune-cards:project"],
    );
    expect(await call("PUT", `/skills/project?project=${p.id}`)).toMatchObject({ installed: true, current: true });
    expect(existsSync(skillPath("cognitune-guide", "project", root))).toBe(true);
    expect(await call("DELETE", `/skills/project?project=${p.id}`)).toMatchObject({ installed: false });
    expect(readdirSync(join(store.home, "archive", "skills"))).toHaveLength(1);
    expect((await api.request("/skills/nope", { method: "PUT" })).status).toBe(400);
    expect((await api.request(`/skills/project?project=${p.id}&skill=cognitune-nope`, { method: "PUT" })).status).toBe(400);
    expect(await call("PUT", `/skills/project?project=${p.id}&skill=cards`)).toMatchObject({ name: "cognitune-cards", installed: true });
    expect(await call("PUT", `/skills/project?project=${p.id}&skill=cognitune-guide`)).toMatchObject({ name: "cognitune-guide", installed: true });
    expect((await call("GET", `/skills?project=${p.id}`)).skills).toEqual(expect.arrayContaining([expect.objectContaining({ name: "cognitune-guide", scope: "project", installed: true })]));
    expect((await api.request("/skills/project", { method: "PUT" })).status).toBe(400);
  });

  it("removed skills: their own Storage row and item, pruned once past the keep time", () => {
    const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
    const root = mkdtempSync(join(tmpdir(), "cognitune-proj-"));
    installSkill("cognitune-guide", "project", { version: "1.0.0", command: "c", root });
    removeSkill("cognitune-guide", "project", { version: "1.0.0", archiveDir: skillArchive(store.home), root });
    expect(usage(store).parts.map((x) => x.name)).toEqual(["removed skills"]);
    expect(items(store).map((x) => x.group)).toEqual(["removed skills"]);
    prune(store);
    expect(readdirSync(skillArchive(store.home))).toHaveLength(1); // just moved: the keep time starts now
    prune(store, Date.now() + (store.settings()["storage.archiveDays"] + 1) * 86_400_000);
    expect(readdirSync(skillArchive(store.home))).toHaveLength(0);
  });
});
