# Plan (draft): new Phase 2

Status: DRAFT — in review. This is not the real file; on approval the phase below is added to
`Plan.md`. The header of `Plan.md` (goal, repos, pace `full`) does not change.

Open markers: none. Answered on 2026-12-09: keep this split; steps 1 and 8 each have a part you
write or waive; two releases (after step 5 and at the end).

## Phase 2 — Guide

- [ ] Step 1 [build+hole]: the guide task and schema, the `Guide` types, the `guides` store collection and the `guide()` service that checks and places the model's notes — why: new logic; a wrong check puts notes on wrong lines. design: [guide § Components](design/guide.md#components)
- [ ] Step 2 [build]: the selection key and the routes: find a guide by key, start the job, read, delete, shelf — why: wiring in the walk routes' pattern, plus the key. design: [guide § The cache key](design/guide.md#the-cache-key)
- [ ] Step 3 [build]: Changes: the Guide tile and Make button in the action panel, notes drawn in the diff in all three modes, the Notes switch, note counts in the tree — why: new screen parts on known components. design: [guide § Components](design/guide.md#components)
- [ ] Step 4 [build]: links between notes that jump across files, and the summary and map in the action panel — why: wiring on top of step 3. design: [guide § Overview](design/guide.md#overview)
- [ ] Step 5 [build]: Library: the Guides tab, a row per guide with its scope and shelf, the "code changed since" mark, opening a row back into its selection — why: the Library's existing tab pattern. design: [guide § The cache key](design/guide.md#the-cache-key)
- [ ] Step 6 [quick]: release the Changes and Library parts — why quick: changelog and a version bump.
- [ ] Step 7 [build]: Explore: a guide for ticked files, with notes drawn between pieces of the file view — why: same data, a second place to draw it. design: [guide § Components](design/guide.md#components)
- [ ] Step 8 [build+hole]: keep notes after an edit: find each note's line again by its text, and send only changed files back to the model — why: new logic; a wrong match moves a note to the wrong line. design: [guide § The cache key](design/guide.md#the-cache-key)
- [ ] Step 9 [quick]: help text, changelog and release — why quick: docs and a version bump.
