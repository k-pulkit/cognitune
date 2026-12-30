# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 17 — Cleanup after reading help

- [x] Step 1 [build]: code is coloured once per file, not on every click — why: a click on a name freezes the page 0.6 s on 1,000 lines, almost 2 s on 3,000. Outcome 2026-12-30: 296/296 tests, 176 browser checks, commit 9ac9326
  - [x] 1.1 marking a line changes only that line, not the whole file's colouring
  - [x] 1.2 a file with notes or answers in it is coloured once, then cut into parts; a long comment keeps its colour after a cut
- [x] Step 2 [build]: three wrong behaviours, each with a test — why: seen in a browser with the released build. Outcome 2026-12-30: 298/298 tests, 181 browser checks, commit ed899cb
  - [x] 2.1 an answer that is cut off (server stopped) says so; today it looks complete
  - [x] 2.2 an answer left open is still there, and still being written, after a switch to another page; only Escape, Close or a new Alt answer ends it
  - [x] 2.3 Escape closes the Alt answer first, then the ask box; with answers in the code, one Escape closes both
- [x] Step 3 [build]: the API helper stops claiming to look things up — why: it has no tools, but its instructions tell it to search the project and cite lines (from reading the code, not run). Outcome 2026-12-30: 18/18 helper tests (against a local stand-in for the API), commit aa13fb7
  - [x] 3.1 with an API key, answers rest only on the text it was sent, and it says when that is not enough
- [x] Step 4 [build]: the parts VS Code will share move out of the web app — why: Phase 18 needs them; copying them would be new debt. Outcome 2026-12-30: 307/307 tests, 181 browser checks, commit 0ed098b
  - [x] 4.1 reading the answer stream, notes and cards in `src/core`, used by the web app and the extension
  - [x] 4.2 one pattern for "file:12-20"; today there are four
- [~] Step 5 [quick]: split and tidy the reading-help code — why quick: no behavior change
  - [x] 5.1 `CodeNames.tsx` (675 lines, five jobs) becomes the name strip, the uses list, the pointer and keys, and the answer card
  - [x] 5.2 one store for open answers and marked code, one "code was redrawn" watcher, one previous/next bar
  - [x] 5.3 card links are no longer disguised as file links (`card:2`)
  - [x] 5.4 selection code moves out of the `AskOnSelect` component, which `lib/` files import from
- [~] Step 6 [quick]: unit tests for selected code, the Alt tap and dragging; `docs/TECH-DEBT.md` updated, no tasks: one small change — why quick: tests and text; only the browser test covers these now
- [ ] Step 7 [quick]: the app's Help, `cognitune help`, the README and the npm and Marketplace pages lead with Alt and Alt twice, then guides, lenses and the rest, with fresh demo screenshots, no tasks: text, pictures and order only — why quick: no behavior change; the user finds them easy to miss

## Phase 18 — Reading help in the VS Code editor

- [ ] Step 1 [spike]: a throwaway extension answers, in half a day at most: do Alt+A and Alt+A twice both fire, and can a comment box stream text, stay until Escape and sit in a diff? — why spike: the rest depends on what VS Code allows
- [ ] Step 2 [build]: Alt+A explains the name at the cursor, or the selected code, in a box under the line — why: the short answer without opening the panel
  - [ ] 2.1 the answer streams into the box, with the name of the agent that wrote it
  - [ ] 2.2 the selected code stays marked, and the box stays through tab switches while the file is open, until Escape or a new Alt+A
  - [ ] 2.3 a file with unsaved edits is explained as it is on screen
  - [ ] 2.4 a follow-up question can be typed in the box
  - [ ] 2.5 a clear message when no agent is set up or the server cannot start
- [ ] Step 3 [build]: the answer's notes appear under their own lines, in other files too — why: the answer is often somewhere else
  - [ ] 3.1 notes in this file and in other files, all gone on Escape
  - [ ] 3.2 file and line mentions are links that jump there, with next and previous note
- [ ] Step 4 [build]: Alt+A twice opens VS Code's input box for a question about the project — why: exploring by asking
  - [ ] 4.1 the question takes the open file and the selected code with it
  - [ ] 4.2 each card is a box on its own lines; the summary links to the cards
- [ ] Step 5 [build]: both work in VS Code's diff view, on the new and the old side — why: reviewing what an agent changed
  - [ ] 5.1 a question from a diff carries the change with it
  - [ ] 5.2 removed lines can be selected and asked about
- [ ] Step 6 [quick]: Help, both READMEs, CHANGELOG, no tasks: one small change — why quick: text only
