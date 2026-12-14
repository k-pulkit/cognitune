# Agent skills

How coding agents (Claude Code, Codex, Copilot) write into cognitune themselves: a guide, a lens or review
cards, each with its own skill and its own import command. cognitune checks everything against the code and
calls no model.

## Overview

For someone who works with a coding agent. What the agent knows while it works (why the code is this way, an
explanation it just gave, a trap it hit) lands in cognitune tied to the code, instead of in chat scrollback.
It worked when an explanation from the agent shows as a lens in the Library and its gotchas come up in review.

| Skill | Command | Makes |
|---|---|---|
| `cognitune-guide` | `guide import` | notes under the lines of code it wrote or changed |
| `cognitune-lens` | `lens import` | a lens from an explanation it gave |
| `cognitune-cards` | `cards import` | review cards for traps and facts worth keeping |

## Installer

`SKILLS` in `src/core/skills.ts` lists each skill: its name, its SKILL.md text. Install, update, status and
remove take the skill's name; each skill keeps its own folder (`.claude/skills/<name>`, `.agents/skills/<name>`)
and version mark. `SkillStatus` gains `name`.

- `GET /api/skills` lists every skill for you, and for the project with `?project=`.
- `PUT` / `DELETE /api/skills/:scope?skill=<name>`; no `skill` means `cognitune-guide` (older clients).
- `cognitune skills [status|install|remove] [--project] [--skill guide|lens|cards]`: no `--skill` means all.
- Settings > Agent skills: one row per skill (what it makes), a column for you and one for this project,
  status and Install / Update / Remove in each cell; "Install all" installs every missing or old skill for you.
  The agents found (CLI) show once, above the table.
- The hint under a first guide looks at the guide skill only.

## Lens import

`POST /api/projects/:pid/lenses/import { files?, reply, update? }`, `cognitune lens import <file.json>
[--project] [--update <id>]`, plus `lens list`, `lens show <id>` (the lens in the import shape, paths from
your folder) and `lens delete <id>` (to the archive).

- The reply is checked with the lens task's own schema (`T.lens()`): `title`, `tldr`, `summary`,
  `deepDives` (min 1) required; `concepts`, `intuition`, `whyItMatters`, `gotchas`, `nextSteps` optional; plus
  `question` (the question it answers; default: the title).
- Files: `files`, else every file the deep dives, concepts and next steps cite. At least one, each inside the
  project and existing: a lens always cites project code.
- Every cited file must exist and every line (`line`, `startLine`-`endLine`) be inside it. Problems come back
  as one list ("fix these and send the lens again"), as for guides.
- Saved like a made lens: `kind: "custom"`, `fileHashes` (so "code changed" shows later), `by: "agent"`.
  `--update` replaces that lens (the old one is archived).

## Lens skill

When: the user asked "explain X" about this code, or the agent explained something worth keeping while it
worked. Steps: read the files with line numbers, write the JSON (shape from the lens schema), run the
command, give the user the link; on "fix these", fix and run again. It explains with the project's code:
every deep dive cites a file and its lines.

## Cards

`POST /api/projects/:pid/cards/import { cards: [{ front, back, file?, line? }] }`, `cognitune cards import
<file.json> [--project]`.

- Each card: `front` (a question or cue), `back` (the answer, 1-3 sentences), optional `file` and `line`
  (checked like a lens's). Saved as `kind: "own"` with a new review state, so it comes up in review.
- A card with the same front (case and spaces ignored) and file as one already there is skipped; the
  answer lists what was added and what was skipped.
- The `cognitune-cards` skill: when a trap, an edge case or a fact the user will need again came up; one idea
  per card; the back says why, not only what.

## Tests

- Installer: each skill installs, reports and removes on its own; "all" covers the three; old `?` without
  `skill` acts on the guide.
- Lens import: a good reply is saved with hashes; a bad line, a missing file or no file at all are refused
  with the list; `--update` replaces.
- Cards import: added, duplicates skipped, a bad line refused.
- Smoke: Settings shows three skills and installs one; a lens imported through the API shows in the Library.
