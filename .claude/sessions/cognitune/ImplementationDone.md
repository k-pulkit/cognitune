# Implementation — finalized

_Approved-and-implemented designs are archived here as steps complete._

## 2026-12-09 — Phase 2 / Step 1 [build] — Guide task, types, store and the service that places notes
Repo: this repo (branch main)
Status: REVIEW, last batch committed

### SPEC
1. How does the model name a line of a diff, so the service can check it? → (agent, mode loop) The prompt shows each patch as numbered rows with the old and the new line number in two columns. A note names `file`, `side` (`old` or `new`) and `line`. A note with no side is tried on the new side first, then the old.
2. Two notes on the same line, or a note that links to itself or to a dropped note? → (agent, mode loop) The first note on a line wins and later ones are dropped; links to a missing note or to the note itself are removed. The reading order keeps the model's order for notes that survive, then adds the rest in file and line order.
3. The step builds both scopes (a diff and plain files) in the service, so the Explore step only adds the screen. The selection key is passed in by the caller; the key function and the routes are step 2. (agent, mode loop)

### Code
- `src/core/types.ts`: new `GuideNote`, `Guide`. (`ShelfKind` and `JobKind` gain their guide entries in steps 2 and 5, with the routes and the Library tab that need them.)
- `src/core/store.ts:55` `Collections` and `COLLECTIONS`: add `guides: Guide`.
- `src/core/guide.ts` (new): pure functions, no I/O.
- `src/core/tasks.ts`: new task `guide()` with the reply schema.
- `src/core/prompts.ts`: new `guideSystem()` and `guidePrompt()`.
- `src/core/services.ts`: new `Learn.guide(project, req, key)`.
- `src/core/agent/fake.ts`: a `guide` reply with notes on the first file's real lines.
- `test/guide.test.ts` (new).

```ts
// types.ts
export interface GuideNote {
  id: string; file: string; line: number; side: "old" | "new";
  anchor: string;                       // the line's text, trimmed
  kind: "what" | "why" | "watch";
  text: string;
  links: { to: string; label: string }[];
}
export interface Guide extends Shelved {
  id: string; projectId: string; createdAt: string; title: string; summary: string;
  scope: { kind: "diff"; diff: DiffSpec; files: string[]; key: string } | { kind: "files"; files: string[]; key: string };
  notes: GuideNote[];
  route: string[];
}

// guide.ts
export interface PatchRow { old?: number; new?: number; kind: "ctx" | "add" | "del"; text: string }
export function patchRows(patch: string): PatchRow[];
export function numberedPatch(patch: string): string;      // "  286   286   | text", "        288 + | text", "  298       - | text"
export type LineText = (file: string, side: "old" | "new", line: number) => string | undefined;
export function placeNotes(raw: unknown[], rawRoute: unknown, o: { resolve: (rel: string) => string | undefined; lineText: LineText; order: string[] }): { notes: GuideNote[]; route: string[] };

// services.ts
async guide(project: Project, req: { files: string[]; diff?: DiffSpec }, key: string): Promise<Guide>
```

- Limits: a diff with more than 2,000 changed lines, or files with more than 4,000 lines in total, is refused before the model call. At most 20 notes and 3 links per note are kept. Fewer than 3 notes left: the job fails and nothing is saved.
- Tests:
  - `patchRows`: a patch with two hunks → the right old and new numbers on context, added and deleted rows.
  - `placeNotes`: a note on a real line is kept with its anchor; a note on a missing line is dropped and links to it are removed; no side → new, then old; a second note on the same line is dropped; a self link is removed; the route keeps the model's order and adds the rest.
  - `Learn.guide` with the fake agent on a real diff: a saved guide with at least 3 notes, each anchor equal to the real line; scope `diff` with the key.
  - `Learn.guide` on plain files: scope `files`, all notes on side `new`.
  - A stub agent that returns notes only on missing lines: the call throws and no guide is stored.
  - A diff over the limit: throws before the agent is called.

