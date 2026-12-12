# Implementation (in progress) — cognitune

## Phase 6 / Step 5 [build] — Agent skills in VS Code
Repo: .
Status: CLOSE

### SPEC
- What does the click do? (agent, mode loop) One quick pick of the actions that apply (Install/Update/Remove per scope, plus Open Settings), calling the server's `/skills` routes: the same installer as Settings and the CLI.
- Which command goes into the skill from VS Code? (agent, mode loop) The running binary by absolute path; under VS Code's Electron with `ELECTRON_RUN_AS_NODE=1`, so users without Node work too.

### Code
- `extension/src/extension.ts` (agent): `Actions.skills` row "Agent skills", `skillState(id)`, `cognitune.skills` command; the row's state loads with cards due.
- `extension/package.json` (agent): `cognitune.skills` command ("Install agent skills") in the Actions ··· menu after Restart/Stop server.
- `src/core/skills.ts::cliCommand` (agent): absolute binary path, Electron prefix.

### BUILD notes
- Code: `extension/src/extension.ts::skillState`, `cognitune.skills` registration, `src/core/skills.ts::cliCommand`.
- Own review: `node "<cli>"` would fail for VS Code users with no Node (the server runs on Electron) and over WSL/SSH; fixed with the absolute execPath and the Electron prefix. Extension packaged; not installed. 192 tests.
