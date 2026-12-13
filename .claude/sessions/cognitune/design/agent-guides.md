# Agent-written guides

Status: planned 2026-12-12. Plan: Phase 6.

## Overview

The coding agent that just wrote or read some code writes the guide notes itself and hands them to
cognitune, which checks them and saves a normal guide.

- **Who it's for:** someone working with Claude Code, Codex or Copilot who wants the agent's
  "why" for each line in cognitune, without a second model call.
- **How we'll know it worked:** after a step, the agent runs one command, and the guide opens in
  Explore or Changes with every note on the right line; a bad note comes back as a clear error.

## Import

- The agent sends the same JSON the `guide` model task returns (`T.guide` in `src/core/tasks.ts`):
  `title`, `summary`, `notes[]`, optional `route` and `order`. Plus the selection: `files` (default:
  the files the notes name) and an optional `diff`.
- Checked with the task's own zod schema, then placed with `placeNotes`, exactly like a model reply.
- Strict: any note `placeNotes` would drop (unknown file, line not shown, empty text, two notes on
  one line) fails the whole import with one line per note. The agent fixes and sends again.
- Saved through the same save path as a model guide: same key, so "code changed" marks, Related and
  Library work. An older guide for the same key is replaced and the reader's own notes and questions
  carry over (`carryReader`).
- No model is needed: the route runs without an agent and is not a job (it is fast).
- Route: `POST /api/projects/:pid/guides/import` → the guide view, or 400 with the reasons.

## CLI

- `cognitune guide import [file|-] [--port n]`: reads the JSON (stdin by default), opens the project
  for the current folder (`POST /api/projects {root}`), posts the import, prints the guide URL.
- No server on the port: exits 1 with "cognitune is not running; start it with `cognitune` or from
  VS Code". Rejected notes: printed one per line, exit 1.

## Skill and installer

- One skill, `cognitune-guide`: when to run, how to write notes, the command. The JSON shape in it
  is generated from `T.guide`'s schema at install time, so it never drifts from the checks.
- The skill stamps the cognitune version and the exact command (the bundled `cli.js` path when
  installed from VS Code).
- One installer in the core: status, install/update, remove (moves the folder to the cognitune
  archive). Scope: user (`~/`) or project (`<root>/`); each install writes `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex, Copilot), and status is current only when both copies are.

## Install points

- Web Settings: an "Agent skills" card with status, Install/Update/Remove, scope.
- VS Code: an "Agent skills" row in the Actions pane and "Install agent skills" in its ··· menu next
  to Restart server; both call the server's installer.
- CLI: `cognitune skills install|status|remove [--project]`.
- A one-time hint after the first guide; an update dot when the installed skill is older.

## Tests

- Import: a good set saves a guide with the right key; a bad line, a bad file and an empty text each
  fail with their reason; a second import replaces the first and keeps a reader note.
- CLI: no server → message and exit 1 (smoke or a small spawn test).
- Installer: install, status "installed", version bump → "out of date", remove → archived.