### BUILD notes
- Landed in commits 01f41c5 and 22b8990: `src/core/guide.ts:28` `patchRows`, `src/core/guide.ts:90` `placeNotes`, `src/core/types.ts:522` `Guide`, `src/core/tasks.ts:276` task `guide`, `src/core/prompts.ts:450` `guideSystem`, `src/core/services.ts:923` `Learn.guide`.
- Changed from the code plan: the `ShelfKind` and `JobKind` entries wait for steps 2 and 5 (the web app needs matching entries there).
- Limits as built: 2,000 changed lines for a diff, 4,000 lines for files, fewer than 3 shown lines is refused, at most 20 notes and 3 links per note.
- Bug review (6 found, 6 fixed, each with a test in `test/guide.test.ts`):
  - A reply whose notes did not fit was cached, so "try again" could never work: the guide call is no longer cached.
  - Code that held the bundle's own "(Not included, too large" words was refused as too big: the check now looks at the bundle's last line only (`Workspace.bundleCut`).
  - An untracked file's patch had an empty last row, and a final newline counted as a line: both dropped.
  - A selection with fewer than 3 shown lines cost a model call that could not succeed: refused before the call.
  - The export left out `guides` (and `shelves`): it now walks `COLLECTIONS`.
  - A binary file was explained as text: skipped in both scopes.
- Not fixed, older behaviour: a user git config with `color.diff=always` or an external diff tool would break patch parsing everywhere, not only here.

## 2026-12-09 — Phase 2 / Step 2 [build] — The selection key and the guide routes
Repo: this repo (branch main)
Status: REVIEW, last batch committed

### SPEC
1. `main..feature` names two commits, but the branches move. What makes the key stable? → (agent, mode loop) The key uses the commit ids the two refs point at when the key is made, not the ref names. When a branch moves, the key changes and the old guide shows as out of date.
2. Who replaces the old guide on "Make again", and when? → (agent, mode loop) The service, after the new guide is saved: older guides with the same key are archived. A failed run leaves the old guide in place.
3. The find request sends the ticked files in the body, so it is a POST, not a GET with a long query. (agent, mode loop)

### Code
- `src/core/workspace.ts`: new `Workspace.diffIdentity(spec)`: the repo folder and the commit id of each side; `fixed` is true when both sides are commits.
- `src/core/services.ts`: new exported `guideKey(project, req)` and `findGuide(store, project, req)`; `Learn.guide` archives older guides with the same key after saving.
- `src/core/types.ts`: `JobKind` gains `"guide"`. `web/src/components/Shell.tsx:52` `JOB_NAME`: add `guide`.
- `src/server/app.ts`: `POST /projects/:pid/guides/find`, `POST /projects/:pid/guides` (a job), and `crud("guides")` for list, read and delete. The shelf routes come with the Library step.
- `test/guide.test.ts`: key and route tests.

```ts
// workspace.ts
diffIdentity(spec: DiffSpec): { repo: string; base: string; head: string; fixed: boolean }

// services.ts
export function guideKey(project: Project, req: { files: string[]; diff?: DiffSpec }): string
export function findGuide(store: Store, project: Project, req: { files: string[]; diff?: DiffSpec }): { key: string; guide: Guide | null }

// routes
POST /projects/:pid/guides/find  { files, diff? } -> { key, guide | null }
POST /projects/:pid/guides       { files, diff? } -> 202 Job (kind "guide", resultId = the guide's id)
GET /projects/:pid/guides, GET and DELETE /projects/:pid/guides/:id
```

- Key contents, hashed:
  - two commits: the repo, both commit ids, the sorted file list;
  - staged or uncommitted: the repo, the base commit id, the head word, the sorted file list, and each picked file's patch;
  - files: the sorted file list and each file's content hash.
- Tests:
  - the same selection twice → the same key; the files in another order → the same key; one more file → another key.
  - uncommitted: an edit to a picked file changes the key; an edit to a file that is not picked does not.
  - two commits: the key holds after a new commit on top when the refs are commit ids; a branch name gives a new key after the branch moves.
  - files: an edit changes the key.
  - routes: find misses, make runs a job, find hits with the same guide, make again replaces it (one guide listed), delete removes it, a bad body is a 400.

