# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 3 — Big guides

- [x] Step 1 [build]: guides on more than 4,000 lines of files: a file map in the prompt that a reading agent opens itself, limits of 50 files and 40,000 lines, a longer time limit, and the files with no notes listed on the Guide tab; tested with real agent calls — why: new prompt mode and limits; a wrong line count puts notes on wrong lines. design: [guide § Big selections](design/guide.md#big-selections) Outcome 2026-12-11: commit 7d71e2a; 174 tests, smoke ok; real Claude run: 6,139 lines, 12 notes all on real lines; review 5 of 5 fixed
- [~] Step 2 [build]: "Refine the selection" on the Guide tab: a quick model pass picks the ticked files that matter for the steer, and the reader keeps or edits that pick before making the guide — why: new model task and a new step in the make form. design: [guide § Big selections](design/guide.md#big-selections)
