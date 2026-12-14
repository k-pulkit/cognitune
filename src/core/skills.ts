import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { jsonSchema, renderShape } from "./model.js";
import { guideRules } from "./prompts.js";
import { guide } from "./tasks.js";
import type { SkillScope, SkillStatus } from "./types.js";

export type { SkillScope, SkillStatus };

/**
 * Skills that let a coding agent write into cognitune itself: a guide (`guide import`), a lens (`lens import`),
 * review cards (`cards import`). Each is installed on its own, for the user or for one project, in the folders
 * Claude Code, Codex and Copilot read.
 */
export const SKILL_NAME = "cognitune-guide";

export interface SkillDef {
  name: string;
  /** What it lets the agent make, for Settings. */
  what: string;
  text: (version: string, command: string) => string;
}

/** Every skill cognitune installs, in the order Settings shows them. */
export const SKILLS: SkillDef[] = [
  { name: SKILL_NAME, what: "Guides: notes under the lines of code it wrote or changed", text: (v, c) => skillText(v, c) },
];

export const skillDef = (name: string): SkillDef => {
  const d = SKILLS.find((x) => x.name === name);
  if (!d) throw new Error(`no such skill: ${name}`);
  return d;
};

/** The launcher the skill calls: `<cognitune home>/bin/cognitune`. */
export const launcherPath = (home: string) => join(home, "bin", "cognitune");

/**
 * Writes the launcher for the cli and port of this process. Each server start rewrites it, so the skill keeps
 * working after a VS Code update (a new server binary path), a cognitune update (a new extension folder) or a
 * port change. It runs the binary that runs this process, so no Node or PATH is needed: under VS Code that is
 * its Electron binary run as Node, over WSL or SSH the VS Code server's own Node.
 * shortcut: a POSIX sh script, fine for the agents' bash (Claude Code, Codex, Copilot); a Windows cmd agent would need a .cmd twin.
 */
