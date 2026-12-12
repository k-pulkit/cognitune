# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 6 — Agent-written guides

- [x] Step 1 [build]: import endpoint: the agent sends its own notes for a set of files; cognitune checks each anchor with the existing note checks, saves a normal guide (same key, so stale marks and Related work) and returns the link or the rejected notes — why: new logic; a weak check puts notes on wrong lines. design: [agent-guides § Import](design/agent-guides.md#import) Outcome 2026-12-12: commit d289d3a, 184 tests.
- [x] Step 2 [build]: `cognitune guide import <file|->` CLI: finds the running server and the project for the current folder, posts the notes, prints the link or each rejection, non-zero exit on rejects — why: new command, error paths. design: [agent-guides § CLI](design/agent-guides.md#cli) Outcome 2026-12-12: commit fedc237, 189 tests.
- [x] Step 3 [build]: the `cognitune-guide` skill text for Claude (when to run, how to write notes, the JSON shape, version and command path stamped in) and one installer behind status/install/update/remove (remove archives), user or project scope, plus `cognitune skills ...` — why: file writes outside the repo. design: [agent-guides § Skill and installer](design/agent-guides.md#skill-and-installer) Outcome 2026-12-12: commit 2438217, 192 tests.
- [x] Step 4 [build]: web: an "Agent skills" section in Settings (status, Install/Update/Remove, scope), an update dot when the installed skill is older, and a one-time hint after the first guide — why: new screen parts on the installer. design: [agent-guides § Install points](design/agent-guides.md#install-points) Outcome 2026-12-12: commit e294f73, smoke ok.
- [x] Step 5 [build]: VS Code: an "Agent skills" row in the Actions pane (status, quick pick for agent and scope), "Install agent skills" in the pane's menu next to Restart server, and the bundled cli.js path written into the skill — why: extension wiring plus the path. design: [agent-guides § Install points](design/agent-guides.md#install-points) Outcome 2026-12-12: commit 421354a, vsix builds.
- [~] Step 6 [quick]: docs: README section, a Help page section, CHANGELOG entry — why quick: docs only.
