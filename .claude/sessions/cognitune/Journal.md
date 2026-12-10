# Journal — cognitune

- [2026-12-07 11:04] note: Releases up to 0.7.0 happened before this session folder existed; CHANGELOG.md is the record.
- [2026-12-07 13:28] code: Phase 1/Step 1 [build] done: structured output box, native --json-schema for the Claude CLI with prompted fallback; commit 54bacb7.
- [2026-12-07 14:25] decision: (user) redesign model calls as one task object per task (prose plus zod schema), optimizing for no over-engineering; design/model-calls.md.
- [2026-12-07 14:25] code: Phase 1/Step 2 [build] done: task objects and one runner, review findings fixed; 114 tests pass, real Claude CLI runs native and prompted; commit 305e904.
- [2026-12-09 16:31] code: Phase 1/Step 3 [quick] done: release 0.7.1 to npm, the VS Code Marketplace and GitHub; commit b681f99.
- [2026-12-09 16:43] bugfix: CI smoke test failing since 0.7.0 fixed: NameBox is CodeMirror, so the test finds it by its .cm-placeholder text instead of getByPlaceholder; 49/49 checks pass.
- [2026-12-09 21:24] bugfix: a broken page shows an error with Reload, uncaught page errors go to the server log, the extension logs each panel reload with its reason; found while chasing blank panels caused by WSL VirtioProxy connection resets.
- [2026-12-09 21:24] bugfix: the web app retries a request whose connection dropped (4 tries); in Changes a renamed and edited file shows only its changed lines (git got only the new path before); 120 tests pass.
