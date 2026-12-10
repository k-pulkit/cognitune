# Draft — guide: ask while reading

Status: draft for review. Goes into `design/guide.md` as a new section "Ask while reading" and into
`Plan.md` as Steps 10 and 11, before the release steps 6 and 9. Your answers are already in it:
the answer to a selection is a new note, asked notes are kept by Update and Make again, and you can
ask on any note or on any selection.

## Design section (for design/guide.md)

### Ask while reading

**Who it's for:** a reader in the middle of a guide who has a question about the code in front of them.
**How we'll know it worked:** they select lines, ask, and a note with the answer appears under those
lines within one model call; it is still there after Update or Make again.

**Two ways to ask.**
- **On a selection.** Select one or more lines in a guided diff (Changes) or file (Explore). An
  "Ask about these lines" button appears beside the selection, the same pattern as the lens's
  "redo this part" (`web/src/components/Revise.tsx`). The answer becomes a new note under the last
  selected line.
- **On a note.** Each note, unfolded, has an "Ask about this" box. The answer is added under the note
  as a short thread: your question, then the answer. More questions add to the same thread.

**Select code, answer anywhere.** You drag over lines of code, as you would to copy them; you do not
pick files. Those lines sit in one file and on one side of a diff; a selection
that crosses files is refused ("select lines in one file"). The answer can reach further than the
selection when the question needs it:
- It can link to existing notes anywhere in the guide, with a label, like any note's links.
- It can add up to 3 short pointer notes at other lines in the guide's files ("this is where the value
  comes from"), each marked "you asked" and linked from the answer, so the map shows the path.

**What the model sees.** The selected lines (or the note's line and text), about 40 lines of code
around them, the guide's brief, every note's id, file, line and title, and the code of the guide's
other files (as the guide itself was made from, within the same size cap; past the cap, only the
selected file and the note titles). One model call, no cache. The answer is a few sentences of
markdown with a 3-8 word title, a weight, up to 2 flags and its links; pointer notes have the same
shape. Pointer notes are placed and checked like the guide's own notes (`placeNotes`); one that misses
its line is dropped, and the answer still stands.

**Data.**
- `GuideNote` gains `asked?: { question: string; lines?: [number, number] }`: set on a note made from
  a selection; `lines` is the selected range, shown as a bar beside those lines when the note is open.
- `GuideNote` gains `thread?: { question: string; answer: string; at: string }[]`: questions asked on
  the note, oldest first. At most 10 per note.
- An asked note draws in the note style with a "you asked" mark. The legend, the weight filter, the
  counts and the map treat it as a note. It is not in the reading route unless it links to a note there.

**Kept by Update and Make again.** Asked notes and threads are the reader's, so neither is lost:
- Update keeps them as it keeps unchanged notes; an asked note in a changed file is found again by its
  line text (`relocate`), and hidden if the text is gone.
- Make again carries every asked note and every thread to the new guide the same way; a thread on a
  note the new guide does not have moves to an asked note at that line.

**Routes.**
- `POST /guides/:id/ask` `{ file, side, from, to, question }` → a job; its result is the updated guide.
- `POST /guides/:id/notes/:noteId/ask` `{ question }` → a job; the same.
- Both refuse a guide whose code changed since (the lines may not match): "Update the guide first."

**Errors and limits.** Question at most 1000 characters. A selection over 80 lines is refused ("select
fewer lines"). A selection on lines with no guide yet: the button is not shown.

## Plan steps (for Plan.md, Phase 2)

- [ ] Step 10 [build]: ask on a selection or a note: the ask task and prompt, `asked` and `thread` on
  notes, the two ask routes, and asked notes and threads kept by Update and Make again — why: new logic;
  a wrong carry-over loses the reader's questions. design: [guide § Ask while reading](design/guide.md#ask-while-reading)
- [ ] Step 11 [build]: the ask parts on screen: "Ask about these lines" on a selection in Changes and
  Explore, the "Ask about this" box and thread on a note, the "you asked" mark and range bar — why: new
  screen parts on the Revise selection pattern. design: [guide § Ask while reading](design/guide.md#ask-while-reading)

## Markers

- [ASSUME] An answer on a note (a thread reply) may also link to notes and add pointer notes, the same way.
- [ASSUME] Asked notes go to the end of the guide's map and are not added to the reading route.
- [VERIFY] The diff rows in Changes carry a line number and side the selection can read, as
  `CodeView` does with `data-line` for Explore.
