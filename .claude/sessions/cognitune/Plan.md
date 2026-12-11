# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 4 — Cleanup

- [x] Step 1 [build]: safety fixes: no lost updates after model calls, corrupt JSON kept aside, JSON-only writes against cross-site requests, the static path check, agent temp folders — why: data loss and a local security hole. design: [cleanup § Safety](design/cleanup.md#safety) Outcome 2026-12-11: commit 38bda9e; 181 tests, smoke ok; review 4 of 5 fixed
- [x] Step 2 [build]: typed user errors instead of message regexes, one 404 wording, `need()` and `item()` guards — why: wrong status codes today (404 for a missing CLI). design: [cleanup § Errors](design/cleanup.md#errors) Outcome 2026-12-11: commit e71b564; 182 tests, smoke ok; review 1 of 2 fixed (other kept on purpose)
- [x] Step 3 [quick]: split `services.ts` by area with shared cleaning helpers and typed shelf access; fix the double-saving shelf quiz — why quick: no behaviour change; proof is the same tests and smoke run. design: [cleanup § Server core](design/cleanup.md#server-core) Outcome 2026-12-11: commits 2fb2a8b and 6f8a593; 178 tests and smoke unchanged; the smaller helpers and typed shelf access are left for later
- [x] Step 4 [quick]: split `app.ts` into route files with `jobRoute` and `crud` helpers, `/related` in services, shared CLI agent code — why quick: no behaviour change. design: [cleanup § Routes and agents](design/cleanup.md#routes-and-agents) Outcome 2026-12-11: commit 6fcb476; 179 tests and smoke pass; jobRoute and body checks left for later
- [x] Step 5 [build]: web: one selection popover hook, `useDismiss`, `useElapsed`, `JobStatus` — why: shared UI behaviour, checked in the browser. design: [cleanup § Web app](design/cleanup.md#web-app) Outcome 2026-12-11: commit ee700a7; 179 tests, smoke ok with 2 new checks; review 2 of 3 fixed
- [x] Step 6 [quick]: web: Library from a table with one `Tile`, one kinds table, split the long pages and panels — why quick: no behaviour change; same smoke run. design: [cleanup § Web app](design/cleanup.md#web-app) Outcome 2026-12-11: commit a0fa809; smoke ok; Lens, ActionPanel and Practice splits and the kinds table left for later
- [~] Step 7 [build]: one `LIMITS` table for lens depths feeding prompts and caps; update docs/TECH-DEBT.md — why: prompt text changes slightly. design: [cleanup § Limits table](design/cleanup.md#limits-table)
