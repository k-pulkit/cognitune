# Session — cognitune

## How we work
- This folder is tracked in git so work can resume from another machine. The repo is public: never put employer names, internal project names or personal paths in any tracked file, commit message or screenshot. Scan the diff for them before each push and release.
- Commit messages stay plain: no AI-attribution footers.
- Push, tag and release only on the user's explicit word. A `v*` tag runs `.github/workflows/release.yml` (npm with trusted publishing, the VS Code Marketplace, a GitHub release). npm takes a few minutes to show a new version.
- Never print the GitHub token used to push.
- Model CLIs run with no session persistence; `COGNITUNE_AGENT=fake` for tests and demos; `COGNITUNE_TEST_CLAUDE=1` runs the opt-in real Claude CLI test.

## Open questions
- Bug (2026-12-09): on WSL with `networkingMode=VirtioProxy`, connections to the server port start resetting after about 20 minutes, so the panel reloads or goes blank. Not a cognitune fault, but the web app could retry a failed request and the extension could wait for more than two missed health checks.

## Notes
- Design topics live in [design/](design/); older known shortcuts in `docs/TECH-DEBT.md`.

## Later
- Test fixes (user, 2026-12-13: later): the flaky smoke check "activity: a guide question opens its guide" (fails about one run in two, local and CI); 4 unit tests that fail on macOS because temp paths come back as `/private/var` (`test/agents.test.ts`, `test/commands.test.ts`).
- An MCP tool over the guide import endpoint, only for agents with no shell or no skills, or if agents keep sending bad JSON (user, 2026-12-13: not needed now).
- Next cleanup: `ActionPanel.tsx`, `Practice.tsx`, `LensPage`, the extension split (list in `design/cleanup.md`, "Left for later").