### BUILD notes
- Landed in commit 39f1cae: `src/core/services.ts::guideKey`, `src/core/services.ts::findGuide`, `src/core/workspace.ts::diffIdentity`, the routes under `// ---- guides` in `src/server/app.ts`.
- Changed from the code plan: `Learn.guide(project, req)` computes the key itself when it reads the code; the route no longer passes it in.
- Bug review (5 fixed, each with a test; 1 left):
  - A diff on a folder that is not a git repo gave a 500: now a 400.
  - Two runs for one selection at the same time left two guides: the service now archives every other guide with the key after its own save.
  - The key was taken before the job started, so an edit during the model call saved the guide under the wrong code's key: the key is now taken when the code is read.
  - A JSON body of `null` gave a 500: now a 400.
  - A diff with no base quietly became a guide of whole files: now a 400.
  - Left: a picked file that does not exist gives a key in files scope; making the guide then fails on the read.

## 2026-12-09 — Phase 2 / Step 2b [build] — A note's title, weight and flags, and the guide's file order
Repo: this repo (branch main)
Status: REVIEW, last batch committed

### SPEC
1. The model leaves out a weight, or writes a flag that is not on the list. Keep the note? → (agent, mode loop) Yes. A missing or unknown weight becomes `core`; unknown flags are dropped; more than 2 flags are cut to the first 2. Only the line decides whether a note is kept.
2. The model's file order names a file twice, a file outside the selection, or misses a file. → (agent, mode loop) The first mention wins and unknown files are dropped. Files it missed are added after it: those with notes in reading order, then those with no notes, with an empty reason.
3. Where are old guides (with `kind`, no weight) brought to the new shape? → (agent, mode loop) When read: in the list and read routes and in find-by-key. The saved files are not rewritten.

### Code
- `src/core/types.ts::GuideNote`: `kind` goes; `title`, `weight`, `flags` come. New `GuideFlag`, `GUIDE_FLAGS`. `Guide` gains `order`.
- `src/core/guide.ts::placeNotes`: fills title, weight and flags. New `placeOrder(...)` and `normalizeGuide(raw)`.
- `src/core/tasks.ts::guide`: the reply schema gains `title`, `weight`, `flags` per note and `order`; `kind` goes.
- `src/core/prompts.ts::guideSystem`: explains the three weights, the flags, the title and the file order.
- `src/core/services.ts`: `Learn.guide` saves `order`; `findGuide` returns a normalized guide.
- `src/server/app.ts`: `crud("guides")` uses `normalizeGuide` as its view.
- `src/core/agent/fake.ts`: the guide reply has titles, all three weights, flags and an order.
- `test/guide.test.ts`: updated and new cases.

```ts
export type GuideFlag = "behavior" | "api" | "data" | "error" | "test" | "perf" | "security" | "todo";
export function placeOrder(raw: unknown, notes: GuideNote[], route: string[], o: { resolve: (rel: string) => string | undefined; files: string[] }): { file: string; why: string }[];
export function normalizeGuide(g: Guide): Guide;   // old kind -> weight, missing title, flags and order filled in
```

- Tests:
  - `placeNotes`: weight missing or unknown → `core`; flags: unknown dropped, duplicates dropped, cut to 2; title missing → the first words of the text.
  - `placeOrder`: the model's order kept; a duplicate and an unknown file dropped; a missed file with notes added in reading order; a file with no notes last with an empty reason; no order at all → reading order.
  - `normalizeGuide`: an old note with `kind: "watch"` → `attention`, other kinds → `core`, title from the text, `order` worked out; a new guide comes back unchanged.
  - Service with the fake agent: the saved notes carry title, weight and flags; `order` lists the files.
  - Route: a guide file saved in the old shape is listed in the new shape.

