import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { UserError } from "./errors.js";
import { jsonSchema, renderShape } from "./model.js";
import { guideRules, lensSystem } from "./prompts.js";
import { guide, lens } from "./tasks.js";
import { GUIDE_MIN_NOTES } from "./guide-source.js";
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
  { name: "cognitune-lens", what: "Lenses: an explanation it gave you, kept as a lesson tied to the code", text: (v, c) => lensSkillText(v, c) },
  { name: "cognitune-cards", what: "Cards: traps and facts worth keeping, into your spaced review", text: (v, c) => cardsSkillText(v, c) },
];

/** A skill by its full name or short one ("lens" or "cognitune-lens"); a UserError names the ones there are. */
export const skillDef = (name: string): SkillDef => {
  const d = SKILLS.find((x) => x.name === name || x.name === `cognitune-${name}`);
  if (!d) throw new UserError(`no such skill: ${name} (${SKILLS.map((x) => x.name.replace(/^cognitune-/, "")).join(", ")})`);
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

First check that \`command -v cognitune\` prints a path (see "Which cognitune" below).

1. Pick the files: the ones you changed, or the ones the user named. Write every path relative to the
   folder you run the command in, whatever project \`--project\` names: cognitune maps them to it.
2. Read each file with line numbers. A note's \`line\` is the number in the file as it is now.
   For a change, add a \`diff\`: \`{"base": "HEAD", "head": ""}\` is the working tree (staged and unstaged
   changes) against the last commit; \`"head": "STAGED"\` is only what is staged (what \`git commit\` takes);
   commit ids for both guide a commit range. The diff is taken in the git repo that holds the folder you
   run the command in (or \`"repo"\`, a folder path, inside the diff). Every file must be in that diff. Then \`line\` is the new
   file's number; give \`"side": "old"\` with the old number only for a deleted line.
3. Build the JSON (shape below). You send it on stdin, so no file is needed; if you keep one, keep it in the
   project folder's ignored files or your own scratch folder, not in \`/tmp\` (an agent may not reach it).
4. Find out which cognitune project it goes into: ask the user unless they said, or unless only one
   open project holds this folder (if you cannot ask, add \`--project <the project folder>\`). Then run,
   from the project folder:

   \`\`\`
   cognitune guide import [--project <id or folder>] <<'JSON'
   <the JSON>
   JSON
   \`\`\`

5. It prints the project it saved into and a link: give both to the user. Other answers:
   - "more than one open project holds this folder": it lists them; ask the user which, naming each by its
     quoted name and folder (what they see in cognitune), not its id; then add \`--project <id>\`.
   - "fix these notes": fix each named note and run the same command again.
   - "cognitune is not running": see "Which cognitune" below.

${whichCognitune(command)}

## Change or remove a guide

- \`cognitune guide list\` shows the project's guides: id, title, notes, and whether the code changed since.
- To update one (the code changed, or the user wants a note changed): \`cognitune guide show <id>\` prints it
  in the shape below, paths from your folder. Change it (lines are the numbers in the files as they are now)
  and send it on stdin to \`cognitune guide import --update <id>\`. It
  replaces that guide; its lens and the user's questions move to the new one. Send every note, not only the
  changed ones.
- \`cognitune guide delete <id>\` moves a guide and its lens to the cognitune archive. Delete only when the
  user asks.

If you also leave notes elsewhere (review cards, a session tool), do not copy them here: write these for a
reader who is new to this code.

## How to write the notes

These rules and the shape below are the ones cognitune gives its own model: "a line that is shown", "the
right column" and "the FILE header" mean the file and the line numbers as you read them. The note count is for
a typical selection: a short file needs fewer (at least ${GUIDE_MIN_NOTES}); never add a note only to reach a number.
Where they speak of "term cards" or "the word budget you are given", skip it: those are for other cognitune pages.

${guideRules("files")}

## When the code spans files

You know how a call travels through the code you wrote; the reader does not. Make \`order\` and \`route\`
follow that path, so reading the guide in order is a walk through the flow:

- Start where it begins: the entry point (a route, a command, an event handler, the public function), not the
  file you changed most.
- Then each file in the order a call reaches it. Each \`why\` says what hands over to it ("then: the handler
  calls this to check the input"), not what the file is ("validation").
- Shared types, helpers and config come where the flow first needs them; tests last.
- Put a \`links\` entry on the line that hands over to the next file (the call, the import used), pointing at the
  note where the flow picks up there.
- The summary names the path in one sentence: "a request enters at \`routes/x.ts:12\`, is checked in
  \`check.ts\`, then saved by \`store.ts\`".

## JSON shape

Optional top-level fields besides these: \`files\` (default: the files your notes name) and \`diff\`.

\`\`\`
${renderShape(jsonSchema(guide("files")))}
\`\`\`
`;
}

