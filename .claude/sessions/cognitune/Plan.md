# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 10 — Model pickers from each backend

- [x] Step 1 [build]: a folder that is not a git repo lists each git repo inside it with `git ls-files` (its .gitignore, no `.claude/worktrees` copies), and a tree cut at the file cap says so — why: a 17,860-file worktree hid every repo after `ios-app-idea` (user report). Outcome 2026-12-13: commit 003d00d; the user's Dev folder 20,008 capped -> 2,263 files, all repos.
- [ ] Step 2 [build]: `GET /api/agent/models?provider=` lists the models a backend accepts: Codex from `codex debug models` (visible ones, by priority), API key from `/v1/models`, Claude Code from its aliases, Copilot `auto` plus a Test call for a typed name; kept until restart, with the source and any error — why: new CLI calls, parsing and fallbacks. design: [model-picker § Listing](design/model-picker.md#listing)
- [ ] Step 3 [build]: Settings model fields become pickers fed by Step 2: the writer model for each backend, the plan model only for Claude Code and the API, still free to type any name (a "not in the list" hint), a refresh, and Test for Copilot, built on the `COPILOT_MODELS` suggestions from ef467f0 — why: new UI state and per-backend rules. design: [model-picker § Settings](design/model-picker.md#settings)
- [ ] Step 4 [quick]: Help, README and CHANGELOG lines for the pickers and the tree fix — why quick: text only.