### BUILD notes
- Landed in commit cb3fb79: `src/core/guide.ts` (`titleFrom`, `clip`, `flagsOf`, `placeOrder`, `normalizeGuide`), `src/core/tasks.ts::guide`, `src/core/prompts.ts::guideSystem`, `src/core/services.ts` (`Learn.guide`, `findGuide`), `src/server/app.ts` (`crud("guides")`).
- Bug review (Opus), 8 findings, all fixed with tests in `test/guide.test.ts`:
  - One unknown flag, or one file with no reason, made the reply check drop the whole `flags` or `order` list. The schema now takes any string as a flag and an optional reason; the service filters.
  - A title made from the text lost `_`, `*` and `>` inside names and code. Text in backticks is now kept as written and only real markdown marks go.
  - The first sentence was cut at "e.g." or after one word; a colon no longer splits.
  - Markdown links are reduced to their text.
  - Text that is only marks gave an empty title; it now falls back to the text.
  - A long title could be cut in the middle of an emoji; the cut now counts characters.
  - A saved note with a bad weight, bad flags or a leftover `kind` was passed through; it is now repaired on read.
  - A model title over 90 characters was cut with no "…".

## 2026-12-09 — Phase 2 / Step 3 [build] — Changes: the Guide tile and foldable, coloured notes in the diff
Repo: this repo (branch main)
Status: REVIEW, last batch committed

### SPEC
1. Where is a note's folded state kept, and what does "Make again" do to it? → (agent, mode loop) In the Changes page, through a `useFolds(guide)` hook. Only the notes the reader folded or unfolded by hand are stored, in the browser's local storage under the guide's id; the rest follow the start rule (Attention and Core unfolded, Minor folded). A guide made again has a new id, so it starts fresh. The store keeps the last 30 guides.
2. "Fold all" and "Unfold all": the open file's notes, or the whole guide's? → (agent, mode loop) The whole guide's, so the next file opens the same way.
3. A jump lands on a folded note. → (agent, mode loop) The note is unfolded and that is remembered, like a click.

### Code
- `web/src/lib/guide.ts`: new `WEIGHTS` and `FLAGS` (label and meaning for each weight and flag), new `useFolds(guide)`.
- `web/src/components/GuideNote.tsx`: `GuideNoteCard` becomes `GuideNoteRow`: a header (fold mark, weight, title, flag chips) and, unfolded, the text and links. 12 px interface font. Colour by weight.
- `web/src/components/DiffView.tsx`: props `notes`, `flash`, `onJump`, `isFolded`, `onToggle`; a note row under its line in unified and split mode.
- `web/src/pages/Changes.tsx`: `useGuide`, `useFolds`, the Notes switch with the two fold buttons, counts in the tree coloured by the file's highest weight, `jump(id)`.
- `web/src/components/ActionPanel.tsx`: the Guide tile after Lens, Notes as a wide button below the tiles, the Guide tab (summary, notes per file, Make / Make again). The legend, filter and file order are step 4.
- `web/src/components/ui.tsx`: `STEPS.guide`.
- `test/ui-smoke.mjs`: a guide on a two-commit diff.

```ts
export interface Folds {
  isFolded: (n: GuideNote) => boolean;
  toggle: (n: GuideNote) => void;
  open: (n: GuideNote) => void;
  setAll: (folded: boolean) => void;
}
export function useFolds(guide: Guide | null): Folds;
```

- Tests (browser smoke test, fake agent):
  - Make a guide on a two-commit diff → 3 note rows under lines of the first file.
  - Start state: the Core and Attention notes show their text, the Minor note shows only its header.
  - A click on a header folds the note; after a page reload it is still folded.
  - "Fold all" → no note text shown; "Unfold all" → all three texts shown.
  - Notes switch Off → no note rows.
  - The tree shows the note count on the file.

