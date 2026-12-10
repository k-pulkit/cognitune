# Guide (draft)

Status: DRAFT — in review. This is not the real file; on approval it becomes `design/guide.md`.
Mock-ups: https://claude.ai/artifact/DSZBAvRoA6zFcYBEfe8w8P

Open markers: 2 `[ASSUME]` (the kinds of note, and 5 to 15 notes per guide). Say so if either is wrong.

## Contents

- [Overview](#overview)
- [Decisions](#decisions)
- [Components](#components)
- [Data](#data)
- [The cache key](#the-cache-key)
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
}

interface GuideNote {
  id: string;
  file: string;
  line: number;
  side: "old" | "new";             // "new" for a file scope
  anchor: string;                  // the line's text, to find it again after edits
  kind: "what" | "why" | "watch";
  text: string;                    // markdown, a few sentences
  links: { to: string; label: string }[];
}
```

`[ASSUME]` Three kinds of note are enough: what the line does, why it changed, and a risk to watch.

`[ASSUME]` A guide has 5 to 15 notes. The prompt asks for that range; the service does not enforce it.

## The cache key

The key answers one question: is this guide still about the code on the screen?

- **Two commits:** the repo, both commit ids (resolved from the refs) and the sorted list of ticked
  files. This never goes out of date.
- **Staged or uncommitted:** the repo, the base commit id, the sorted file list and a hash of the
  patch text of those files. Any edit changes the hash.
- **Files in Explore:** the sorted file list and a hash of the files' contents.

A guide whose key no longer matches is not deleted. It shows as "code changed since" in the Library
and can still be opened. The last phase step keeps its notes where their lines still exist.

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

- Answer a note with a follow-up question.
- A drawn graph for guides with many linked places.
- Quiz or cards made from a guide.
