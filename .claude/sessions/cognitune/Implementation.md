# Implementation (in progress) — cognitune

## Phase 6 / Step 1 [build] — Guide import endpoint
Repo: .
Status: CLOSE

### SPEC
- A note on a line that is not shown, or two notes on one line: drop it or fail? (agent, mode loop) Fail the whole import with one reason per note; the agent can fix and resend, and a silent drop hides a wrong line.
- Does import need a model or a job? (agent, mode loop) Neither: it runs on `offline()` Learn and answers at once.

### Approach
Split `GuideLearn.guide()` (`src/core/learn/guide.ts:24`) so its save half (carry reader notes,
`store.put`, replace older guides of the key) is one private method used by both `guide()` and a new
`guideImport()`. `guideImport` builds the same source as `guide()` (`guideKey`, `guideSource`), checks
the body with the `T.guide` schema, places notes with `placeNotes` (which now reports drops), fails
on any drop, then saves.

### Code
- `src/core/guide.ts::placeNotes` (agent): optional `o.dropped?: string[]`; each early `return` pushes a reason ("note 3: line 40 of a.ts is not shown").
- `src/core/learn/guide.ts` (agent): extract `private saveGuide(project, req, ctx, made, updating?)` from the end of `guide()`; new `guideImport(project, req: GuideImport): Guide`.
- `src/core/guide-source.ts` (agent): `GuideImport extends GuideReq { reply: unknown }`.
- `src/server/routes/guides.ts` (agent): `POST /projects/:pid/guides/import`, uses `guideReq` (files default from the notes) and `offline()`.
- `test/guide.test.ts` (agent): import tests.

```ts
interface GuideImport extends GuideReq { reply: unknown } // the guide task's JSON, as the model would return it
guideImport(project: Project, req: GuideImport): Guide     // throws UserError listing every bad note
```

### Edge cases
- Body fails the schema (no notes, fewer than 3) → 400 with the zod messages.
- A file outside the project → `ws.guard` error (existing).
- No `files` given → the unique `file` values of the notes.

### Tests
- 3 good notes on a.ts → saved, `scope.key === guideKey(...)`, notes on their lines.
- A note on line 999 → UserError naming note and line; nothing saved.
- Import twice on the same code → one guide left; a reader note added to the first is on the second.

### BUILD notes
- Code: `src/core/learn/guide.ts::guideImport` (:76), `::guideSelection` (:89), `::saveGuide` (:110); `src/core/guide.ts::placeNotes` `dropped` (:242); route `src/server/routes/guides.ts:80`; type `src/core/guide-source.ts:29`.
- Changed from design: `files` is required by the route (guideReq unchanged); the CLI (step 2) fills it from the notes.
- Own review: an import with the paste-only limit would fail big selections with "this agent cannot open files"; it now uses the reading-agent limits (canRead=true). No other findings. 184 tests pass.