### BUILD notes
- Landed in commit ccfc42e: `web/src/components/GuideNote.tsx::GuideNoteRow`, `web/src/lib/guide.ts` (`useGuide`, `useFolds`, `WEIGHTS`, `FLAGS`), `web/src/components/DiffView.tsx` (`notesAt`, note rows), `web/src/pages/Changes.tsx` (switch, fold buttons, counts, `jump`), `web/src/components/ActionPanel.tsx` (tiles, `GuidePanel`), `test/ui-smoke.mjs` (13 guide checks).
- Bug review (Opus): no high findings, 2 medium and 6 low; 7 fixed, 1 left:
  - A guide of the last selection was drawn on a new diff while the lookup ran. The old answer is now kept only for the same files and diff.
  - A jump in whole-file mode scrolled before the whole file had loaded. The note row now scrolls itself into view when it is drawn.
  - A second click on the same link did nothing. Each jump now has its own number.
  - A failed lookup showed an error that could not be closed. Closing it now tries again.
  - A doc comment sat above the wrong function; moved back.
  - The token estimate was still requested on the Guide tab; stopped.
  - With git's `diff.suppressBlankEmpty` on, the server counted one row less per blank line. The patch command now turns it off; test in `test/guide.test.ts`.
  - Not fixed: the smoke test covers only unified mode (split, whole-file and cross-file jumps are not covered; the fake agent writes notes in one file).

## 2026-12-10 — Phase 2 / Step 7 [build] — Explore: a guide for the ticked files
Repo: this repo (branch main)
Status: REVIEW, last batch committed

### SPEC
1. Explore draws a file as one block of highlighted HTML, so a note cannot sit between two lines inside it. How are notes placed? → (agent, mode loop) The file is cut into pieces after each line that has a note; each piece is its own code view numbered from its first line, and the note rows sit between the pieces. Highlighting runs per piece, so a comment or string that spans a cut may lose its colour after the cut; accepted for now.
2. Which files does an Explore guide cover? → (agent, mode loop) The same files the other tiles use: the ticked files, or the open file when nothing is ticked. The lookup runs again when the open file's text is loaded again.

### Code
- `web/src/components/NotedCode.tsx` (new, agent): `NotedCode({ text, lang, notes, ...CodeView props, flash, onJump, isFolded, onToggle })`; with no notes it is a plain `CodeView`.
- `web/src/components/GuideNote.tsx` (agent): new `GuideControls({ view })`, the fold buttons and the Notes switch, used by Changes and Explore.
- `web/src/pages/Explore.tsx` (agent): `useGuideView(context, undefined, file.dataUpdatedAt, setOpenFile)`, `NotedCode` in place of `CodeView`, `GuideControls` in the header, counts in the tree through `meta`, `guide` and `onJump` to the action panel.
- `web/src/pages/Changes.tsx` (agent): uses `GuideControls`.
- `test/ui-smoke.mjs` (agent): an Explore guide on one file.

- Tests (browser smoke test, fake agent):
  - Explore, open a file, Guide tab, Make guide → 3 note rows between the lines of the file, line numbers still in order.
  - A link in a note marks the next note.
  - The tree shows the note count on the file; Notes Off hides the notes.

### BUILD notes
- Landed in commit 4c2d904: `web/src/components/NotedCode.tsx::NotedCode`, `web/src/components/GuideNote.tsx` (`GuideControls`, `NoteCount`), `web/src/pages/Explore.tsx`, `web/src/components/CodeView.tsx` (focus guard), `test/ui-smoke.mjs` (5 Explore checks).
- Bug review (Opus): no high or medium findings; 7 low, 4 fixed:
  - A focus jump after clicks in two pieces did not scroll; the click guard now resets when the line is in another piece.
  - A note on the last line of a file ending in a newline left an empty piece; the trailing empty line is dropped as on the server.
  - A reused piece showed old code while highlighting; pieces are keyed by their whole range.
  - The smoke test's Explore block failed on a reused home; it now clears old guides first.
  - Also fixed: each piece had its own 12px padding; the padding now goes round the whole file.
  - Not fixed: highlighting is decided per piece near 4000 lines; notes past the shown text are counted but not drawn; fold buttons act on the whole guide; the line-start check is weak.