/** The cognitune-lens SKILL.md: when an explanation is worth keeping, the lens rules the model gets, and the JSON shape. */
export function lensSkillText(version: string, command: string): string {
  return `---
name: cognitune-lens
description: Save an explanation of this project's code into cognitune as a lens - a short lesson tied to the files and lines it explains - with one command. Use when the user asks you to explain how some code works ("explain X", "how does Y work", "walk me through Z") or when you explained a concept in this code that is worth keeping, and when asked to "save this as a lens" or "put this in cognitune".
---
<!-- cognitune-skill-version: ${version} (installed by cognitune; Settings > Agent skills updates it) -->

# cognitune lens

An explanation you give in chat is gone once the chat scrolls away. A lens keeps it in cognitune, next to the
code it explains: the user can reread it, quiz themselves on it, and see when the code changes under it.
cognitune checks every file and line you cite; it calls no model of its own.

## When

- The user asked you to explain how some code in this project works: answer in chat as usual, then save it.
- While working, you explained an idea the user will need again (why this cache is keyed this way, how the
  retries back off): offer to save it, and save it on a yes.
- Not for general knowledge with no code in this project ("what is a WeakMap"): a lens explains this
  project's code. If the idea shows up here, explain it through the place it is used.

## Steps

First check that \`command -v cognitune\` prints a path (see "Which cognitune" below).

1. Read the files with line numbers. Write every path relative to the folder you run the command in.
2. Build the JSON (shape below); you send it on stdin, so no file is needed. Set \`question\` to
   what the user asked, in their words. Every deep dive names its \`file\` and the lines it explains
   (\`startLine\`, \`endLine\`, 3-25 lines; or one \`line\`); the page shows those lines next to your text. Check
   the file's length (\`wc -l\`) before you cite its last lines: a line past the end is refused.
3. Find out which cognitune project it goes into: ask the user unless they said, or unless only one open
   project holds this folder (if you cannot ask, add \`--project <the project folder>\`). Then run, from the
   project folder:

   \`\`\`
   cognitune lens import [--project <id or folder>] <<'JSON'
   <the JSON>
   JSON
   \`\`\`

4. It prints the project and a link: give both to the user. Other answers:
   - "fix these and send the lens again": fix each named line or file and run the same command again.
   - "more than one open project holds this folder": ask the user which, by the quoted names it lists,
     then add \`--project <id>\`.
   - "cognitune is not running": see "Which cognitune" below.

${whichCognitune(command)}

## Change or remove a lens

- \`cognitune lens list\` shows the project's lenses (yours are marked "by an agent").
- \`cognitune lens show <id>\` prints one in the shape below; change it and send it on stdin to
  \`cognitune lens import --update <id>\`, which replaces it (it stays on the user's shelf).
- \`cognitune lens delete <id>\` moves it to the cognitune archive. Only when the user asks.

## How to write it

These are the rules cognitune gives its own model. "The input" and "the numbers before |" mean the files and
line numbers as you read them; "the term cards" are the \`concepts\`, and the word budget is the one in the
first paragraph. The limits on each field in the shape below come first: keep it as short as the question
allows, since a lens is read in a few minutes.

${lensSystem("standard")}

## JSON shape

Besides these: \`question\` (the question it answers; default: the title) and \`files\` (default: the files the
deep dives and concepts cite). The shape marks a deep dive's \`file\` and lines optional, but here they are
required: every deep dive cites its \`file\` with \`startLine\` and \`endLine\` (or one \`line\`).

\`\`\`
${renderShape(jsonSchema(lens()))}
\`\`\`
`;
}

/** The cognitune-cards SKILL.md: when a card is worth making, how to write one, and the command. */
export function cardsSkillText(version: string, command: string): string {
  return `---
name: cognitune-cards
description: Add review cards to cognitune - short question and answer pairs tied to this project's code, which come back in the user's spaced review - with one command. Use when a trap, an edge case or a fact about this code came up that the user will need again (something that surprised you or them, a rule that is easy to break), or when asked to "make cards", "add flashcards" or "put this in my review".
---
<!-- cognitune-skill-version: ${version} (installed by cognitune; Settings > Agent skills updates it) -->

# cognitune cards

A card is one question with its answer. cognitune shows it again in the user's review, spaced out so it
sticks. You write the cards; cognitune checks any file and line you cite and calls no model of its own.

## When

- Something in this code surprised you or the user, or nearly broke: a trap, an edge case, an order that
  matters, a value that must stay in step with another.
- A fact the user will need again while working here (where a rule lives, what a flag really does).
- Offer, then add them on a yes; add them straight away when the user asked for cards. A few good cards beat
  many: 1-5 for one piece of work.
- Not for what the code says plainly, and not for general knowledge with nothing in this project.

## How to write a card

- One idea per card. The front asks for it, the back gives it.
- The front is a question the user could answer from memory: "Where is the retry cap set, and why not in
  the worker?", not "Retries".
- The back answers in 1-3 sentences and says why, not only what: the reason is what makes it stick.
- Put identifiers and file names in backticks. Cite the place with \`file\` and \`line\` (relative to the folder
  you run the command in) when there is one: review then links to it. Take the line from the file read with
  line numbers (\`cat -n\`), never by eye.

## Steps

First check that \`command -v cognitune\` prints a path (see "Which cognitune" below).

1. Build the JSON (you send it on stdin, so no file is needed):

   \`\`\`
   {"cards": [
     {"front": "the question", "back": "the answer and why", "file": "relative/path", "line": 42}
   ]}
   \`\`\`

   \`file\` and \`line\` are optional; a \`line\` needs its \`file\`. A front is cut at 2,000 characters and a back
   at 4,000; keep both far shorter (a question, then 1-3 sentences).
2. Find out which cognitune project they go into: ask the user unless they said, or unless only one open
   project holds this folder (if you cannot ask, add \`--project <the project folder>\`). Then run, from the
   project folder:

   \`\`\`
   cognitune cards import [--project <id or folder>] <<'JSON'
   <the JSON>
   JSON
   \`\`\`

3. It says how many cards it added and which it skipped (the user already has a card with that front on that
   file). Tell the user both. Other answers:
   - "fix these and send the cards again": fix each named card and run the same command again; nothing was saved.
   - "more than one open project holds this folder": ask the user which, by the quoted names it lists,
     then add \`--project <id>\`.
   - "cognitune is not running": see "Which cognitune" below.

The user edits or removes cards in cognitune's Review page.

${whichCognitune(command)}
`;
}

/**
 * How the command finds the running cognitune, for every skill. Agents left to themselves curl ports, read lsof or
 * guess; the cli already finds the server, and `status` says which ones run.
 */
function whichCognitune(command: string): string {
  return `## Which cognitune

Run it by name, \`cognitune\`: installing this skill put it on the user's PATH. Check once with
\`command -v cognitune\`. If that prints nothing (a shell started before the install), use the full path
\`"${command}"\` in its place in every command of this skill; if your tools refuse to run a program outside your folders,
ask the user to open a new terminal (or restart you) so \`cognitune\` is found, rather than retrying.

The command finds the running cognitune itself: the one started last, else another running one that has
this folder open. Do not look for its port yourself (no curl, lsof or guessed ports), and do not call its
HTTP API: use the command.

- "cognitune is not running": run \`cognitune status\`. It lists the running cognitune servers with their
  port and open projects. If one has this project open, run the same command again with \`--port <n>\`.
  If none runs, ask the user to start cognitune (from VS Code, or \`cognitune\` in the project folder),
  then run the same command again.
- Always run the command from the project folder (or give \`--project\`): that is how it picks the server
  and the project.
`;
}