export function writeLauncher(home: string, port: number): string {
  const path = launcherPath(home);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh
# Written by cognitune at each server start: the cli and port of the last server started.
export COGNITUNE_PORT="\${COGNITUNE_PORT:-${port}}"
${process.versions.electron ? "export ELECTRON_RUN_AS_NODE=1\n" : ""}exec "${process.execPath}" "${process.argv[1]}" "$@"
`);
  chmodSync(path, 0o755);
  return path;
}

/** Where Remove moves a skill: `<cognitune home>/archive/skills`. */
export const skillArchive = (home: string) => join(home, "archive", "skills");

const VERSION_MARK = /cognitune-skill-version: (\S+)/;

/**
 * Where the skill lives, one copy per folder agents read: `.claude/skills` (Claude Code) and `.agents/skills`
 * (Codex, Copilot), under the home folder for the user or under <root> for a project.
 */
const FOLDERS = [".claude", ".agents"] as const;

export const skillPaths = (name: string, scope: SkillScope, root?: string) => {
  if (scope === "project" && !root) throw new Error("a project scope needs the project folder");
  return FOLDERS.map((f) => join(scope === "user" ? homedir() : root!, f, "skills", name, "SKILL.md"));
};

/** The first copy: the one shown as the skill's path. */
export const skillPath = (name: string, scope: SkillScope, root?: string) => skillPaths(name, scope, root)[0];

/** Installed if any copy is there; current only if every copy is there at this version (an Update adds a missing one). */
export function skillStatus(name: string, scope: SkillScope, version: string, root?: string): SkillStatus {
  const paths = skillPaths(name, scope, root);
  const found = paths.filter((p) => existsSync(p)).map((p) => VERSION_MARK.exec(readFileSync(p, "utf8"))?.[1]);
  const base = { name, what: skillDef(name).what, scope, path: paths[0], paths };
  if (!found.length) return { ...base, installed: false, current: false };
  return { ...base, installed: true, version: found.find((v) => v !== version) ?? found[0], current: found.length === paths.length && found.every((v) => v === version) };
}

/** Writes (or overwrites, as an update) the skill. `command` runs cognitune's cli: the launcher. */
export function installSkill(name: string, scope: SkillScope, o: { version: string; command: string; root?: string }): SkillStatus {
  const text = skillDef(name).text(o.version, o.command);
  for (const path of skillPaths(name, scope, o.root)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return skillStatus(name, scope, o.version, o.root);
}

/** Moves every copy's folder into one entry under `archiveDir` (`<entry>/claude`, `<entry>/agents`) instead of deleting it. */
export function removeSkill(name: string, scope: SkillScope, o: { version: string; archiveDir: string; root?: string }): SkillStatus {
  const moves = skillPaths(name, scope, o.root).map((p, i) => [dirname(p), FOLDERS[i].slice(1)] as const).filter(([d]) => existsSync(d));
  if (moves.length) {
    const entry = join(o.archiveDir, `${name}-${scope}-${Date.now()}`);
    mkdirSync(entry, { recursive: true });
    for (const [dir, name] of moves) {
      const to = join(entry, name);
      try {
        renameSync(dir, to);
      } catch (e) {
        // A project on another drive than the cognitune home (WSL /mnt/c): copy, then take the original away.
        if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
        cpSync(dir, to, { recursive: true });
        rmSync(dir, { recursive: true });
      }
    }
    // A move keeps the old time; Storage prunes the archive by it, so the keep time starts now.
    const t = new Date();
    utimesSync(entry, t, t);
  }
  return skillStatus(name, scope, o.version, o.root);
}

/** The SKILL.md: when and how, the guide rules the model gets, and the JSON shape from the guide task's schema. */
export function skillText(version: string, command: string): string {
  return `---
name: ${SKILL_NAME}
description: Write a cognitune reading guide for code you wrote, changed or were asked to explain - short notes under the lines that matter - and save it into cognitune with one command. Use after finishing a change, or when asked to "guide", "leave notes in cognitune" or "explain this in cognitune".
---
<!-- cognitune-skill-version: ${version} (installed by cognitune; Settings > Agent skills updates it) -->

# cognitune guide

You write the guide yourself: you know why the code is the way it is. cognitune checks every note
against the code and shows the guide inside the code in its Explore and Changes views.

## Steps

1. Pick the files: the ones you changed, or the ones the user named. Write every path relative to the
   folder you run the command in, whatever project \`--project\` names: cognitune maps them to it.
2. Read each file with line numbers. A note's \`line\` is the number in the file as it is now.
   For a change, add a \`diff\`: \`{"base": "HEAD", "head": ""}\` is the working tree (staged and unstaged
   changes) against the last commit; \`"head": "STAGED"\` is only what is staged (what \`git commit\` takes);
   commit ids for both guide a commit range. The diff is taken in the git repo that holds the folder you
   run the command in (or \`"repo"\`, a folder path, inside the diff). Every file must be in that diff. Then \`line\` is the new
   file's number; give \`"side": "old"\` with the old number only for a deleted line.
3. Write the JSON (shape below) to a file and keep it, for example \`/tmp/cognitune-guide-<topic>.json\`.
4. Find out which cognitune project it goes into: ask the user unless they said, or unless only one
   open project holds this folder. Then run, from the project folder:

   \`\`\`
   "${command}" guide import /tmp/cognitune-guide-<topic>.json [--project <id or folder>]
   \`\`\`

5. It prints the project it saved into and a link: give both to the user. Other answers:
   - "more than one open project holds this folder": it lists them; ask the user which, naming each by its
     quoted name and folder (what they see in cognitune), not its id; then add \`--project <id>\`.
   - "fix these notes": fix each named note in the file and run the same command again.
   - "cognitune is not running": ask the user to start it, then run the same command again.

## Change or remove a guide

- \`"${command}" guide list\` shows the project's guides: id, title, notes, and whether the code changed since.
- To update one (the code changed, or the user wants a note changed): \`"${command}" guide show <id> >
  /tmp/cognitune-guide-<topic>.json\` prints it in the shape below, paths from your folder. Edit the file (lines
  are the numbers in the files as they are now), then \`"${command}" guide import <file> --update <id>\`. It
  replaces that guide; its lens and the user's questions move to the new one. Send every note, not only the
  changed ones.
- \`"${command}" guide delete <id>\` moves a guide and its lens to the cognitune archive. Delete only when the
  user asks.

If you also leave notes elsewhere (review cards, a session tool), do not copy them here: write these for a
reader who is new to this code.

## How to write the notes

These rules and the shape below are the ones cognitune gives its own model: "a line that is shown", "the
right column" and "the FILE header" mean the file and the line numbers as you read them.

${guideRules("files")}

## JSON shape

Optional top-level fields besides these: \`files\` (default: the files your notes name) and \`diff\`.

\`\`\`
${renderShape(jsonSchema(guide("files")))}
\`\`\`
`;
}
