import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { jsonSchema, renderShape } from "./model.js";
import { guideRules } from "./prompts.js";
import { guide } from "./tasks.js";
import type { SkillScope, SkillStatus } from "./types.js";

export type { SkillScope, SkillStatus };

/**
 * The cognitune-guide skill: lets a coding agent write a guide itself and save it with
 * `cognitune guide import`. One file, installed for the user or for one project. Claude Code only.
 */
export const SKILL_NAME = "cognitune-guide";

/**
 * The command that runs this cognitune's cli, whatever started it (npm, npx, the VS Code extension): no PATH needed.
 * The binary that runs this process, by absolute path: under VS Code that is its Electron binary run as Node (the
 * user may have no Node at all), over WSL or SSH the VS Code server's own Node.
 * shortcut: the env prefix is POSIX shell syntax, fine for Claude Code's bash; a Windows cmd agent would need `set`.
 */
export const cliCommand = () => `${process.versions.electron ? "ELECTRON_RUN_AS_NODE=1 " : ""}"${process.execPath}" "${process.argv[1]}"`;

/** The port `cognitune guide import` tries when given none; a server elsewhere writes its port into the skill. */
const DEFAULT_PORT = 4711;

const VERSION_MARK = /cognitune-skill-version: (\S+)/;

/** Where the skill lives: ~/.claude/skills/ for the user, <root>/.claude/skills/ for a project. */
export const skillPath = (scope: SkillScope, root?: string) => {
  if (scope === "project" && !root) throw new Error("a project scope needs the project folder");
  return join(scope === "user" ? homedir() : root!, ".claude", "skills", SKILL_NAME, "SKILL.md");
};

export function skillStatus(scope: SkillScope, version: string, root?: string): SkillStatus {
  const path = skillPath(scope, root);
  if (!existsSync(path)) return { scope, path, installed: false, current: false };
  const found = VERSION_MARK.exec(readFileSync(path, "utf8"))?.[1];
  return { scope, path, installed: true, version: found, current: found === version };
}

/** Writes (or overwrites, as an update) the skill. `command` runs this cognitune's cli, e.g. `node "/x/cli.js"`. */
export function installSkill(scope: SkillScope, o: { version: string; command: string; root?: string; port?: number }): SkillStatus {
  const path = skillPath(scope, o.root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, skillText(o.version, o.port && o.port !== DEFAULT_PORT ? `${o.command} guide import --port ${o.port}` : `${o.command} guide import`));
  return skillStatus(scope, o.version, o.root);
}

/** Moves the skill's folder into `archiveDir` instead of deleting it. */
export function removeSkill(scope: SkillScope, o: { version: string; archiveDir: string; root?: string }): SkillStatus {
  const dir = dirname(skillPath(scope, o.root));
  if (existsSync(dir)) {
    mkdirSync(o.archiveDir, { recursive: true });
    const to = join(o.archiveDir, `${SKILL_NAME}-${scope}-${Date.now()}`);
    try {
      renameSync(dir, to);
    } catch (e) {
      // A project on another drive than the cognitune home (WSL /mnt/c): copy, then take the original away.
      if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
      cpSync(dir, to, { recursive: true });
      rmSync(dir, { recursive: true });
    }
  }
  return skillStatus(scope, o.version, o.root);
}

/** The SKILL.md: when and how, the guide rules the model gets, and the JSON shape from the guide task's schema. */
export function skillText(version: string, importCommand: string): string {
  return `---
name: ${SKILL_NAME}
description: Write a cognitune reading guide for code you wrote, changed or were asked to explain - short notes under the lines that matter - and save it into cognitune with one command. Use after finishing a change, or when asked to "guide", "leave notes in cognitune" or "explain this in cognitune".
---
<!-- cognitune-skill-version: ${version} (installed by cognitune; Settings > Agent skills updates it) -->

# cognitune guide

You write the guide yourself: you know why the code is the way it is. cognitune checks every note
against the code and shows the guide inside the code in its Explore and Changes views.

## Steps

1. Pick the files: the ones you changed, or the ones the user named. Paths are relative to the
   folder you run the command in.
2. Read each file with line numbers. A note's \`line\` is the number in the file as it is now.
   For a change, add \`"diff": {"base": "HEAD", "head": ""}\` (uncommitted work against the last commit;
   use commit ids for base and head to guide a commit range). Then \`line\` is the new file's number;
   give \`"side": "old"\` with the old number only for a deleted line.
3. Write the JSON (shape below) and run, from the project folder:

   \`\`\`
   ${importCommand} - <<'EOF'
   { "title": "...", "summary": "...", "notes": [ ... ] }
   EOF
   \`\`\`

4. It prints a link: give it to the user. If it prints "fix these notes", fix each named note and
   run it again. If it says cognitune is not running, ask the user to start it.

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
