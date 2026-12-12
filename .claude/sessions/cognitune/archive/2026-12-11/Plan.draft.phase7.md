# Plan (draft): new Phase 7 — Cleanup after agent guides

Status: DRAFT 2026-12-11, waiting for approval. Header of `Plan.md` (goal, repos, mode `loop`) unchanged.

## Findings

Read inline (no subagents) over today's 12 commits (`d289d3a`..`e342932`) and the open list in `docs/TECH-DEBT.md`.
Weight: H = real cost now (bug, slow, or breaks a rule we set), M = makes the next change harder, L = cosmetic.

### New today

| # | W | Where | Finding |
|---|---|---|---|
| N1 | H | `src/core/changed.ts:11`, `src/server/routes/guides.ts:18` | Staleness is computed twice per Library load: `/guides` and `/changed` both run `guideCurrent` on every guide. `changedItems` reads and hashes the same file once per item (no cache in `Workspace.hash`, `workspace.ts:155`), and each diff guide runs `git diff` (`guide-source.ts:70`). Slow with hundreds of items. |
| N2 | H | `src/server/app.ts:55-82`, `:91` | Skills and `/changed` routes were put inline in `app.ts`, against the Phase 4 rule "one route file per area". |
| N3 | M | `src/commands.ts`, `src/cli.ts:33`, `src/server/app.ts:80` | Default port `4711` written 4 times; skills archive folder `join(home,"archive","skills")` twice; hand-rolled arg loop while `cli.ts` uses `parseArgs`; `commands.ts` imports `VERSION` from the server module. |
| N4 | M | `src/core/storage.ts:63` | Archived skills sit in `<home>/archive/skills`: Storage counts them as "forgotten projects" and prune never clears them. |
| N5 | M | `web/src/pages/Settings.tsx` (565 lines) | One page file holds the skills card, storage list, jobs list, text sizes and the section nav. |
| N6 | M | `web/src/components/Shelves.tsx:64-75` | `ShelvedList` grew a query, a filter and a remove action, and still names items `lenses` (old #20, now worse). |
| N7 | M | `test/ui-smoke.mjs` | The "Code changed" filter and its Remove have only a unit test on the server side; no UI check. |
| N8 | L | `src/core/guide-source.ts:76` | `findGuide`'s doc comment now sits above `guideCurrent`; `findGuide` has none. |
| N9 | L | `extension/src/extension.ts:229` | `Skill` type copied from core `SkillStatus` (the extension has no core import by design). Accept. |

### Older, still open (from `docs/TECH-DEBT.md`)

| # | W | Finding |
|---|---|---|
| O1 | M | `Lens.tsx` 701, `ActionPanel.tsx` 475, `Practice.tsx` 460 lines: one component doing several jobs. |
| O2 | M | No web kinds table: nouns, labels, icons, routes repeated in Shell, Shelves, Related, Library, Review. `changed.ts` now adds one more kinds list. |
| O3 | M | Extension 737 lines, no automated test (grew today). |
| O4 | M | Fake agent reads facts out of prompt text (#19): prompt wording changes break unrelated tests. |
| O5 | L | Polling instead of push (SSE); `#5` untyped shelved store; `#8` `LensEdit.before` union; `#9` long `lensUpdate`; `#10` full bundle on each revise; `#14-17` length rules not measured. |

## Phase 7 — Cleanup after agent guides

- [ ] Step 1 [build]: one staleness check for the Library — why: N1, two copies and a hash per item per load; a per-call hash cache, and `/guides` reads `changedItems`.
- [ ] Step 2 [quick]: move skills and changed routes to `routes/skills.ts`; one `DEFAULT_PORT` and `skillArchive(home)`; `parseArgs` in `commands.ts`; fix the misplaced doc — why quick: no behavior change (N2, N3, N8).
- [ ] Step 3 [build]: Storage shows archived skills as their own row and prune clears them by age — why: N4.
- [ ] Step 4 [quick]: split `Settings.tsx` into `components/settings/` and rename `lenses` to `items` in `ShelvedList`, with the changed filter as a `useChanged` hook — why quick: no behavior change (N5, N6).
- [ ] Step 5 [build]: smoke check for Code changed: make a lens, edit its file, filter, remove — why: N7.
- [ ] Step 6 [quick]: `web/src/lib/kinds.ts` for nouns, labels, icons and routes, used by Shelves, Shell, Related, Library — why quick: no behavior change (O2).
- [ ] Step 7 [quick]: split `Lens.tsx` into its blocks, steps and toolbar — why quick: no behavior change (O1, biggest web file).
- [ ] Step 8 [quick]: `docs/TECH-DEBT.md` updated: fixed, new, still open — why quick: docs only.

[DECIDE] D1 — Steps 6-7 (older debt) in this phase, or only the new findings (Steps 1-5, 8)?
- all: one cleanup pass; about twice as long before the next release
- new only: 0.12.0 ships sooner; O1/O2 wait
A:

[DECIDE] D2 — Left out on purpose: O3 extension split (needs hand checks in VS Code), O4 fake agent, O5. Keep them out?
A:
