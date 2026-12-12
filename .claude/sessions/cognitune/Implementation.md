# Implementation (in progress) — cognitune

## Phase 6 / Step 3 [build] — cognitune-guide skill and installer
Repo: .
Status: CLOSE

### SPEC
- Where do the note rules come from? (agent, mode loop) `guideRules()` split out of `guideSystem()` (prompts byte-identical, checked), plus `renderShape(jsonSchema(T.guide))` for the shape: no second copy to drift.
- Which command goes in the skill? (agent, mode loop) `node "<process.argv[1]>"`: the cli that is running, whoever started it, so no PATH is needed and the VS Code extension passes nothing.

### Code
- `src/core/prompts.ts::guideRules` (agent): rule block of `guideSystem`.
- `src/core/skills.ts` new (agent): `skillPath`, `skillStatus`, `installSkill`, `removeSkill` (moves to `<home>/archive/skills`), `skillText`, `cliCommand`.
- `src/server/app.ts` (agent): `GET /skills?project=`, `PUT|DELETE /skills/:scope?project=`.
- `src/commands.ts::skills` (agent): `cognitune skills [status|install|remove] [--project]`, no server needed.
- `test/skills.test.ts` new (agent).

### BUILD notes
- Code: `src/core/skills.ts` (installSkill, removeSkill, skillText), routes in `src/server/app.ts` (`/skills`), `src/commands.ts::skills`, `src/core/prompts.ts::guideRules`.
- Own review: unknown `?project=` gave a 500 from skillPath; now 404, and project scope without a project is a 400. Skill text reviewed by eye from a real install under a temp HOME; one line added explaining the shared model wording. 192 tests.
