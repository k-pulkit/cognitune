# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 2 — Guide

- [x] Step 1 [build+hole]: the guide task and schema, the `Guide` types, the `guides` store collection and the `guide()` service that checks and places the model's notes — why: new logic; a wrong check puts notes on wrong lines. design: [guide § Components](design/guide.md#components) Outcome 2026-12-09: commits 01f41c5 and 22b8990, 136 tests pass, bug review 6 fixed
- [x] Step 2 [build]: the selection key and the routes: find a guide by key, start the job, read, delete, shelf — why: wiring in the walk routes' pattern, plus the key. design: [guide § The cache key](design/guide.md#the-cache-key) Outcome 2026-12-09: commit 39f1cae, 143 tests pass, bug review 5 fixed
- [x] Step 2b [build]: a note's title, weight and flags and the guide's file order in the task schema, the prompt, the note placing and the fake agent; guides saved before still load — why: the new look needs data the model must write. design: [guide § Data](design/guide.md#data) Outcome 2026-12-09: commit cb3fb79, 149 tests pass, bug review 8 fixed
- [x] Step 3 [build]: Changes: the Guide tile after Lens, Notes as a wide button, notes in the diff as foldable rows coloured by weight with flags, the Notes switch with fold all and unfold all, counts in the tree — why: new screen parts on known components. design: [guide § How a note looks](design/guide.md#how-a-note-looks) Outcome 2026-12-09: commit ccfc42e, 150 tests and the browser smoke test pass, bug review 7 fixed
- [x] Step 3b [quick]: clean up the guide code: the guide service in its own file with the diff and files halves split, one hook for the guide view, the scroll without polling, shared weight and flag lists, a parser beside `numberedPatch`, `GuidePanel` in its own file — why quick: no behavior change; proof is the same tests and smoke test passing. Outcome 2026-12-09: commit 8c406b6, 150 tests and the browser smoke test pass unchanged
- [x] Step 7 [build]: Explore: a guide for ticked files, with notes drawn between pieces of the file view — why: same data, a second place to draw it. design: [guide § Components](design/guide.md#components) Outcome 2026-12-10: commit 4c2d904, 150 tests and the browser smoke test pass, bug review 4 fixed
- [ ] Step 4b [build]: steer for the guide: a text box on the Guide tab, the steer in the prompt and saved with the guide, kept by "Make again" unless changed — why: the lens's steer pattern on a new task. design: [guide § Steer and changed code](design/guide.md#steer-and-changed-code)
- [ ] Step 4 [build]: the action panel's Guide tab: the legend with counts and the weight filter, the files in review order,, the map of linked notes, and the "code changed since" line with Update when the selection has a guide for older code — why: wiring on top of step 3. design: [guide § How a note looks](design/guide.md#how-a-note-looks)
- [ ] Step 8 [build+hole]: keep notes after an edit: find each note's line again by its text, and send only changed files back to the model — why: new logic; a wrong match moves a note to the wrong line. design: [guide § The cache key](design/guide.md#the-cache-key)
- [ ] Step 5 [build]: Library: the Guides tab, a row per guide with its scope and shelf, the "code changed since" mark, opening a row back into its selection — why: the Library's existing tab pattern. design: [guide § The cache key](design/guide.md#the-cache-key)
- [ ] Step 6 [quick]: release the Changes and Library parts — why quick: changelog and a version bump.
- [ ] Step 9 [quick]: help text, changelog and release — why quick: docs and a version bump.
