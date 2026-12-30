# Tech debt and known shortcuts

A review of the code added since 0.4.2: revise one block, targeted refresh and rework, shelves, Related, the length
rules for generated text, and zoom. Each entry says where the shortcut is, why it is a problem, and what a fix
looks like. Bugs come first; the rest can wait until the area is touched again.

Reviewed: 2026-12-01, at commit `6fb9b1e`. Updated 2026-12-11 after the Phase 4 cleanup (three code reviews; see
[Status on 2026-12-11](#status-on-2026-12-11)), and again after the agent-guide work and its cleanup (see
[After agent guides](#after-agent-guides-2026-12-11)), and on 2026-12-13 after the model pickers, Codex and Copilot
structured replies, and the agent lens and cards skills (see [Before 0.13](#before-013-2026-12-13)).

## Contents

- [After 0.17.2 (2026-12-30)](#after-0172-2026-12-30)
- [Before 0.13 (2026-12-13)](#before-013-2026-12-13)
- [After agent guides (2026-12-11)](#after-agent-guides-2026-12-11)
- [Status on 2026-12-11](#status-on-2026-12-11)
- [Bugs](#bugs)
- [Design debt](#design-debt)
  - [Shelves](#shelves)
  - [Lens updates and revise](#lens-updates-and-revise)
  - [Length rules](#length-rules)
- [Hacks to clean up](#hacks-to-clean-up)
  - [Server](#server)
  - [Web app](#web-app)
- [Test gaps](#test-gaps)

## After 0.17.2 (2026-12-30)

A review of everything since 0.14.3: the VS Code theme, names and uses, the language servers, Alt and Alt twice,
answers in the code, and dragging.

### Fixed

- **A click coloured the whole file again**, which froze a 3,000-line file for about two seconds; a file with notes
  was coloured once per piece. Now once per file (`web/src/lib/codeLines.ts`).
- **An answer that was cut off looked finished** (`src/core/answer/stream.ts`), an open answer ended or came back at
  the wrong time (`web/src/lib/openAnswer.ts`), and one Escape closed two things.
- **The API helper was told to search the project** with no tools to do it (`NO_TOOLS` in `src/core/agent/live.ts`).
- **Reading an answer was web-only code**: stream, notes, cards and links are now in `src/core/answer/`, with one
  pattern for `file:12-20` in place of four.
- **`CodeNames.tsx` did everything** (675 lines): now the strip, the card, and the pointer and keys apart. Three
  hand-written stores became `web/src/lib/store.ts`; three watchers for redrawn code became `onRedraw`.

### Left for later

- **"Where used" by text blocks the server** (`src/core/uses.ts`): it reads up to 6,000 files one after the other.
  About 40 ms for 319 files, so a large repo may stall other requests for a second. Fix: read in batches.
- **The first colouring of a long file blocks the page** once (`web/src/lib/codeLines.ts`). Files over
  4,000 lines stay plain, with or without notes. Fix: colour in a worker.
- **Long files**: `ActionPanel.tsx`, `Practice.tsx` and `extension/src/extension.ts` hold several features each. Split
  when they are next changed.

## Before 0.13 (2026-12-13)

A review of everything since 0.12.4 (about 1,800 lines): model pickers per backend, planning models and strict
schemas for Codex, the lens and cards imports and their skills, Settings and VS Code skill pickers, and the
Changes "ticked only" toggle. Two reviewers (server and CLI; web, extension and tests), each finding checked
against the code.

### Fixed before the release

All five, in commits `72c9d60` (citations), `dfe3b7e` (one `onProject` helper and one path mapper per shape),
`23e43a2` (`MODEL_PROVIDERS` and `BACKEND_SETTINGS` in `types.ts`), `1bd08f8` (`skillDef` by full or short
name, a `UserError`) and `086e8a5` (the small ones). Found while testing the skills with Codex and Copilot: an
agent whose launcher pointed at a stopped server guessed ports; servers now list themselves and the commands
pick one, with `cognitune status` to see them.

What was found:

- **Citations in binary and large files** (`src/core/agent-import.ts`, `citer`): lines are counted from
  `ws.read()`, which turns a binary file into the one line "(binary file)" and cuts a file at 400 KB. A citation
  of line 1 of a binary file passes; a real line past the cut is refused. Fix: refuse a binary file by name, and
  count lines of a cut file from the whole file.
- **Three CLI commands, one skeleton** (`src/commands.ts`: `guideCommand`, `lensCommand`, `cardsCommand`): each
  repeats parseArgs, port, `connect`, `pickProject`, the path mapping from the run folder and back, the error text
  rewrite and the exit codes. Fix: one `withProject` helper; the lens shape's path fields mapped by one function
  next to `lensImport`/`lensExport`, so a new field with a path cannot be missed.
- **The backend list, four times** (`ModelProvider` in `types.ts`, `Provider` in `agent/index.ts`, `PROVIDERS` in
  `server/app.ts`, `BACKENDS` in `SettingsModels.tsx`), and each backend's settings keys (command, model, plan
  model) spelled out in `adapterFor`, `providers()` and the web table. Fix: one table in `types.ts` (id, label,
  setting keys) that the server and web read; `ModelProvider` derived from `agent.mode`.
- **Skill names: route and CLI disagree** (`routes/skills.ts`, `commands.ts` `skills`): the CLI takes `lens` or
  `cognitune-lens`, the route only the full name, each with its own check. Fix: one `findSkill(input)` in
  `skills.ts` that takes both and throws a `UserError`.
- **Small ones**: the VS Code skills picker leaves the sidebar row stale when a request fails mid-loop (no
  `finally`), and calls updates "Install all"; the model list in Settings is cached per backend, not per command,
  so a changed command shows the old CLI's list until Refresh; Codex's `exec --help` probe runs synchronously and,
  when it fails, again on every call; the `agent.planModel` comment still says "Claude CLI and API key only".

### Later

- `src/core/skills.ts` (340 lines) holds three SKILL.md templates; the "which project", "more than one project"
  and "not running" blocks are written three times. Move the templates out, with one shared block.
- `ModelInput` (`SettingsModels.tsx`) re-implements `Combobox` (filter, arrow keys, dismiss); its effect skips
  its dependencies. Give `Combobox` a free-text mode instead.
- Settings keys typed `keyof Settings` in the backend table need `as never` at each use; `Field` is passed in as
  a prop instead of imported.
- `agent/models.ts`: static Copilot and Claude lists dated 2026-12-13 will age; a failed fetch is cached until
  Refresh; two first calls both run `codex debug models`; it imports `adapterFor` from `agent/index.ts` (a cycle
  waiting to happen).
- `CodexCliAgent.complete` nests three try blocks and matches the schema refusal with a regex on free text;
  `strictSchema` gives up on `anyOf` and `$ref` (those tasks lose enforcement), and `stripNulls` would drop a
  required field that is really null.
- `lens import --update` makes a new lens id and archives the old one (as a refresh does): quizzes and cards that
  name the old id lose the link, and follow-ups are not carried over.
- `Workspace.spelled` calls `realpathSync` per root on every `guard` and `rel`; compute real roots once.
- Skill names and import commands are written in the web (Settings footnote, Help, `GUIDE_SKILL`) and the
  extension as well as in `SKILLS`; the server could send a short label and command with each status.
- The extension's own `Skill` type (by design it does not import core; see below) now carries `name` too.
- Tests: the smoke model list expects exactly 6 Claude aliases; some checks are `ok(true)` after a wait; the
  Changes storage key is written by hand in the smoke test; `lensImport` and `cardsImport` tests share a
  copied `setup()`.

## After agent guides (2026-12-11)

A review of the agent-guide import, the cognitune-guide skill, the Settings sections and the Library "Code changed"
filter, then a cleanup.

### Fixed

- The Library's staleness checks read and hashed a file once per item and ran `git diff` once per diff guide, in
  both `/guides` and `/changed`: one `Workspace.snapshot()` per request now hashes each file and takes each diff once.
- Skills routes were inline in `app.ts`: now `routes/skills.ts`; `/changed` sits with the shelves routes. One
  `VERSION` and `defaultPort()` in `src/core/meta.ts`, one `skillArchive(home)`.
- Removed skills were counted as "forgotten projects" and never pruned: their own Storage row, pruned by age.
- `Settings.tsx` (565 lines) split into `SettingsStorage`, `SettingsSkills` and `SettingsNav`; `Lens.tsx` (701)
  split, its cards and steps in `LensBlocks.tsx`. `ShelvedList` no longer calls its items `lenses` (20).
- One web kinds table, `web/src/lib/kinds.ts` (nouns, pages, icons), for Shelves, Activity and Related.
- The smoke test covers the Code changed filter and its Remove.

### Still open, new

- `LensPage` itself is about 440 lines in one component.
- ~~`commands.ts` and `cli.ts` parse their arguments by hand~~: both use `node:util` `parseArgs` (0.12.1).
- The extension keeps its own copy of the skill status type (it does not import core by design).
- Library empty states and tile links still name each kind by hand (`Library.tsx`); their text differs per tab.

## Status on 2026-12-11

### Fixed in the Phase 4 cleanup

- 4 (shelf kinds written four times): one `SHELF_KINDS` in `src/core/types.ts` for the server and routes; the web
  `NOUN` map in `Shelves.tsx` is still separate.
- 11 (shelf quiz saves twice): `makeQuiz` saves once. 12 (`lens()` reads back what it saved): fixed.
- 13 (two depth tables): one `LENS_LIMITS` in `src/core/limits.ts` feeds the prompt wording and `CAPS`; the prompts
  are byte-for-byte unchanged.
- 18 (`/related` inline in the route): `src/core/related.ts`, with a test.
- 21 (Library tile markup repeated): one `Tile` and one empty-state table. 27 (empty states ignore the file filter):
  fixed.
- 23 (Revise finds its scroller by class name, unthrottled): `useSelectionPopover` finds it by style and reads once
  per frame; Revise and Ask share it.
- 28, in part: the smoke test now covers lens Revise and its Undo.
- New, also fixed: lost updates after model calls (`saveOver`), corrupt JSON files overwritten (now moved aside),
  cross-site POSTs to the local server (JSON only), static-file path check, agent temp folders left behind, status
  codes picked by matching message text (`UserError`), `services.ts` and `app.ts` split by area.

### Still open

- 5, 6, 8, 9, 10, 14-17, 19, 22, 24-26, 29, 30 as written below (20 is fixed).
- Split `components/ActionPanel.tsx` and `pages/Practice.tsx` (each over 450 lines, one component doing several
  jobs). `Lens.tsx` was split in part (see above).
- ~~One kinds table on the web~~: `web/src/lib/kinds.ts` (see above).
- Routes: a `jobRoute` helper and a body check for the routes that pass a raw body to the service.
- Small core helpers the review proposed: `need()`, `clip`/`requireText`, `cleanConcepts`, `chunked`.
- `lensMoreSystem` takes a depth but does not use it: a follow-up is written the same at every depth.
- The extension (740 lines, no test): split the server lifecycle and the panel; check by hand.
- Every client polls jobs; a push channel (SSE) would replace the timers.

## Bugs

The three bugs found in this review are fixed (see CHANGELOG, Unreleased):

1. ~~The VS Code extension reuses a server of any version.~~ `/api/health` reports the version; the extension
   offers to stop an older server (through the new `/api/shutdown`) and start its own. Servers older than this
   change have no shutdown endpoint, so for them the extension can only explain how to stop them.
2. ~~Activity links for re-shelving point at the lens page for every kind.~~ Jobs carry `targetKind`.
3. ~~A refresh or rework drops the revise history without saying so.~~ The Rework panel and the Refresh banner say
   so when there is history to lose.

## Design debt

### Shelves

4. **The list of shelf kinds is written out four times**: `SHELF_KINDS` in `src/core/services.ts` and in
   `src/server/app.ts`, the route pattern `:kind{lenses|quizzes|...}` in `app.ts`, and `NOUN` in
   `web/src/components/Shelves.tsx`. Adding a kind means four edits. Fix: export one `SHELF_KINDS` constant from
   `src/core/types.ts`, build the route pattern from it, and derive the labels from it.

5. **Shelved items are untyped at the store boundary.** `shelvedItems`, `putShelved` and `itemCard` cast through
   `unknown` and `never` because `Store.list` and `Store.put` have no "has `shelf`" constraint. Fix: a small typed
   helper on `Store`, for example `listShelved(pid, kind): (Shelved & { id: string })[]`, so the casts live in one
   place.

6. **Every shelf call reads all seven collections from disk.** `shelfState` counts items on every shelf by listing
   every kind, and `organize` calls it more than once per batch. Fine for hundreds of items; slow for thousands.
   Fix: compute counts once per request, or keep a small index file.

7. **Old field name kept for compatibility.** The shelve reply accepts both `item` and `lens` (`organize` reads
   `str(pl.lens) || str(pl.item)`, and the schema is a union), left over from the lens-only version. Drop `lens`
   once no cached replies use it.

### Lens updates and revise

8. **`LensEdit.before` is a union told apart with `"step" in before`.** It is either `Partial<Lens>` or
   `{ step, dive }`. Fix: a tagged union (`{ kind: "step", index, dive } | { kind: "fields", fields }`).

9. **`lensUpdate` is one long function** (planner call, slot building, three kinds of writer jobs, merge). The
   step-index mapping for new steps (`freshAt[num(o.index) ?? k]`) trusts the writer to echo indexes 0..n-1 of
   the synthetic plan. Fix: split it into plan, write and merge functions, and match new steps by title as a
   fallback.

10. **Every revise sends the full code bundle.** `lensRevise` and the per-block rewrites in `lensUpdate` pass all
    of the lens's files, even when the block is one step about one file. Fix: for a `step:N` block, send that
    step's file (and the files it cites) only.

11. **A shelf quiz calls `quiz()` recursively and then writes the result a second time** to set its title and
    shelf. Fix: pass `title` and `shelf` into one internal `makeQuiz` function.

12. **`lens()` stores the trimmed lens and then reads it back** (`return this.store.get(...) ?? lens`) to return the
    trimmed version. Fix: `const saved = this.store.put(..., tighten(lens)); return saved;`.

### Length rules

13. **Two tables hold the per-depth limits.** `SCREENS` and `DEPTH` in `src/core/prompts.ts` (prompt wording,
    `maxSteps`) and `CAPS` in `src/core/services.ts` (server caps) must agree by hand. Fix: one `LIMITS` table that
    both read.

14. **Word budgets are asked for, not checked.** Overview step bodies come back at about 110 words against a
    60-word budget. Nothing measures it. Fix: log the word count per block, and if a page is far over budget,
    run one cheap "tighten" pass on the longest blocks only.

15. **The step cap only applies on the planned path.** `lensStaged` cuts the plan to `maxSteps`; the one-shot path
    (`generate.plan` off) and `tighten` do not cap steps. Fix: cap in `tighten` too.

16. **`tighten` drops model output silently.** Extra term cards, gotchas and "also noticed" items are cut with no
    trace. Fix: keep a count of what was cut on the lens (for debugging), or ask the model for fewer in the first
    place and treat cutting as a fallback only.

17. **`dropRepeats` is a heuristic.** It splits sentences with a regex and drops one when 70% of its words appear
    in the one-sentence idea. English only; the threshold is a guess. Fine as a backstop; do not build more on it.

## Hacks to clean up

### Server

18. **`/related` is built inline in the route** (`src/server/app.ts`), with one `store.list` per collection on
    every request. Move it into the service layer next to the shelf code, and share the "which files does this
    item cover" logic with the Library filter and the code-area view (three copies today).

19. **The fake agent parses prompt text.** `src/core/agent/fake.ts` finds the block to revise with a regex on
    `BLOCK TO REWRITE:` and counts steps with `=== BLOCK step:`. Changing the prompt wording breaks tests in a way
    that looks unrelated. Fix: put a small machine-readable header in these prompts (for example a JSON line the
    fake reads), or pass the needed facts to the fake out of band.

### Web app

20. **`Shelves.tsx` still speaks "lens".** The generic `ShelvedList` keeps `const lenses = items` and groups with a
    `lenses` field from the lens-only version. Rename to `items`.

21. **`Library.tsx` tab bodies were moved by a script.** The render callbacks kept their old indentation, and each
    tab repeats the same tile markup with small changes. Fix: one `Tile` component (badges, title, text, files,
    date) used by every tab.

22. **`Related.tsx` reads a ref during render** (`btn.current?.getBoundingClientRect()`) to place its popover, and
    does not move it on scroll or resize. Fix: measure in an effect, or use the same positioning helper as the
    Revise popover.

23. **`Revise.tsx` finds the scroll container with `closest(".overflow-auto")`** and re-reads the selection on every
    scroll event without throttling. Fix: pass the scroll container in as a ref, and throttle to one read per
    animation frame.

24. **`zoom.ts` has a side effect at import time** (it applies the saved zoom when the module loads), and each
    `useZoom()` call adds its own keyboard listener. Only the status bar uses it today; a second caller would make
    Ctrl+= step twice. Fix: a `ZoomProvider` at the app root that owns the listener and the state.

25. **Zoom does not reach popovers.** The Revise box, the Related list and the Revise toast are portalled to
    `<body>`, outside the zoomed `#root`, so they stay at 100%. This is on purpose (it keeps their screen
    positions right), but it looks inconsistent at 67% or 150%. Fix: portal into a zoomed container and divide the
    measured positions by the zoom.

26. **`flash()` in `Lens.tsx` finds blocks with `document.querySelector` and a timeout.** Works, but bypasses React.
    Fix: keep a ref map of block elements.

27. **The Library's empty states ignore the file filter.** With `?file=` set and nothing made for that file, the
    Lenses tab says "No lenses yet. Open Explore, pick files, choose a lens." It should say "Nothing made for this
    file yet".

## Test gaps

28. **The UI smoke test (`test/ui-smoke.mjs`) does not cover the new features**: selecting text to revise, Undo,
    the Rework panel's targeted update, Organize and moving items between shelves, the Related popover and the
    Library file filter, and zoom. These were checked by hand with one-off Playwright scripts.

29. **Nothing checks generated text against the length rules with a real model.** The budgets were checked once by
    hand (old vs new prompts on the demo repo). A small script that generates an overview and a standard lens on
    `demo/sample` and reports words, steps, citations and term cards would catch regressions like the one where
    citations dropped to zero.

30. **The extension has no automated test.** Server start and reuse, the bridge messages and the right-click
    commands were tested by hand.
