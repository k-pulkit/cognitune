# PlanDone — cognitune

Append-only archive of finished phases.

## Phase 0 — Before this session
- [x] Step 1 [quick]: releases up to 0.7.0, including language servers in the editors — why quick: history only, the record is CHANGELOG.md. design: [language servers](design/language-servers.md). Outcome 2026-12-07: 0.7.0 released, commit 8224dc5

## Phase 1 — Model calls
- [x] Step 1 [build]: one box for model JSON: native `--json-schema` with the Claude CLI, prompted parse and retry otherwise — why: native output where a backend has it. design: [structured output](design/structured-output.md). Outcome 2026-12-07: commit 54bacb7
- [x] Step 2 [build]: one task object per task (prose plus zod schema); prompt shape, JSON Schema, check and type all come from it — why: the old design let schemas and prompts drift. design: [model calls](design/model-calls.md#as-built). Outcome 2026-12-07: commit 305e904, 114 tests pass, real Claude CLI runs native and prompted
- [x] Step 3 [quick]: release 0.7.1 — why quick: version bump and changelog. Outcome 2026-12-09: npm, Marketplace and GitHub release, commit b681f99

## Phase 2 — Guide

- [x] Step 1 [build+hole]: the guide task and schema, the `Guide` types, the `guides` store collection and the `guide()` service that checks and places the model's notes — why: new logic; a wrong check puts notes on wrong lines. design: [guide § Components](design/guide.md#components) Outcome 2026-12-09: commits 01f41c5 and 22b8990, 136 tests pass, bug review 6 fixed
- [x] Step 2 [build]: the selection key and the routes: find a guide by key, start the job, read, delete, shelf — why: wiring in the walk routes' pattern, plus the key. design: [guide § The cache key](design/guide.md#the-cache-key) Outcome 2026-12-09: commit 39f1cae, 143 tests pass, bug review 5 fixed
- [x] Step 2b [build]: a note's title, weight and flags and the guide's file order in the task schema, the prompt, the note placing and the fake agent; guides saved before still load — why: the new look needs data the model must write. design: [guide § Data](design/guide.md#data) Outcome 2026-12-09: commit cb3fb79, 149 tests pass, bug review 8 fixed
- [x] Step 3 [build]: Changes: the Guide tile after Lens, Notes as a wide button, notes in the diff as foldable rows coloured by weight with flags, the Notes switch with fold all and unfold all, counts in the tree — why: new screen parts on known components. design: [guide § How a note looks](design/guide.md#how-a-note-looks) Outcome 2026-12-09: commit ccfc42e, 150 tests and the browser smoke test pass, bug review 7 fixed
- [x] Step 3b [quick]: clean up the guide code: the guide service in its own file with the diff and files halves split, one hook for the guide view, the scroll without polling, shared weight and flag lists, a parser beside `numberedPatch`, `GuidePanel` in its own file — why quick: no behavior change; proof is the same tests and smoke test passing. Outcome 2026-12-09: commit 8c406b6, 150 tests and the browser smoke test pass unchanged
- [x] Step 7 [build]: Explore: a guide for ticked files, with notes drawn between pieces of the file view — why: same data, a second place to draw it. design: [guide § Components](design/guide.md#components) Outcome 2026-12-10: commit 4c2d904, 150 tests and the browser smoke test pass, bug review 4 fixed
- [x] Step 4b [build]: steer, depth and brief for the guide: a steer box and a Light/Standard/Thorough scale on the Guide tab, both in the prompt and saved with the guide, kept by "Make again"; the summary becomes "What this change does" with a 3-5 sentence brief — why: the lens's steer and depth pattern on a new task. design: [guide § Steer, depth and brief](design/guide.md#steer-depth-and-brief) Outcome 2026-12-10: commit dff7a73, 152 tests and the browser smoke test pass, bug review 3 fixed
- [x] Step 4c [build]: "Make a lens" on the Guide tab: a lens of the same files and diff with the guide as context, linked both ways (`guide.lensId`, `lens.guideId`), with links between the two pages — why: new link between two saved kinds. design: [guide § Linked lens](design/guide.md#linked-lens) Outcome 2026-12-10: commit 9359ee2, 153 tests and the browser smoke test pass, bug review 8 fixed; the guide-delete cascade and the open-in-selection link came forward from Step 5
- [x] Step 4 [build]: the action panel's Guide tab: the legend with counts and the weight filter, the files in review order,, the map of linked notes, and the "code changed since" line with Update when the selection has a guide for older code — why: wiring on top of step 3. design: [guide § How a note looks](design/guide.md#how-a-note-looks) Outcome 2026-12-10: commit 8a5195a, 154 tests and the browser smoke test pass, bug review 5 fixed
- [x] Step 8 [build]: keep notes after an edit: find each note's line again by its text, and send only changed files back to the model — why: new logic; a wrong match moves a note to the wrong line. design: [guide § The cache key](design/guide.md#the-cache-key) Outcome 2026-12-10: commit d237b07, 156 tests and the browser smoke test pass, bug review 8 fixed
- [x] Step 5 [build]: Library: the Guides tab with shelved and unshelved views like the other kinds, a row per guide with its scope, the "code changed since" mark, the linked lens nested under its guide, deleting a guide deletes its lens, the shelving model given the guide's summary, opening a row back into its selection — why: the Library's existing tab and shelf pattern. design: [guide § Shelves](design/guide.md#shelves) Outcome 2026-12-10: commit d6e4352, 159 tests and the browser smoke test pass, bug review 9 fixed (1 cost noted)
- [x] Step 12 [build]: the Guide pane at narrow widths: legend, file order, map and the make form wrap and stay readable when the right pane is narrow — why: a layout bug the user saw; checked in the browser at a narrow width. design: [guide § How a note looks](design/guide.md#how-a-note-looks) Outcome 2026-12-10: commit 66c71de, 159 tests and the browser smoke test pass, bug review 6 fixed; the linked brief and folding steer added at the user's request
- [x] Step 10 [build]: ask on a selection or a note: the ask task and prompt, `asked` and `thread` on notes, the two ask routes, and asked notes and threads kept by Update and Make again — why: new logic; a wrong carry-over loses the reader's questions. design: [guide § Ask while reading](design/guide.md#ask-while-reading) Outcome 2026-12-10: commit 1e0cdb9; 165 tests, smoke ok; review 6 of 8 fixed.
- [x] Step 11 [build]: the ask parts on screen: "Ask about these lines" on a selection in Changes and Explore, the "Ask about this" box and thread on a note, the "you asked" mark and range bar — why: new screen parts on the Revise selection pattern. design: [guide § Ask while reading](design/guide.md#ask-while-reading) Outcome 2026-12-10: commit 1dfbf81; 165 tests, smoke ok with ask checks; review 5 of 5 fixed.
- [x] Step 6 [quick]: release the Changes and Library parts — why quick: changelog and a version bump. Outcome 2026-12-10: folded into one release with Step 9, 0.9.0 (commit 42eb2fd)
- [x] Step 9 [quick]: help text, changelog and release — why quick: docs and a version bump. Outcome 2026-12-10: Guide section in Help, changelog, release 0.9.0 (commit 42eb2fd, tag v0.9.0)

## Phase 3 — Big guides

- [x] Step 1 [build]: guides on more than 4,000 lines of files: a file map in the prompt that a reading agent opens itself, limits of 50 files and 40,000 lines, a longer time limit, and the files with no notes listed on the Guide tab; tested with real agent calls — why: new prompt mode and limits; a wrong line count puts notes on wrong lines. design: [guide § Big selections](design/guide.md#big-selections) Outcome 2026-12-11: commit 7d71e2a; 174 tests, smoke ok; real Claude run: 6,139 lines, 12 notes all on real lines; review 5 of 5 fixed
- [x] Step 2 [build]: "Refine the selection" on the Guide tab: a quick model pass picks the ticked files that matter for the steer, and the reader keeps or edits that pick before making the guide — why: new model task and a new step in the make form. design: [guide § Big selections](design/guide.md#big-selections) Outcome 2026-12-11: commit 99d2bc7; 178 tests, smoke ok; real Claude refine picked 6 of 18 files, guide on them 13 notes all on real lines; review 7 of 7 fixed

## Phase 4 — Cleanup

- [x] Step 1 [build]: safety fixes: no lost updates after model calls, corrupt JSON kept aside, JSON-only writes against cross-site requests, the static path check, agent temp folders — why: data loss and a local security hole. design: [cleanup § Safety](design/cleanup.md#safety) Outcome 2026-12-11: commit 38bda9e; 181 tests, smoke ok; review 4 of 5 fixed
- [x] Step 2 [build]: typed user errors instead of message regexes, one 404 wording, `need()` and `item()` guards — why: wrong status codes today (404 for a missing CLI). design: [cleanup § Errors](design/cleanup.md#errors) Outcome 2026-12-11: commit e71b564; 182 tests, smoke ok; review 1 of 2 fixed (other kept on purpose)
- [x] Step 3 [quick]: split `services.ts` by area with shared cleaning helpers and typed shelf access; fix the double-saving shelf quiz — why quick: no behaviour change; proof is the same tests and smoke run. design: [cleanup § Server core](design/cleanup.md#server-core) Outcome 2026-12-11: commits 2fb2a8b and 6f8a593; 178 tests and smoke unchanged; the smaller helpers and typed shelf access are left for later
- [x] Step 4 [quick]: split `app.ts` into route files with `jobRoute` and `crud` helpers, `/related` in services, shared CLI agent code — why quick: no behaviour change. design: [cleanup § Routes and agents](design/cleanup.md#routes-and-agents) Outcome 2026-12-11: commit 6fcb476; 179 tests and smoke pass; jobRoute and body checks left for later
- [x] Step 5 [build]: web: one selection popover hook, `useDismiss`, `useElapsed`, `JobStatus` — why: shared UI behaviour, checked in the browser. design: [cleanup § Web app](design/cleanup.md#web-app) Outcome 2026-12-11: commit ee700a7; 179 tests, smoke ok with 2 new checks; review 2 of 3 fixed
- [x] Step 6 [quick]: web: Library from a table with one `Tile`, one kinds table, split the long pages and panels — why quick: no behaviour change; same smoke run. design: [cleanup § Web app](design/cleanup.md#web-app) Outcome 2026-12-11: commit a0fa809; smoke ok; Lens, ActionPanel and Practice splits and the kinds table left for later
- [x] Step 7 [build]: one `LIMITS` table for lens depths feeding prompts and caps; update docs/TECH-DEBT.md — why: prompt text changes slightly. design: [cleanup § Limits table](design/cleanup.md#limits-table) Outcome 2026-12-11: commit 65d9eda; prompts byte-identical, 179 tests

## Phase 5 — Text sizes
- [x] Step 1 [build]: bigger default text so 100% matches VS Code, and separate UI, code and notes/reading sizes in Settings that hold at any zoom (code starts from VS Code's editor.fontSize) — why build: new settings and size variables across the web app and extension. Outcome 2026-12-11: commit 6faedfc, 179 tests, smoke ok.

## Phase 6 — Agent-written guides

- [x] Step 1 [build]: import endpoint: the agent sends its own notes for a set of files; cognitune checks each anchor with the existing note checks, saves a normal guide (same key, so stale marks and Related work) and returns the link or the rejected notes — why: new logic; a weak check puts notes on wrong lines. design: [agent-guides § Import](design/agent-guides.md#import) Outcome 2026-12-12: commit d289d3a, 184 tests.
- [x] Step 2 [build]: `cognitune guide import <file|->` CLI: finds the running server and the project for the current folder, posts the notes, prints the link or each rejection, non-zero exit on rejects — why: new command, error paths. design: [agent-guides § CLI](design/agent-guides.md#cli) Outcome 2026-12-12: commit fedc237, 189 tests.
- [x] Step 3 [build]: the `cognitune-guide` skill text for Claude (when to run, how to write notes, the JSON shape, version and command path stamped in) and one installer behind status/install/update/remove (remove archives), user or project scope, plus `cognitune skills ...` — why: file writes outside the repo. design: [agent-guides § Skill and installer](design/agent-guides.md#skill-and-installer) Outcome 2026-12-12: commit 2438217, 192 tests.
- [x] Step 4 [build]: web: an "Agent skills" section in Settings (status, Install/Update/Remove, scope), an update dot when the installed skill is older, and a one-time hint after the first guide — why: new screen parts on the installer. design: [agent-guides § Install points](design/agent-guides.md#install-points) Outcome 2026-12-12: commit e294f73, smoke ok.
- [x] Step 5 [build]: VS Code: an "Agent skills" row in the Actions pane (status, quick pick for agent and scope), "Install agent skills" in the pane's menu next to Restart server, and the bundled cli.js path written into the skill — why: extension wiring plus the path. design: [agent-guides § Install points](design/agent-guides.md#install-points) Outcome 2026-12-12: commit 421354a, vsix builds.
- [x] Step 6 [quick]: docs: README section, a Help page section, CHANGELOG entry — why quick: docs only. Outcome 2026-12-12: commit 3f9029a.

## Phase 7 — Cleanup after agent guides

- [x] Step 1 [build]: one staleness check for the Library — why: two copies and a hash per item per load; a per-call hash cache, and `/guides` reads `changedItems`. Outcome 2026-12-11: commit 973ce96, Workspace.snapshot()
- [x] Step 2 [quick]: skills and changed routes to `routes/skills.ts`; one `DEFAULT_PORT` and `skillArchive(home)`; `parseArgs` in `commands.ts`; misplaced doc fixed — why quick: no behavior change. Outcome 2026-12-11: commit d32412c; parseArgs dropped (cli.ts parses by hand too).
- [x] Step 3 [build]: Storage shows archived skills as their own row and prune clears them by age — why: counted as forgotten projects, never pruned. Outcome 2026-12-11: commit e83a49b.
- [x] Step 4 [quick]: split `Settings.tsx` into `components/settings/`; `ShelvedList` names items `items`, changed filter as `useChanged` — why quick: no behavior change. Outcome 2026-12-11: commit 456a6b9; flat components/Settings*.tsx (the folder has no subfolders); useChanged hook skipped (one user).
- [x] Step 5 [build]: smoke check for Code changed: make a lens, edit its file, filter, remove — why: no UI check today. Outcome 2026-12-11: commit 3a08893, smoke 120 ok.
- [x] Step 6 [quick]: `web/src/lib/kinds.ts` for nouns, labels, icons and routes — why quick: no behavior change. Outcome 2026-12-11: commit 20c2785; Library empty states and tile routes stay as written (different text per tab).
- [x] Step 7 [quick]: split `Lens.tsx` into smaller files — why quick: no behavior change, biggest web file. Outcome 2026-12-11: commit ea8006d; Lens.tsx 701 -> 502, components/LensBlocks.tsx 207; LensPage itself (440 lines) not split.
- [x] Step 8 [quick]: `docs/TECH-DEBT.md` updated: fixed, new, still open — why quick: docs only. Outcome 2026-12-11: commit 915ddcd, changelog line too.

## Phase 8 — Agent guide commands

- [x] Step 1 [quick]: `node:util` `parseArgs` in `cli.ts` and `commands.ts` — why quick: no behavior change, two hand-written loops. Outcome 2026-12-11: commit fb3927d.
- [x] Step 2 [build]: `cognitune guide list`, `guide show <id>`, `guide delete <id>` and `guide import --update <id>`, with the skill text — why: agents can read, replace and remove their guides, not only add them. Outcome 2026-12-11: commit 2c6f920.

## Phase 9 — Guide skill for Codex and Copilot

- [x] Step 1 [build]: one install writes the skill to `.claude/skills` and `.agents/skills` (Codex and Copilot read the second), user and project scope; status is current only when every copy is; remove archives both as one item; Settings, sidebar and `skills status` show it for all three agents — why: file writes outside the repo, status logic. design: [agent-guides § Skill and installer](design/agent-guides.md#skill-and-installer) Outcome 2026-12-13: commit beced18, 199 tests, smoke ok.
- [x] Step 2 [quick]: agent-neutral wording in the skill text, Settings, sidebar, Help, README and CHANGELOG — why quick: text only. Outcome 2026-12-13: commit 852174e, build ok, 199 tests.

## Phase 10 — Model pickers from each backend

- [x] Step 1 [build]: a folder that is not a git repo lists each git repo inside it with `git ls-files` (its .gitignore, no `.claude/worktrees` copies), and a tree cut at the file cap says so — why: a 17,860-file worktree hid every repo after `ios-app-idea` (user report). Outcome 2026-12-13: commit 003d00d; the user's Dev folder 20,008 capped -> 2,263 files, all repos.
- [x] Step 2 [build]: `GET /api/agent/models?provider=` lists the models a backend accepts: Codex from `codex debug models` (visible ones, by priority), API key from `/v1/models`, Claude Code from its aliases, Copilot `auto` plus a Test call for a typed name; kept until restart, with the source and any error — why: new CLI calls, parsing and fallbacks. design: [model-picker § Listing](design/model-picker.md#listing) Outcome 2026-12-13: commit a71a174; real Codex lists 9 models.
- [x] Step 3 [build]: Settings model fields become pickers fed by Step 2: the writer model for each backend, the plan model only for Claude Code and the API, still free to type any name (a "not in the list" hint), a refresh, and Test for Copilot, built on the `COPILOT_MODELS` suggestions from ef467f0 — why: new UI state and per-backend rules. design: [model-picker § Settings](design/model-picker.md#settings) Outcome 2026-12-13: commit 8580abc; smoke 121/121.
- [x] Step 4 [quick]: Help, README and CHANGELOG lines for the pickers and the tree fix — why quick: text only. Outcome 2026-12-13: commit 2ef6581; the tree fix was already in the 0.12.4 changelog.

## Phase 11 — Plan models and structured replies for Codex and Copilot
- [x] Step 1 [build]: `agent.codexPlanModel` and `agent.copilotPlanModel` send plan calls to their own model, with a planning picker under each backend in Settings — why: new settings and adapter rules. design: [model-picker § Plan models](design/model-picker.md#plan-models) Outcome 2026-12-13: commit 7fd10ee; Settings got a tab per backend (user).
- [x] Step 2 [build]: Codex structured replies: each task's schema made strict (optional fields required and nullable), sent with `--output-schema`, nulls stripped from the reply, on when Structured replies is on and the CLI lists the flag — why: schema conversion and a new failure path. design: [structured-replies](design/structured-replies.md) Outcome 2026-12-13: commit 6a4cc0f; real Codex 5/5 calls with schema, 0 refused.
- [x] Step 3 [quick]: Settings hints, Help, README and CHANGELOG say which backends plan and enforce shapes — why quick: text only. Outcome 2026-12-13: commit 9d172ae.

## Phase 12 — Test fixes
- [x] Step 1 [quick]: the 4 unit tests that fail on macOS (`/var` vs `/private/var` temp paths) in test/agents.test.ts and test/commands.test.ts — why quick: tests only. Outcome 2026-12-13: commit 754e013; one was a real bug (a project opened through a symlink: guide import's repo counted as outside it), fixed in guard()/rel() and gitRoot; suite 222/222 on macOS.
- [x] Step 2 [quick]: the flaky smoke check "activity: a guide question opens its guide" — why quick: test timing, unless the app is at fault. Outcome 2026-12-13: commit 22fd3dd; waits for a note; also the diff selection now takes adjacent lines (it broke with this repo's newest commit); 4 runs green.
- [x] Step 3 [quick]: the smoke check for the skill hint passes whether or not the guide skill is installed in the real home — why quick: tests only. Outcome 2026-12-13: commit 22fd3dd; checks the hint shows without the skill and stays hidden with it.

## Phase 13 — Outside agents write lenses and cards
- [x] Step 1 [build]: the skill installer handles several skills: each with its own name, text, install, update and remove; Settings > Agent skills shows one block per skill; `cognitune skills` lists all — why: today one name (`SKILL_NAME`) is built into install, status and archive. design: [agent-skills § Installer](design/agent-skills.md#installer) Outcome 2026-12-13: commit ab18e56; one row per skill in Settings, Install all.
- [x] Step 2 [build]: `cognitune lens import <file.json>`: a lens from an agent's explanation (question, title, summary, intuition, deep dives; tldr, concepts, gotchas, next steps optional), each cited file and line checked against the code, saved like any lens; `lens show`, `--update` and `lens delete` as for guides — why: new route, checks and CLI. design: [agent-skills § Lens import](design/agent-skills.md#lens-import) Outcome 2026-12-13: commit 3a6f1ea; route, cli, "by your agent" label; deep dives must cite lines.
- [x] Step 3 [build]: the `cognitune-lens` skill: when to save an explanation (you asked "explain X", or it explained something worth keeping), the JSON shape, the command, fixing a refused citation — why: new skill text and its install. design: [agent-skills § Lens skill](design/agent-skills.md#lens-skill) Outcome 2026-12-13: commit 6d4a536.
- [x] Step 4 [build]: `cognitune cards import <file.json>` and the `cognitune-cards` skill: cards (front, back, file, line) for gotchas the agent hit, checked against the code, into review — why: new route, checks, CLI and skill. design: [agent-skills § Cards](design/agent-skills.md#cards) Outcome 2026-12-13: commit bf94e50; duplicates skipped also within one batch.
- [x] Step 5 [quick]: the guide skill's reading order follows the flow when a change spans files — why quick: skill text only. Outcome 2026-12-13: commit a19e7c6.
- [x] Step 6 [quick]: Help, README, CHANGELOG — why quick: text only. Outcome 2026-12-13: commit b1e6114 (also the VS Code skills picker); skill text fixed after Haiku, Codex and Copilot test runs (45945b0); smoke 370175f.

## Phase 14 — Small requests
- [x] Step 1 [quick]: Changes: show only the ticked files — why quick: one toggle on the file list. Outcome 2026-12-13: commit 78cf850; smoke 132/132 and 127/127 real home.
- [x] Step 2 [quick]: the five fix-now items from the review before 0.13 — why quick: refactors and small fixes, no new behaviour. Outcome 2026-12-13: commits 72c9d60, dfe3b7e, 23e43a2, 1bd08f8, 086e8a5.
- [x] Step 3 [quick]: agents find the running cognitune (user: Copilot got confused about the port) — why quick: a server list and one command. Outcome 2026-12-13: commit 803690f; Copilot rerun with a stale launcher found the server first try.

## Phase 14 — Lens and guides first
- [x] Step 1 [quick]: Explore's file tree gets the "ticked only" toggle Changes has — why quick: the same toggle on a second list. Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 2 [quick]: Library gets a refresh button that loads items added since it opened (an agent's import, say) — why quick: one button and a refetch. Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 3 [build]: feature switches in settings, lens and guides on by default and the rest off, read in one place by the server and the web app; presentation only, data untouched — why: every later step keys off them. design: design/features.md (to write) Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 4 [build]: the web app follows the switches: nav, project landing page (Explore), lens and guide page buttons and panels, Explore's side tabs; a link to a turned-off page says so and links to Settings — why: the visible change. design: design/features.md Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 5 [build]: Library rework: one list of the kinds whose feature is on (newest first, a kind filter, search, the file filter kept) instead of 12 tabs — why: Library is where the clutter shows most. design: design/features.md Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 6 [build]: Settings > Features: a switch per feature, with "Lens and guides" and "Everything" presets — why: how users customise. design: design/features.md Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 7 [build]: the cards skill is offered only with Review on, and VS Code commands for turned-off features are hidden — why: no dead ends outside the web app. design: design/features.md Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.
- [x] Step 8 [quick]: Help, README, CHANGELOG — why quick: docs only. Outcome 2026-12-15: commit 5e6b3a1; unit 249/249, smoke 154/154.

## Phase 15 — Match VS Code's theme
- [x] Step 1 [build]: inside VS Code the panel takes the active theme's UI and syntax colours, live, with a "VS Code" theme choice (default there); the browser keeps System, Light and Dark; unreadable themes fall back to the built-in code colours — why: the panel looks foreign beside a custom theme. no tasks: one behavior end to end. Outcome 2026-12-24: 263/263 tests, UI smoke 148/148 in light and dark, commit 62480c8

## Phase 16 — Reading help in Explore and Changes
- [x] Step 1 [build]: click or select a name and every use in the file is highlighted with a count and next/previous, on both sides of a diff — why: the first thing a reader misses from VS Code design: [reading-help](design/reading-help.md) Outcome 2026-12-24: 290/290 tests, released in 0.16.0.
  - [x] 1.1 find the name at a click or selection, and every whole-word use
  - [x] 1.2 highlight them and show the count strip, kept through redraws
- [x] Step 2 [build]: hover shows the type and docs from the language server, in Explore and on a diff's current side — why: reading without opening the definition design: [reading-help](design/reading-help.md) Outcome 2026-12-24: 290/290 tests, released in 0.16.0.
  - [x] 2.1 open the read file in the shared language server connection
  - [x] 2.2 hover card, and the install button when the server is missing
- [x] Step 3 [build]: "where used" lists every use in the project and jumps to it; go to definition — why: follow code across files design: [reading-help](design/reading-help.md) Outcome 2026-12-24: 290/290 tests, released in 0.16.0.
  - [x] 3.1 uses from the language server, with a whole-word text search as fallback
  - [x] 3.2 list and definition, jumping in Explore and Changes
- [x] Step 4 [build]: Alt on a hovered name starts the agent helper: a warm session with the agent from Settings (Claude, Codex, Copilot, API) streams a short explanation into the card; nothing runs before Alt — why: meaning, not only types, fast enough to use while reading design: [reading-help](design/reading-help.md) Outcome 2026-12-24: 290/290 tests, released in 0.16.0.
  - [x] 4.1 warm sessions per agent, one per project, closed when idle, with a cache
  - [x] 4.2 the answer streams into the card, with follow-up questions
  - [x] 4.3 Settings: a preference order of agents for normal use and one for the helper, which moves on when an agent fails
  - [x] 4.4 short notes on nearby lines with an answer, gone when the card closes
- [x] Step 5 [build]: Alt twice opens a search bar in the centre; the same agent answers a question about the project with cards that link to code and to each other — why: exploring by asking, without making a lens or a guide design: [reading-help](design/reading-help.md) Outcome 2026-12-24: 290/290 tests, released in 0.16.0.
  - [x] 5.1 answers in the pane or in the code, in Explore and in the diff
  - [x] 5.2 questions from Changes come with the diff

## Phase 17 — Cleanup after reading help

- [x] Step 1 [build]: code is coloured once per file, not on every click — why: a click on a name freezes the page 0.6 s on 1,000 lines, almost 2 s on 3,000. Outcome 2026-12-30: 296/296 tests, 176 browser checks, commit 9ac9326
  - [x] 1.1 marking a line changes only that line, not the whole file's colouring
  - [x] 1.2 a file with notes or answers in it is coloured once, then cut into parts; a long comment keeps its colour after a cut
- [x] Step 2 [build]: three wrong behaviours, each with a test — why: seen in a browser with the released build. Outcome 2026-12-30: 298/298 tests, 181 browser checks, commit ed899cb
  - [x] 2.1 an answer that is cut off (server stopped) says so; today it looks complete
  - [x] 2.2 an answer left open is still there, and still being written, after a switch to another page; only Escape, Close or a new Alt answer ends it
  - [x] 2.3 Escape closes the Alt answer first, then the ask box; with answers in the code, one Escape closes both
- [x] Step 3 [build]: the API helper stops claiming to look things up — why: it has no tools, but its instructions tell it to search the project and cite lines (from reading the code, not run). Outcome 2026-12-30: 18/18 helper tests (against a local stand-in for the API), commit aa13fb7
  - [x] 3.1 with an API key, answers rest only on the text it was sent, and it says when that is not enough
- [x] Step 4 [build]: the parts VS Code will share move out of the web app — why: Phase 18 needs them; copying them would be new debt. Outcome 2026-12-30: 307/307 tests, 181 browser checks, commit 0ed098b
  - [x] 4.1 reading the answer stream, notes and cards in `src/core`, used by the web app and the extension
  - [x] 4.2 one pattern for "file:12-20"; today there are four
- [x] Step 5 [quick]: split and tidy the reading-help code — why quick: no behavior change. Outcome 2026-12-30: 307/307 tests, 181 browser checks, commit 0ed098b
  - [x] 5.1 `CodeNames.tsx` (675 lines, five jobs) becomes the name strip, the uses list, the pointer and keys, and the answer card
  - [x] 5.2 one store for open answers and marked code, one "code was redrawn" watcher, one previous/next bar
  - [x] 5.3 card links are no longer disguised as file links (`card:2`)
  - [x] 5.4 selection code moves out of the `AskOnSelect` component, which `lib/` files import from
- [x] Step 6 [quick]: unit tests for selected code, the Alt tap and dragging; `docs/TECH-DEBT.md` updated, no tasks: one small change — why quick: tests and text; only the browser test covers these now. Outcome 2026-12-30: 308/308 tests, 183 browser checks, commits a2cd84f, f921fe4, 30067da
- [x] Step 7 [quick]: the app's Help, `cognitune help`, the README and the npm and Marketplace pages lead with Alt and Alt twice, then guides, lenses and the rest, with fresh demo screenshots, no tasks: text, pictures and order only — why quick: no behavior change; the user finds them easy to miss. Outcome 2026-12-30: 308/308 tests, 183 browser checks, commit 66d6cd2

## Phase 18 — Reading help in the VS Code editor

- [x] Step 1 [spike]: a throwaway extension answers, in half a day at most: do Alt+A and Alt+A twice both fire, and can a comment box stream text, stay until Escape and sit in a diff? — why spike: the rest depends on what VS Code allows. Outcome 2026-12-30: yes to all, tried by the user; Escape needs a rule that also holds inside the box
- [x] Step 2 [build]: Alt+A explains the name at the cursor, or the selected code, in a box under the line — why: the short answer without opening the panel. Outcome 2026-12-30: 322/322 tests, 25 checks in a real VS Code window, commits 0195994, 0799ab3
  - [x] 2.1 the answer streams into the box, with the name of the agent that wrote it
  - [x] 2.2 the selected code stays marked, and the box stays through tab switches while the file is open, until Escape or a new Alt+A
  - [x] 2.3 a file with unsaved edits is explained as it is on screen
  - [x] 2.4 a follow-up question can be typed in the box
  - [x] 2.5 a clear message when no agent is set up or the server cannot start
- [x] Step 3 [build]: the answer's notes appear under their own lines, in other files too — why: the answer is often somewhere else. Outcome 2026-12-30: 322/322 tests, 25 checks in a real VS Code window, commits 0195994, 0799ab3
  - [x] 3.1 notes in this file and in other files, all gone on Escape
  - [x] 3.2 file and line mentions are links that jump there, with next and previous note
- [x] Step 4 [build]: Alt+A twice opens VS Code's input box for a question about the project — why: exploring by asking. Outcome 2026-12-30: 322/322 tests, 25 checks in a real VS Code window, commits 0195994, 0799ab3
  - [x] 4.1 the question takes the open file and the selected code with it
  - [x] 4.2 each card is a box on its own lines; the summary links to the cards
- [x] Step 5 [build]: both work in VS Code's diff view, on the new and the old side — why: reviewing what an agent changed. Outcome 2026-12-30: 322/322 tests, 25 checks in a real VS Code window, commits 0195994, 0799ab3
  - [x] 5.1 a question from a diff carries the change with it
  - [x] 5.2 removed lines can be selected and asked about
- [x] Step 6 [quick]: Help, both READMEs, CHANGELOG, no tasks: one small change — why quick: text only. Outcome 2026-12-30: 322/322 tests, 25 checks in a real VS Code window, commits 0195994, 0799ab3
