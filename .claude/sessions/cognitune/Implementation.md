# Implementation (in progress) — cognitune

## Phase 6 / Step 4 [build] — Agent skills in the web app
Repo: .
Status: CLOSE

### SPEC
- Settings has no project: how does it offer "this project"? (agent, mode loop) The Settings rail link carries `?project=<pid>` when a project is open; without it only "for you" shows.
- When does the update dot show? (agent, mode loop) Only for an installed skill that is out of date; a missing skill never nags (the one-time hint covers that).

### Code
- `src/core/types.ts` (agent): `SkillScope`, `SkillStatus`, `SkillsRead` (moved from skills.ts so the web can import them).
- `web/src/lib/skills.ts` new (agent): `useSkills(pid?)`, `SKILL_HINT_KEY`.
- `web/src/pages/Settings.tsx::AgentSkillsCard` (agent): rows per scope, Install/Update/Remove.
- `web/src/components/Shell.tsx` (agent): Settings link with `?project=`, `NavItem` `dot`.
- `web/src/components/GuidePanel.tsx::SkillHint` (agent): under a guide until closed or a skill is installed.
- `test/ui-smoke.mjs` (agent): hint shows and closes; Install/Remove when the server's HOME is not the real one.

### BUILD notes
- Code: `web/src/pages/Settings.tsx::AgentSkillsCard`, `web/src/components/GuidePanel.tsx::SkillHint`, `web/src/lib/skills.ts`, Shell `dot`.
- Own review: smoke could write the real ~/.claude; it now installs only when the server's skill path is outside this machine's home (smoke runs the server with HOME=<temp>). Smoke exit 0 twice; 192 tests.
