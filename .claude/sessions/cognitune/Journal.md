# Journal — cognitune

- [2026-12-07 11:04] note: Releases up to 0.7.0 happened before this session folder existed; CHANGELOG.md is the record.
- [2026-12-07 13:28] code: Phase 1/Step 1 [build] done: structured output box, native --json-schema for the Claude CLI with prompted fallback; commit 54bacb7.
- [2026-12-07 14:25] decision: (user) redesign model calls as one task object per task (prose plus zod schema), optimizing for no over-engineering; design/model-calls.md.
- [2026-12-07 14:25] code: Phase 1/Step 2 [build] done: task objects and one runner, review findings fixed; 114 tests pass, real Claude CLI runs native and prompted; commit 305e904.
- [2026-12-09 16:31] code: Phase 1/Step 3 [quick] done: release 0.7.1 to npm, the VS Code Marketplace and GitHub; commit b681f99.
- [2026-12-09 16:43] bugfix: CI smoke test failing since 0.7.0 fixed: NameBox is CodeMirror, so the test finds it by its .cm-placeholder text instead of getByPlaceholder; 49/49 checks pass.
- [2026-12-09 21:24] bugfix: a broken page shows an error with Reload, uncaught page errors go to the server log, the extension logs each panel reload with its reason; found while chasing blank panels caused by WSL VirtioProxy connection resets.
- [2026-12-09 21:24] bugfix: the web app retries a request whose connection dropped (4 tries); in Changes a renamed and edited file shows only its changed lines (git got only the new path before); 120 tests pass.
- [2026-12-09 21:57] plan: Phase 2 (Guide) approved: 9 steps (2 build+hole, 5 build, 2 quick); feature design in design/guide.md.
- [2026-12-09 21:57] decision: (user) Guide: keep the name, keep Walk, list map, no answering a note in v1, Changes first, refuse selections above about 2,000 changed lines, Make again replaces; two releases.
- [2026-12-09 21:58] note: Mode pair -> loop.
- [2026-12-09 22:06] code: Phase 2/Step 1 [build] done: guide types, store collection, task, note placing and the guide service for a diff or files; 136 tests pass; mode loop; bug review 6 fixed; commits 01f41c5 and 22b8990.
- [2026-12-09 22:06] bugfix: Changes and Explore show the full file name on hover when the header cuts it short; commit ebb4328.
- [2026-12-09 22:07] decision: (user) in the action panel the Guide tile comes right after Lens, and Notes leaves the tile grid for a wider button in its own section below the eight tiles.
- [2026-12-09 22:11] code: Phase 2/Step 2 [build] done: the selection key, find-by-key and the guide routes; 143 tests pass; mode loop; bug review 5 fixed; commit 39f1cae.
- [2026-12-09 22:11] bugfix: the VS Code panel reloaded whenever two health checks failed, also with the server still running (WSL connection drops): it now retries a failed check and reloads only when a different server answers; commit 935c80a.
