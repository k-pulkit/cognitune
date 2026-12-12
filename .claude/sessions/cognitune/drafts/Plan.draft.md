# Plan (draft): new Phase 6

Status: APPROVED 2026-12-12 (picks: D1 C, D2 B, D3 A); applied to Plan.md.
`Plan.md`. The header of `Plan.md` (goal, repos, mode `loop`) does not change.

Open markers: 3 [DECIDE]. After approval, session-design writes `design/agent-guides.md`
(import shape, checks, skill text, installer) and the `design:` links are added to the steps.

## Phase 6 — Agent-written guides

- [ ] Step 1 [build]: import endpoint: the agent sends its own notes for a set of files; cognitune checks each anchor with the existing note checks, saves a normal guide (same key, so stale marks and Related work) and returns the link or the rejected notes — why: new logic; a weak check puts notes on wrong lines. design: (agent-guides § Import, to come)
- [ ] Step 2 [build]: `cognitune guide import <file|->` CLI: finds the running server and the project for the current folder, posts the notes, prints the link or each rejection, non-zero exit on rejects — why: new command, error paths. design: (agent-guides § CLI, to come)
- [ ] Step 3 [build]: the `cognitune-guide` skill text for Claude (when to run, how to write notes, the JSON shape, version and command path stamped in) and one installer behind status/install/update/remove (remove archives), user or project scope, plus `cognitune skills ...` — why: file writes outside the repo. design: (agent-guides § Skill and installer, to come)
- [ ] Step 4 [build]: web: an "Agent skills" section in Settings (status, Install/Update/Remove, scope), an update dot when the installed skill is older, and a one-time hint after the first guide — why: new screen parts on the installer. design: (agent-guides § Install points, to come)
- [ ] Step 5 [build]: VS Code: an "Agent skills" row in the Actions pane (status, quick pick for agent and scope), "Install agent skills" in the pane's menu next to Restart server, and the bundled cli.js path written into the skill — why: extension wiring plus the path. design: (agent-guides § Install points, to come)
- [ ] Step 6 [quick]: docs: README section, a Help page section, CHANGELOG entry — why quick: docs only.

## Open choices

[DECIDE] D1 — A guide import arrives for a selection that already has a guide.
  A. Replace it.
  B. Keep both; the newest shows by default.
  C. Replace it, but carry over the reader's own notes and questions from the old one.
  Pick hidden: write your A: line, then open Plan.picks.md.
  A:

[DECIDE] D2 — `cognitune guide import` runs and no server is up.
  A. Start one in the background, then import.
  B. Stop with a clear message ("start cognitune first").
  C. Import straight into the store with no server (the CLI opens the store itself).
  Pick hidden: write your A: line, then open Plan.picks.md.
  A:

[DECIDE] D3 — Release points.
  A. One release at the end (0.12.0).
  B. Two: after step 2 (import + CLI, usable by hand) and at the end.

## Kept out of this phase (to Session.md § Later on approval)

- Codex and Copilot skills: their instruction-file formats need checking first.
- An MCP tool wrapper over the same endpoint, if agents keep sending bad JSON.
