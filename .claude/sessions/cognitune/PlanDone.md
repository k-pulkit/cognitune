# PlanDone — cognitune

Append-only archive of finished phases.

## Phase 0 — Before this session
- [x] Step 1 [quick]: releases up to 0.7.0, including language servers in the editors — why quick: history only, the record is CHANGELOG.md. design: [language servers](design/language-servers.md). Outcome 2026-12-07: 0.7.0 released, commit 8224dc5

## Phase 1 — Model calls
- [x] Step 1 [build]: one box for model JSON: native `--json-schema` with the Claude CLI, prompted parse and retry otherwise — why: native output where a backend has it. design: [structured output](design/structured-output.md). Outcome 2026-12-07: commit 54bacb7
- [x] Step 2 [build]: one task object per task (prose plus zod schema); prompt shape, JSON Schema, check and type all come from it — why: the old design let schemas and prompts drift. design: [model calls](design/model-calls.md#as-built). Outcome 2026-12-07: commit 305e904, 114 tests pass, real Claude CLI runs native and prompted
- [x] Step 3 [quick]: release 0.7.1 — why quick: version bump and changelog. Outcome 2026-12-09: npm, Marketplace and GitHub release, commit b681f99
