# Plan — cognitune

**Goal:** keep improving cognitune (CLI, web app, VS Code extension) in small, released steps.
**Repos:** this repo (branch main)
**Mode:** loop

## Phase 18 — Reading help in the VS Code editor

- [~] Step 1 [spike]: a throwaway extension answers, in half a day at most: do Alt+A and Alt+A twice both fire, and can a comment box stream text, stay until Escape and sit in a diff? — why spike: the rest depends on what VS Code allows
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
