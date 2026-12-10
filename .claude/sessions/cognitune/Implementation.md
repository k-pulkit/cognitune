# Implementation (in progress) — cognitune

## Phase 2 / Step 10 [build]: ask on a selection or a note (server)

Status: CLOSE.
Design: [guide § Ask while reading](design/guide.md#ask-while-reading)

### SPEC

1. Two asks on one note line: an asked note may share a line with a guide note or another asked note;
   the one-note-per-line rule holds only for the model's own guide notes. (agent, mode loop)
2. Which guide hands its asked notes and threads on: the guide a new one replaces (the Update target, or
   the newest guide with the same key on Make again). A Make again on a guide for older code does not
   replace it, so nothing moves; the old guide keeps them. (agent, mode loop)
3. Concurrent asks on one guide: the answer is merged into the guide as saved at the end of the job (read
   again just before the save), so two asks running together both land. (agent, mode loop)

### Code

- `src/core/types.ts::GuideNote`: `asked?: { question: string; lines?: [number, number] }`,
  `thread?: { question: string; answer: string; at: string; links?: { to: string; label: string }[] }[]`.
- `src/core/tasks.ts::guideAsk(scope)`: `{ title, weight?, flags?, text, links?, pointers?: [{ file, side?,
  line, title?, text }] (0-3) }`.
- `src/core/prompts.ts::guideAskSystem(scope)`, `guideAskPrompt({ code, brief, notes, about, question })`.
- `src/core/guide.ts::carryReader(old, notes, src)`: asked notes relocated (`relocate`); a thread stays on
  a kept note with the same id and anchor, else joins the note now on its line, else becomes an asked
  note there; links to notes that are gone are dropped; ids that clash get a fresh one.
- `src/core/guide.ts::placeAnswer(raw, o)`: the answer note and its pointer notes checked against the code.
- `src/core/services.ts::guideAsk(project, guideId, req)`: `req = { question } & ({ file, side, from, to } |
  { noteId })`. Refuses a guide whose code changed, a question over 1000 chars, a selection over 80 lines or
  off the shown lines, a file outside the guide, a thread at 10. Code: the whole selection under
  `context.maxBytes`, else the asked file only.
- `src/core/services.ts::guide()`: asked notes are left out of an update's kept notes; after the notes
  are placed, `carryReader` from the guide being replaced.
- `src/core/agent/fake.ts`: a `guideAsk` reply (answer + one pointer at line 1 of the asked file).
- `src/server/app.ts`: `POST /guides/:id/ask`, `POST /guides/:id/notes/:noteId/ask` → job kind `guide`.

Tests (test/guide.test.ts):
- ask on lines 2-3 → a note on line 3 with `asked`, a pointer note linked from it; the guide id is the same.
- ask on a note → a thread entry; ask 11 times → the 11th refused.
- ask over 80 lines / a file outside the guide / code changed since → refused.
- Update after an edit above the asked note → the asked note moves with its line; Make again keeps it too.
- a thread on a note the new guide lacks → an asked note at that line holding the thread.

### BUILD notes

Where it landed: `src/core/guide.ts:296` freshId, `:315` carryReader, `:367` placePointers, `:398` answerLinks; `src/core/services.ts:1006` the carry in guide(), `:1032` guideAsk; `src/server/app.ts:556` and `:566` the ask routes; `src/core/tasks.ts:304` the guideAsk task; `src/core/prompts.ts:534` guideAskSystem.

Bug review (Sonnet), 8 findings:
- The older view hid an asked note on a line that has a guide note: fixed in `olderGuide`, asked notes neither take nor need a free line (test "the older view keeps an asked note…").
- Make again left carried links on renumbered ids: fixed, old ids map to the note now on their line, unmapped links are dropped (test "Make again: carried links follow old notes…").
- The id-rename map changed the model's own notes' links: fixed, the model's links are left alone (same test).
- Two asks on a note with 9 replies could drop the oldest: fixed, the 10-question check runs again at merge. No test (needs two model calls in flight).
- An ask running while Update finishes: the error now says the guide was replaced and to ask again.
- Pointers in files the model did not see: fixed, when only the asked file is sent, pointers must be in it. No test (needs code over the size cap).
- guideAsk saves the normalized guide: not fixed; it only repairs legacy fields, the same as reading it.
- A thread on Make again may join a new note with the same id and anchor but other text: not fixed; low risk, the line text is the same.

Checks: tsc clean (server and web), 165 passed / 4 skipped, browser smoke exit 0.
