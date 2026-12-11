# Guide

Status: planned (2026-12-09), not built yet. Plan: Phase 2.
Mock-ups: https://claude.ai/artifact/DSZBAvRoA6zFcYBEfe8w8P

## Contents

- [Overview](#overview)
- [Decisions](#decisions)
- [Components](#components)
- [Data](#data)
- [How a note looks](#how-a-note-looks)
- [Steer, depth and brief](#steer-depth-and-brief)
- [Changed code](#changed-code)
- [Linked lens](#linked-lens)
- [Shelves](#shelves)
- [Ask while reading](#ask-while-reading)
- [The cache key](#the-cache-key)
- [Big selections](#big-selections)
- [Errors and limits](#errors-and-limits)
- [Tests](#tests)
- [Later](#later)

## Overview

A guide is a set of short agent notes shown inside the code you are already reading. Each note sits
under one line. A note can link to another note. The links and a reading order form a small map.

- **In Changes:** you tick files in the tree and press Guide in the action panel. The notes appear
  under lines of the diff. The summary and the map show in the action panel.
- **In Explore:** you tick files and press Guide. The notes appear under lines of the files.
- **In the Library:** a guide is a saved item on a new Guides tab, with a shelf like a lens.

**Who it's for:** someone reading a change or a set of files who wants the explanation next to the
code, not in a separate long document.

**How we'll know it worked:** for a real 5-file diff, the notes land on the right lines, every link
jumps to its target, and opening the same selection again shows the guide with no model call.

## Decisions

Made on 2026-12-09 by the user (all picks accepted):

- **Name:** Guide.
- **Walk:** stays as it is; decide about replacing it after using guides for a while.
- **Map:** an ordered list with a reason between entries. No drawn graph.
- **Answering a note:** not in the first version; see [Later](#later).
- **First view:** Changes, then Explore.
- **A selection that is too big:** refused above about 2,000 changed lines, with a message.
- **Make again:** replaces the guide for that selection.

Added on 2026-12-09 by the user, after the first demo (all picks accepted):

- **Weight replaces kind:** Minor, Core, Attention; What / Why / Watch are gone.
- **Flags:** up to 2 per note from a fixed list of 8.
- **Folding:** notes fold to a one-line title; Attention and Core start unfolded, Minor folded; the state is remembered per guide.
- **Legend:** in the Guide tab, with counts, and it filters by weight.
- **Files in review order:** in the Guide tab, from the model, with a reason per file.
- **Tiles:** Guide comes right after Lens; Notes is a wide button below the eight tiles.

Added on 2026-12-10 by the user (all picks accepted):

- **Depth:** three levels, Light, Standard and Thorough, like the lens's depth control.
- **Note cap:** 30 notes for Thorough, 20 otherwise.
- **Brief:** the summary is a "What this change does" heading with a brief of 3-5 sentences.
- **Linked lens:** a guide can make one linked lens; deleting the guide deletes the lens, deleting
  the lens alone keeps the guide.
- **Shelves:** guides get shelved and unshelved views like the other kinds.

## Components

```mermaid
flowchart LR
  A[Action panel: Guide tile] -->|POST /guides| R[Routes]
  R -->|find by key| S[(Store: guides)]
  R -->|no guide yet: start a job| G[Service: guide]
  G --> T[Task: guide, zod schema]
  T --> M[Model]
  G -->|check and place notes| S
  S --> D[DiffView / file view: notes under lines]
  S --> P[Action panel: summary and map]
  S --> L[Library: Guides tab]
```

- **Task `guide`** (`src/core/tasks.ts`): the prose and the zod schema for the model's reply, in the
  same task-object form as the lens task. Input: the patches, or the file texts.
- **Service `guide()`** (`src/core/services.ts`): calls the task, then checks every note against the
  code it was given. A note on a line that is not in the patch is dropped. A link to a note that
  was dropped is removed. The reading order keeps only notes that exist.
- **Store**: a new `guides` collection, one JSON file per guide, like `walks`.
- **Routes** (`src/server/app.ts`): find the guide for a selection key; start the job that makes
  one; the usual read, delete and shelf routes.
- **Changes page**: the Guide tile and its panel in `ActionPanel`; notes drawn between rows in
  `DiffView` (split, unified and whole-file modes); a Notes on/off switch in the diff header; a
  note count per file in the tree.
- **Explore page**: the same tile; notes drawn under lines of the file view.
- **Library page**: a Guides tab with a row per guide and a mark when its code has changed.

Checked in the code on 2026-12-09:

- `DiffView` draws each diff row as a React element in both modes, so a note is one more row
  between two code rows.
- The Explore file view (`CodeView`) is not an editor. It is one block of highlighted HTML, so a
  note cannot be put between two lines of it. `CodeView` has a `firstLine` prop: the file is drawn
  as several `CodeView` pieces, cut after each line that has a note, with the note between pieces.
- The action panel shows a tile's own panel below the tile grid (the Notes tile does this). The
  summary and the map go there. The panel's smallest width is 300 px, which fits the list map.

## Data

```ts
interface Guide extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  title: string;
  summary: string;                 // two or three sentences
  scope:
    | { kind: "diff"; diff: DiffSpec; files: string[]; key: string }
    | { kind: "files"; files: string[]; key: string };
  notes: GuideNote[];
  route: string[];                 // note ids in reading order
  order: { file: string; why: string }[];   // the files in review order, each with a short reason
}

interface GuideNote {
  id: string;
  file: string;
  line: number;
  side: "old" | "new";             // "new" for a file scope
  anchor: string;                  // the line's text, to find it again after edits
  title: string;                   // the folded row, 3-8 words
  weight: "minor" | "core" | "attention";
  flags: GuideFlag[];              // 0-2 from the fixed list
  text: string;                    // markdown, a few sentences
  links: { to: string; label: string }[];
}

type GuideFlag = "behavior" | "api" | "data" | "error" | "test" | "perf" | "security" | "todo";
```

A guide has 5 to 15 notes. The prompt asks for that range; the service does not enforce it.

A guide saved before weights existed has a `kind` and no weight. It is read as: `watch` becomes
`attention`, anything else `core`; the title is the first words of the text; the file order is
worked out from the reading order.

## How a note looks

**Weight** says how important a note is and sets its colour.

| Weight | Shown as | Means | Colour |
|---|---|---|---|
| `minor` | Minor | a small or mechanical change; safe to skim | grey |
| `core` | Core | the change's main logic; read this to understand it | blue (the accent) |
| `attention` | Attention | a risk, a behaviour change or a thing left out; check this | amber |

**Flags** say what kind of thing the note is about. A note has up to 2, as small chips in its header.

| Flag | Means |
|---|---|
| `behavior` | what the program does changes here |
| `api` | a function signature, a route or a data shape changes |
| `data` | stored data or its format is touched |
| `error` | an error or failure path |
| `test` | this is a test, or the note says what is not tested |
| `perf` | speed or memory |
| `security` | input checks, secrets, access |
| `todo` | left out on purpose, or unfinished |

**Folding.** Folded, a note is one row: the colour bar, the weight, the title, the flags. Unfolded,
it also shows the text and the links.

- A click on a note's header folds or unfolds it.
- "Fold all" and "Unfold all" sit next to the Notes switch in the diff header.
- A jump through a link, the map or the file list unfolds the target note.
- Notes start with `attention` and `core` unfolded and `minor` folded.
- The fold state is remembered per guide in the browser.

**Text size.** The note text uses the interface font one step below the code's size (code 13 px,
notes 12 px). The title is the same size in medium weight. Inline code in a note uses the code font.

**Legend and filter.** The Guide tab of the action panel shows the three colours with their
meaning and a count each. A click on a weight shows only notes of that weight; a second click
shows all again.

**Files in review order.** The Guide tab lists the files numbered in the order to review them,
not in tree order. Each row has the file, a few words on why it comes at that place, and a dot per
note in the note's colour. A click opens the file at its first note. The order comes from the
model (`order`); when the model leaves it out, the file of the first note in the reading order
comes first. Ticked files with no notes come last, greyed.

## Steer, depth and brief

**Steer.** The Guide tab has a text box for an extra instruction ("focus on the error paths",
"explain for someone new to React"). It goes into the prompt as the reader's steer and is saved on
the guide (`steer`, at most 2000 characters). "Make again" keeps the saved steer unless the reader
changes the box. The steer is not part of the cache key: a selection has one guide.

**Depth.** Beside the steer box, three choices, saved on the guide (`depth`) and kept by "Make
again" like the steer. Not part of the cache key.

| Depth | Notes | What the model writes |
| --- | --- | --- |
| Light | 5-8 | Only Core and Attention notes, short. For code you know. |
| Standard (default) | 8-15 | Today's guide. |
| Thorough | 15-30 | Every function touched; explains names, patterns and library calls a newcomer would not know; more Minor notes. For unknown code. |

The placing cap follows the depth: 30 notes for Thorough, 20 otherwise. The minimum stays 3.

**Brief.** The summary at the top of the Guide tab has the heading "What this change does" (in
Explore: "What this code does") and a brief of 3-5 sentences: what the code does, why, and where to
start. The model writes it in the existing `summary` field; guides saved before keep their summary
under the same heading.

## Changed code

When the selection has no guide for exactly this code but has one for older code
(same repo, From, To and files, another key), that guide stays on screen. The Guide tab and the diff
header say "The code changed since this guide was made" with an Update button. A note is shown only
when its line still has the text the note was written for (`anchor`); the others are hidden and
counted in the notice. Update makes the guide again for the code as it is now (step 8 makes this
cheaper: only changed files go back to the model).

## Linked lens

The Guide tab has a "Make a lens" button. It starts a lens job for the same files (in Changes, the
same From and To), with the guide's brief and the titles of its notes as extra context, and the
guide's steer as the lens's steer. The new lens is saved with `guideId`, and the guide gets
`lensId`. One linked lens per guide: when the guide has a lens, the button reads "Open lens"; the
lens page shows "Made from a guide" with a link back.

- Deleting the guide also deletes its linked lens.
- Deleting the lens alone keeps the guide; the guide's `lensId` is cleared, and the button reads
  "Make a lens" again.
- "Make again" on the guide keeps the link; the lens is not remade.

## Shelves

Guides get shelves like the other kinds (`ShelfKind` gains `guides`), with the same shelved and
unshelved views in the Library's Guides tab. The shelving model gets, per guide: its title, its
brief, the files, and the titles of its Attention and Core notes. A linked lens is not shelved on
its own: it shows nested under its guide's row, on the guide's shelf.

## Ask while reading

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

Asked notes go to the end of the guide's map and are not added to the reading route. An answer on a
note may also link to notes and add pointer notes, the same way as an answer on a selection.

**Errors and limits.** Question at most 1000 characters. A selection over 80 lines is refused ("select
fewer lines"). A selection on lines with no guide yet: the button is not shown.

## The cache key

The key answers one question: is this guide still about the code on the screen?

- **Two commits:** the repo, both commit ids (resolved from the refs) and the sorted list of ticked
  files. This never goes out of date.
- **Staged or uncommitted:** the repo, the base commit id, the sorted file list and a hash of the
  patch text of those files. Any edit changes the hash.
- **Files in Explore:** the sorted file list and a hash of the files' contents.

A guide whose key no longer matches is not deleted. It shows as "code changed since" in the Library
and can still be opened. The last phase step keeps its notes where their lines still exist.

## Big selections

A guide on ticked files pastes every line into one model call, up to 4,000 lines. An agent that can open
files itself (the Claude Code, Codex and Copilot CLIs, which run with read-only tools) can take more:

- Above 4,000 lines, the prompt holds a map instead of the code: each file's path and line count. The
  system prompt tells the model to open each file with its Read tool (Grep to find things) before writing
  notes on it, using the line numbers the tool shows.
- Limits for this mode: at most 50 files and 40,000 lines. Above them, no model call; the panel says to
  tick fewer files.
- The direct-API agent cannot open files, so it keeps the 4,000-line limit; its message says why.
- The call may take longer: it gets three times the usual time limit.
- Notes are checked against the files on disk, as before, so a note on a line that is not there is
  dropped the same way.
- The Guide tab lists the ticked files that got no notes, so a file the model skipped shows.
- Update sends a map only when the changed files are still above 4,000 lines; otherwise it pastes them.
- A diff guide is unchanged: it sends the changed rows, up to 2,000 changed lines.

## Errors and limits

- The selection has no text changes (a rename only, a binary file): no guide; the panel says why.
- A deleted file: notes go on the old side only.
- The model returns a note on a line that is not there: the note is dropped. If fewer than 3 notes
  are left, the job fails with a message and nothing is saved.
- The selection is too big (above about 2,000 changed lines): no model call; the panel says to tick fewer files.
- The job fails or is stopped: nothing is saved; the panel offers the button again.

## Tests

- Service, with the fake agent: notes on real lines are kept; a note on a missing line and the
  links to it are dropped; fewer than 3 notes left fails.
- Key: the same selection gives the same key; an edit to a staged file changes it; file order does
  not matter.
- Routes: make, find by key (hit and miss), delete, shelf.
- Browser smoke test: make a guide in Changes with the fake agent, see a note under its line, jump
  through a link, find the guide on the Library's Guides tab.

## Later

- A drawn graph for guides with many linked places.
- Quiz or cards made from a guide.
