# Implementation (in progress) — cognitune

## Phase 2 / Step 11 [build]: the ask parts on screen

Status: CLOSE.
Design: [guide § Ask while reading](design/guide.md#ask-while-reading)

### SPEC

- Which side does a selection in a diff use? (agent, mode loop) The new side when both ends of the selection have a new line number (context and added rows), else the old side when both have an old number (deleted rows). A selection from an added row to a deleted row shows no button. In the split view a context row's left cell carries its new number too, so selecting unchanged code on either side asks on the new side.
- What does the button do on a bad selection? (agent, mode loop) No button when the guide is missing or made for older code, when the selection is inside a note or a text box, or crosses files. Over 80 lines: the button shows, disabled, saying "Select at most 80 lines".
- After an answer: (agent, mode loop) a selection answer opens and jumps to the new note; a note answer adds to the open note's thread. A bottom-right toast shows "Asking… Ns" and errors.

### Code

- `web/src/components/CodeView.tsx` root: `data-first-line={firstLine}`, so a selection maps to file lines.
- `web/src/components/DiffView.tsx`: rows carry `data-old` / `data-new` line numbers (unified row; split cells, the left cell of a context row also `data-new`). New prop `bars?: {side, from, to}[]` adds class `asked-bar` to rows in range. Passes `onAsk`/`askBusy` to note rows.
- `web/src/components/NotedCode.tsx`: passes `onAsk`/`askBusy` to note rows.
- `web/src/components/AskOnSelect.tsx` (new): `AskOnSelect({ root, file, busy, onAsk(sel, question) })`, the Revise pattern: button "Ask about these lines" under the selection, then a box with the lines and a textarea. `linesOf(selection): { side, from, to } | { error } | null`.
- `web/src/components/GuideNote.tsx`: a "you asked" mark and the question for `note.asked`; the thread (question, answer markdown, links); an "Ask about this" button that opens a textarea (disabled at 10 questions or while asking).
- `web/src/components/Revise.tsx`: `ReviseToast` gains `verb` (default "Rewriting").
- `web/src/lib/guide.ts`: `GuideView` gains `ask: { canAsk, busy, elapsed, error, clearError, lines(file, sel, q), note(id, q) }` on its own `useJob`, and `bars(file)` for the open asked notes with `lines`. After a selection answer, jump to the new asked note.
- `web/src/pages/Explore.tsx`, `Changes.tsx`: a ref on the code pane, `<AskOnSelect>`, the toast, `bars` (Explore as `marks` with class `asked-bar`).
- `web/src/index.css`: `.asked-bar` (an accent bar on the left of the line).
- `test/ui-smoke.mjs`: select lines 2-3 in Explore with a guide, ask, see the "you asked" note; ask on a note, see the thread.

Test cases:
- select two lines in a guided file → button → ask → a note with "you asked" under the last line, the toast clears.
- ask on a note → its thread shows the question and the fake answer.
- no guide → no button.

### BUILD notes

Where it landed: `web/src/components/AskOnSelect.tsx:44` linesOf, `:65` AskOnSelect, `:176` GuideAskLayer; `web/src/components/GuideNote.tsx:25` GuideNoteRow (mark, thread), `:101` AskNote; `web/src/lib/guide.ts:304` the ask calls, `:320` bars; `web/src/components/DiffView.tsx:171` barred, row `data-old`/`data-new`; `CodeView` root `data-first-line`. `GUIDE_THREAD_MAX` moved to `src/core/types.ts` (re-exported from guide.ts).

Found while building: the new `useRef` in Changes sat after the loading early return (hook order error); moved up.

Bug review (Sonnet), 5 findings:
- A triple click in a diff took the next row too: fixed, a line counts only when some of its text is selected (smoke "a triple click in the diff asks about that one line"). The smoke also showed that a triple click on the last row ends in the pane divider outside the code box; one end inside the box is now enough.
- A triple click on a split deleted row gave an error or no button: fixed by the same change.
- The button showed on a file the guide does not cover: fixed, it needs the file in the guide's scope. No test.
- A triple click on the last line of a piece with a note under it: fixed by the same change (note text never counts).
- An element end point picked the child after the end: gone, line detection no longer reads end points.

Checks: tsc clean (server and web), 165 passed / 4 skipped, browser smoke exit 0 (3 new ask checks, 2 triple-click checks, 1 diff selection check).
