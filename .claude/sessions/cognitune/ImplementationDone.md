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
# Implementation (in progress) — cognitune

## Phase 2 / Step 4b [build]: steer, depth and brief for the guide

Status: CLOSE.
Design: [guide § Steer, depth and brief](design/guide.md#steer-depth-and-brief)

### SPEC

1. Depth values: their own list `GUIDE_DEPTHS = ["light","standard","thorough"]`, not the lens's
   `overview|standard|deep`: the labels differ, and a saved guide should say what the reader saw. (agent, mode loop)
2. "Make again keeps the steer": the Guide tab fills the steer box and depth from the guide on screen,
   and every make sends both. The server does not look up an old guide: what is sent is what is used,
   so there is one rule and the find route stays a pure read. (agent, mode loop)

### Code

**Code references**
- `src/core/types.ts::Guide`: add `GUIDE_DEPTHS`, `GuideDepth`, `steer?: string`, `depth?: GuideDepth`.
- `src/core/guide.ts`: `GUIDE_DEPTH` table (notes range, cap, prompt line per depth); `placeNotes` gets `max`
  in its options in place of the fixed `MAX_NOTES`; `normalizeGuide` keeps `depth` only when valid.
- `src/core/guide-source.ts`: `GuideMake = GuideReq & { steer?, depth? }`.
- `src/core/prompts.ts::guideSystem(scope, depth)`: the depth line; summary asks for a 3-5 sentence brief.
  `guidePrompt(code, steer?)` adds "THE READER'S STEER".
- `src/core/tasks.ts::guide(scope, depth)`: notes `.describe` from the depth table; summary "3-5 sentences".
- `src/core/services.ts::Learn.guide(project, req: GuideMake)`: clean steer (trim, 2000), depth (default standard),
  pass to prompt/task/placeNotes, save both.
- `src/server/app.ts` POST /guides: read `steer`, `depth` from the body (bad depth → standard).
- `src/core/agent/fake.ts`: honour the cap (no change if it already writes few notes).
- `web/src/lib/guide.ts::useGuide`: `make(opts: {steer, depth})`.
- `web/src/components/GuidePanel.tsx`: steer textarea + depth `Segmented`, filled from the shown guide; the
  saved steer shown under the brief.

**Interfaces**
```ts
export const GUIDE_DEPTHS = ["light", "standard", "thorough"] as const;
export type GuideDepth = (typeof GUIDE_DEPTHS)[number];
export interface GuideMake extends GuideReq { steer?: string; depth?: GuideDepth }
export const GUIDE_DEPTH: Record<GuideDepth, { notes: string; max: number; ask: string }>;
placeNotes(raw, route, { resolve, lineText, order, max })
```

**Test cases**
- placeNotes with max 30 keeps 25 notes; with max 20 keeps 20.
- normalizeGuide drops an unknown depth, keeps "thorough"; old guides with no depth/steer load unchanged.
- guideSystem("diff","light") mentions 5-8 notes; "thorough" mentions 15-30.
- guidePrompt(code, "focus on errors") holds the steer; without steer it is just the code.
- Route: POST /guides with steer and depth → saved guide has both (fake agent).
- Smoke: the Guide tab shows the steer box and depth; a guide made with a steer shows it after reload.

### BUILD notes

Landed in commit dff7a73: `src/core/prompts.ts::GUIDE_DEPTH`, `src/core/guide.ts::depthOf`, `placeNotes` (`max`),
`src/core/guide-source.ts::GuideMake`, `src/server/app.ts::guideReq`, `src/core/services.ts::Learn.guide`,
`web/src/components/GuidePanel.tsx::MakeForm`, `web/src/lib/guide.ts::DEPTHS`.
Plan change: the depth table went to prompts.ts (beside the lens's DEPTH), not guide.ts.

Bug review (Opus): no high or medium findings; 3 low, all fixed:
- The form showed while the lookup ran, so a found guide remounted it over typed text: hidden while loading.
- The cap test could not tell 20 from 30: now 40 notes on 40 lines, 20 kept for standard, 30 for thorough.
- A typed steer carried over to another selection with no guide: the form key includes the files.
152 tests and the browser smoke test pass.
# Implementation (in progress) — cognitune

## Phase 2 / Step 4c [build]: "Make a lens" from a guide, linked both ways

Status: CLOSE.
Design: [guide § Linked lens](design/guide.md#linked-lens)

### SPEC

1. Where the link lives: only on the lens (`lens.guideId`). The guide's lens is found by that field when a
   guide is read and sent as `lensId`, never stored on the guide. A lens refresh makes a new lens id, so a
   stored `guide.lensId` would go stale on every refresh; one stored side cannot disagree with itself.
   Deleting the lens alone then unlinks it with no extra code. (agent, mode loop; differs from the design's
   wording "guide.lensId", same behaviour.)
2. Deleting a guide also deletes its lens, done here (not left to Step 5), so no lens ever points at a
   missing guide. (agent, mode loop)

### Code

- `src/core/types.ts`: `Lens.guideId?`; `GuideRead = Guide & { lensId?: string }`.
- `src/core/prompts.ts`: `LensExtras.guide?` and its prompt section; `GUIDE_LENS_DEPTH` light→overview,
  standard→standard, thorough→deep.
- `src/core/services.ts`: `lens()` takes `guide?: Guide`, sets `guideId` (kept from `old` on a refresh);
  `guideLens(project, guideId)` returns the linked lens or makes one; `linkedLens(pid, guideId)`.
- `src/server/app.ts`: guides read through `withLens`; `POST /guides/:id/lens` job; `DELETE /guides/:id`
  also archives the linked lens.
- `web`: GuidePanel "Make a lens" / "Open lens"; Lens page "Made from the guide …" link; `guideHref`
  (Explore `?pick=`, Changes `?repo&base&head`).

Tests: make → lens has guideId and the guide's files/diff/steer, find returns lensId; again → same lens, no
new job output; lens refresh keeps guideId; delete lens → find has no lensId; delete guide → lens gone.

### BUILD notes

Landed in commit 9359ee2: `src/core/guide-source.ts::lensesByGuide`, `linkedLens`, `archiveGuide`;
`src/core/services.ts::Learn.guideLens`; `src/core/prompts.ts::guideContext`, `GUIDE_LENS_DEPTH`;
`src/server/app.ts` guide routes (`guideView`, `POST /guides/:id/lens`, `DELETE /guides/:id`);
`web/src/components/GuidePanel.tsx::LensButton`; `web/src/pages/Lens.tsx::MadeFromGuide`;
`web/src/lib/guide.ts::guideHref`; `web/src/pages/Changes.tsx` `base`/`head`/`pick` params.
Beyond the plan: the cascading delete (planned for Step 5) and the Changes params (Step 5's "open a row
back into its selection") were needed here for the link back.

Bug review (Opus): 2 medium, 7 low. Fixed:
- Make again archived the old guide directly, leaving its lens orphaned: every guide removal goes through `archiveGuide` (test).
- A cold load of Changes cleared `do=guide` before the action panel mounted: `do` is kept.
- `guideLens` used the stored guide, not today's shape: normalised first.
- Two lenses for one guide: the delete removes every linked lens (test).
- No wanted file left in the diff ticked nothing: falls back to the usual rule.
- A link with no repo left stale params: refs are applied with the current repo.
- A split doc comment in guide-source.ts; the guides list now reads the lenses once.
Not fixed: Settings > Storage "remove" erases a guide file without its lens; the lens page hides the dead link.
153 tests and the browser smoke test pass.
# Implementation (in progress) — cognitune

## Phase 2 / Step 4 [build]: the Guide tab's legend, filter, file order, map and "code changed since"

Status: CLOSE.
Design: [guide § How a note looks](design/guide.md#how-a-note-looks), [§ Changed code](design/guide.md#changed-code)

### SPEC

1. Which notes of an older guide still show: decided on the server inside the find route, with the
   same line reader the guide was made with (`guideSource(...).lineText`). A note shows when the line
   at its number still has its anchor text; no model call. The web never compares text itself. (agent, mode loop)
2. "Same selection, older code": same files (sorted), and for a diff the same repo, From and To as
   typed. The newest such guide is shown. (agent, mode loop)

### Code

- `src/core/guide-source.ts::findGuide` returns `older?: { guide, hidden }` when no guide has this key.
- `web/src/lib/guide.ts`: `GuideCtl.stale`; `GuideView.only`/`setOnly` (weight filter), `weightCounts`;
  `notesIn` and `jump` respect the filter.
- `web/src/components/GuidePanel.tsx`: takes the view; legend with counts as filter buttons; files in review
  order with a dot per note; the map (route, with link labels between steps); the stale notice with Update.
- `web/src/components/GuideNote.tsx::GuideControls`: the stale line in the file header.
- `ActionPanel`: `guide?: GuideView` replaces `guide` + `onJump`.

Tests: findGuide after an edit → older guide, notes on edited lines hidden and counted; another selection →
no older guide. Smoke: legend filter hides other weights; file list click jumps; map lists the route;
edit a file in Explore → notice and Update.

### BUILD notes

Landed in commit 8a5195a: `src/core/guide-source.ts::findGuide` (`older`), `sameSelection`, `olderGuide`;
`src/core/guide.ts::ANCHOR_MAX`; `web/src/lib/guide.ts` (`stale`, `only`, `weightCounts`, `visible`);
`web/src/components/GuidePanel.tsx::StaleNotice`, `Legend`, `FileOrder`, `GuideMap`;
`web/src/components/GuideNote.tsx::GuideControls` (stale line). ActionPanel takes the whole GuideView.

Bug review (Opus): 1 high, 2 medium, 3 low. Fixed:
- High: the older guide was never found when a ticked file had no notes (unchanged, binary): the
  selection is now compared by the files the guide could cover (test).
- A filter on a weight with no notes left could not be turned off: the pressed button stays enabled.
- Fold all / unfold all acted on hidden notes: they act on the visible ones.
- "Make again replaces this guide" was wrong for an older guide: hidden then; the notice says it is kept.
- A file could be listed twice: deduplicated.
Not fixed: the tree's note count shows all notes while a filter is on (kept: it counts the file's notes).
Not covered by the smoke test: the stale notice (the smoke test runs on the repo itself and cannot edit files).
154 tests and the browser smoke test pass.
# Implementation (in progress) — cognitune

## Phase 2 / Step 8 [build]: keep notes after an edit, send only changed files back

Status: CLOSE.
Design: [guide § The cache key](design/guide.md#the-cache-key), [§ Changed code](design/guide.md#changed-code)

### SPEC

1. A note whose line moved: it goes to the shown line in the same file and side with the same text,
   the one nearest its old number (the earlier one on a tie), unless another note already sits there.
   No match: hidden, as before. (agent, mode loop)
2. "Changed file": each new guide saves a fingerprint per file (a hash of that file's part of the prompt:
   its numbered patch, or its text). Update sends the model only files whose fingerprint differs, with the
   kept notes listed by id so new notes can link to them and the route can place them. A guide without
   fingerprints (made before this step), or a changed set of files, is made again whole. Nothing changed:
   the moved notes are saved under the new key with no model call. (agent, mode loop)
3. Make again and Update replace the guide and move its lens link to the new guide (design: "Make again
   keeps the link"); only deleting a guide deletes its lens. (agent, mode loop; corrects Step 4c's fix.)

### Code

- `src/core/guide.ts`: `placeNotes(..., { kept })` seeds kept notes (ids, spots, link targets, route);
  `relocate(note, linesIn, lineText, taken)`.
- `src/core/guide-source.ts`: `GuideSource.linesIn(file, side)`, `fileHash(file)`, `codeFor(files)`;
  `olderGuide` relocates; `replaceGuide(store, pid, oldId, newId)`.
- `src/core/types.ts`: `scope.fileHashes?`.
- `src/core/prompts.ts::guidePrompt(code, steer, kept?)`.
- `src/core/services.ts::Learn.guide`: `req.update` partial path; saves `fileHashes`; replaces via `replaceGuide`.
- `src/server/app.ts::guideReq`: `update`. Web: Update sends `update: guide.id`.

Tests: a line moved down by an inserted line → older guide shows the note on its new line; Update with
one of two files changed → the model sees only that file, the other file's notes are kept as they were;
nothing changed but the key → no model call; old guide without fingerprints → whole remake; Make again
keeps the lens linked.

### BUILD notes

Landed in commit d237b07: `src/core/guide.ts::relocate`, `placeNotes` (`kept`, id renames);
`src/core/guide-source.ts::olderGuide`, `replaceGuide`, `GuideSource.linesIn/fileHash/codeFor`;
`src/core/services.ts::Learn.guide` (update path), `guideBase`; `src/core/prompts.ts::guidePrompt` (kept notes, room);
`web/src/lib/guide.ts` `make(how, update)`.

Bug review (Opus): 1 high, 3 medium, 4 low; all fixed:
- High: an Update that fell back to a whole remake left the old guide and its lens behind (test).
- A second Update reused kept ids for new notes, so links and route pointed at the wrong notes: clashing
  model ids are renamed, and links and route follow (test).
- A reply that placed nothing in the changed files passed the minimum through kept notes: now an error (test).
- Two racing runs could move a lens onto a guide then removed: only older guides are replaced.
- Kept notes left out of the model's route keep their old order; the model is told the room left under the
  cap, and too little room means a whole remake; two doc comments fixed; a test id that could never match fixed.
156 tests and the browser smoke test pass.
# Implementation (in progress) — cognitune

## Phase 2 / Step 5 [build]: Library Guides tab, shelves, nested lens

Status: CLOSE.
Design: [guide § Shelves](design/guide.md#shelves)

### SPEC

1. Where the lens's shelf comes from: it is copied from its guide whenever the guide's shelf is saved
   (`putShelved`), when a lens is made from a guide, and when Make again/Update replaces the guide; the
   lens cannot be moved by itself, and Organize skips it. (agent, mode loop)
2. The shelving model's view of a guide: title, brief, files, and the titles of its core and attention
   notes. (agent, mode loop; as the design says)

### Code

- `src/core/types.ts`: `SHELF_KINDS` (one list, with guides), `ShelfKind` from it; `GuideRead.changed`.
- `src/core/services.ts`: `itemCard` guides case; `putShelved` cascade; `shelvedWithGuide`; organize skips,
  moveItem/reshelve refuse a linked lens; a lens made from a guide starts on its shelf.
- `src/core/guide-source.ts::replaceGuide` carries the shelf.
- `src/server/app.ts`: shelf routes built from SHELF_KINDS; the guides list marks `changed`.
- web: `GuideTile`, Library Guides tab, Lenses tab hides linked lenses, `ShelfControl` "with its guide",
  `Shell` KIND_PAGE (guides have no page).

Tests: organize guides → card fields; lens follows; organize lenses skips the linked lens; move refused;
Make again keeps the shelf; list `changed`; guide moved by route → lens moves. Smoke: Guides tab tile with
lens, Lenses tab hides it, delete removes both.

### BUILD notes

Commit d6e4352. Main code: `src/core/services.ts::putShelved`, `::shelvedWithGuide`, `::itemCard` (guides),
`src/core/guide-source.ts::replaceGuide`, the guides list route in `src/server/app.ts` (`changed`),
`web/src/components/GuideTile.tsx`, the Guides tab in `web/src/pages/Library.tsx`.

Bug review (Opus), 10 findings:
- High, fixed: a ticked file with no notes (unchanged, binary, rename-only) made the list mark the guide
  changed and its link find it as "older". The scope now keeps `picked`; the list and `guideHref` use it.
  Test: "a ticked file with no notes still counts".
- High, fixed: a shelf quiz ignored guides (files sit in `scope.files`); a guide-only shelf threw. Guides
  now give their files and brief. Same test.
- Medium, fixed: the lens page locked the shelf control even when the guide was gone (removed in Storage).
  It now checks the guide exists.
- Medium, fixed: a lens job saved the shelf its guide had at the start. The shelf is read from the guide
  just before saving. Test: "a lens made while its guide moved".
- Low, fixed: Make again dropped an old lens's own shelf when the guide had none; shelf counts counted a
  guide and its lens twice; a guide re-shelve job had no link (now the Guides tab); moving a guide did not
  refresh the cached lenses; a failed delete on a tile showed nothing (now an error line).
- Low, not fixed: the guides list runs `guideKey` per guide (a git diff for working-tree guides). A cost,
  not a bug; revisit if the Library gets slow.
159 tests and the browser smoke test pass.
# Implementation (in progress) — cognitune

## Phase 2 / Step 12 [build]: the Guide pane at narrow widths

Status: CLOSE.
Design: [guide § How a note looks](design/guide.md#how-a-note-looks)

### SPEC

1. What "narrow" breaks: at the right pane's 300px minimum the pane itself is fine; in a narrow window
   (800px, a VS Code side panel) the fixed panes do not shrink, so the code in the middle gets about
   160px and each note wraps one word per line; at 560px the action panel is cut off. (agent, mode loop)
2. Fix: panes fit the window. The fixed pane shrinks toward its `min` to leave `restMin` for the other
   pane; a collapsible pane folds to its rail (hover to peek) while there is no room, not saved as the
   user's choice. The note header wraps its flags below a title of at least 8rem. (agent, mode loop)

### Code

- `web/src/components/Split.tsx::Split`: new prop `restMin` (default 260); a ResizeObserver measures
  the split; `width = min(size, max(min, avail - restMin))`; `tight = collapsible && avail - min < restMin`;
  `folded = collapsed || tight`; the peek width fits the window; a drag starts from the drawn width.
- `web/src/pages/Explore.tsx`, `web/src/pages/Changes.tsx`: the tree split gets `restMin={580}` (code
  plus panel), the panel split `restMin={240}`.
- `web/src/components/GuideNote.tsx::GuideNoteRow`: header `flex-wrap`, title `min-w-[8rem] basis-0`.
- Test: `test/ui-smoke.mjs`, Explore guide at 800px: the tree folds, the Guide pane stays, a note's
  title is at least 120px wide.
- Added mid-step at the user's request: the brief renders as markdown with cited `file:line` places as
  links (`GuidePanel.tsx::Brief`, nearest note, else open the file; Ctrl/Cmd-click opens the editor in
  VS Code), the prompt asks for such citations, and a long steer shows two lines with Show more
  (`GuidePanel.tsx::Steer`). `resolveCited` moved from Lens.tsx to `web/src/lib/lines.ts`.

### BUILD notes

Commit 66c71de. Main code: `web/src/components/Split.tsx::Split` (`restMin`, `fits`, `tight`, `folded`),
`web/src/components/GuideNote.tsx::GuideNoteRow` header, `web/src/components/GuidePanel.tsx::Brief`, `::Steer`.

Bug review (Opus), 7 findings on the Split part:
- Medium, fixed: "[" / "]" while folded for lack of room saved a fold the user could not see; now it
  toggles the peek and saves nothing.
- Medium, fixed: `openSignal` (Lens) did nothing while folded for lack of room; now it peeks the pane.
- Low, fixed: the default `restMin` changed every split in the app; it is now 0 (old behaviour) and
  only Explore and Changes opt in.
- Low, fixed: a drag past the room cap grew the saved size; the drag is capped. A stale peek after the
  pane is inline again is cleared. The peek can no longer be wider than the split.
- Low, kept: a drag while the pane is fitted saves the fitted width (the user did drag).
The brief and steer additions came after the review; covered by the smoke test (brief link goes to
its note), not reviewed separately.
159 tests and the browser smoke test pass (new checks: 800px window, brief link).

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

## Phase 3 / Step 1 — big guides read by the agent

Status: BUILD

### SPEC

- Q: Which agents count as "can read"? A: Claude, Codex and Copilot CLIs (read-only tools) and the fake agent; not the direct-API agent. A `canRead()` on the Agent interface says it. (agent, mode loop)
- Q: Update on a big guide whose changed files are small? A: paste them; the map is used only when the files sent are above 4,000 lines. (agent, mode loop)
- Q: Files with no notes: stored or computed? A: computed on screen from scope.files minus files with notes; nothing new saved. (agent, mode loop)

### Code

**Code references**
- `src/core/agent/index.ts::Agent`: `canRead?(): boolean`; `AgentRequest.timeoutMs?`.
- `src/core/agent/{claude,codex,copilot}.ts`: `canRead() { return true }`; `req.timeoutMs ?? this.timeoutMs`.
- `src/core/agent/fake.ts`: `canRead() true`; the guide case reads the map (first file, lines 1-3) when no numbered rows are shown.
- `src/core/model.ts::run`: passes `o.timeoutMs` into the request.
- `src/core/guide-source.ts::filesSource`: `read` option; above GUIDE_MAX_FILE_LINES, a map (`GUIDE_READ_HEADER`) when `read` and within GUIDE_READ_MAX_FILES / GUIDE_READ_MAX_LINES, else the error; `codeFor(subset)` decides per subset.
- `src/core/prompts.ts::guideSystem`: `read` flag adds the read-the-files instructions.
- `src/core/tasks.ts::guide`: passes `read`.
- `src/core/services.ts::guide`: `canRead` from the agent; map mode skips the byte check, uses the read system prompt and 3x time limit.
- `web/src/components/GuidePanel.tsx`: "No notes in: ..." under the file order.

**Interfaces**
```ts
export const GUIDE_READ_MAX_FILES = 50;
export const GUIDE_READ_MAX_LINES = 40_000;
export const GUIDE_READ_HEADER = "FILES TO READ";
export function guideSource(ws, req, bundle, read?: boolean): GuideSource;
guideSystem(scope, depth, read?: boolean)
```

**Test cases**
- 4,001+ lines, reading agent: the prompt is a map with each file and its line count; notes on disk lines are kept.
- Same with a non-reading agent: error names the 4,000 limit and says the agent cannot open files.
- 51 files or 40,001 lines: error names the reading limits.
- Under 4,000 lines: the code is pasted as before.
- Real agent (Claude CLI): a guide on about 10,000 lines of this repo's src/core comes back with notes on real lines.

### BUILD notes

Landed in commit 7d71e2a: `src/core/guide-source.ts::filesSource` (map mode, limits, `GUIDE_READ_*`), `src/core/prompts.ts::guideSystem` / `guideAskSystem` (read wording), `src/core/services.ts::guide` / `guideAsk`, `Agent.canRead` and `AgentRequest.timeoutMs` in `src/core/agent/index.ts`, `web/src/components/GuidePanel.tsx::FileOrder`.

- Bug review 1 (medium): the 50-file cap refused pasted selections of many small files. Fixed: the cap applies only to the map; test "refuses before any model call" now checks 51 small files still work.
- Bug review 2: a file cut at 400 KB showed a short line count and the agent could note lines past the cut. Fixed: the map marks it; test "marks a file cut at the read limit".
- Bug review 3: a big guide broke for questions after switching to the direct-API agent. Fixed: the asked file is pasted when it fits, else a clear error; covered in the guideAsk test.
- Bug review 4: Grep named for every reading agent; Copilot has only Read. Fixed: "Grep, if you have it".
- Bug review 5: ticked files outside the guide were labelled "no notes". Fixed: "not in this guide".
- Real agent (Claude CLI): guide on src/core (15 files, 6,139 lines) in 42 s, 12 notes on 9 files, all on matching lines; a question on jobs.ts answered in 17 s, citing app.ts, lsp.ts and web/src/lib/api.ts.

## Phase 3 / Step 2 — refine the selection for a steer

Status: BUILD

### SPEC

- Q: What does the pick pass see? A: each ticked file's path and size, plus its first 12 lines (files) or its added/deleted counts (diff); a reading agent may also open files. (agent, mode loop)
- Q: Job or plain request? A: a plain request with a progress line: the result is a short list, not a saved item. (agent, mode loop)
- Q: Steer required? A: yes: without one there is nothing to pick for; the button says so. (agent, mode loop)

### Code

- `src/core/tasks.ts::guideRefine`, `src/core/prompts.ts::guideRefineSystem`: schema `{ files: { file, why }[] }`.
- `src/core/services.ts::guideRefine(project, { files, diff?, steer })` → `{ files: { file: abs, why }[], lines }`; only ticked files kept, each once, at most 50.
- `src/server/app.ts`: `POST /projects/:pid/guides/refine`.
- `src/core/agent/fake.ts`: picks the first 2 listed files.
- `web/src/components/GuidePanel.tsx::MakeForm`: "Refine the selection" button, progress, the pick list with checkboxes, "Use these N files" via the ActionPanel's `onSetFiles`.

**Test cases**
- Service with the fake agent: picks are ticked files only, absolute paths, with reasons; an unknown path is dropped; no steer → error, no model call.
- Smoke: tick files in Explore, type a steer, Refine, use the pick: the ticked list shrinks to the pick.
- Real agent: refine src/core for one steer and check the picks make sense.

### BUILD notes

Landed in commit 99d2bc7: `src/core/services.ts::guideRefine`, `src/core/tasks.ts::guideRefine`, `src/core/prompts.ts::guideRefineSystem`, route `POST /projects/:pid/guides/refine` in `src/server/app.ts`, `web/src/components/GuidePanel.tsx::Refine`; also `src/core/guide-source.ts::filesSource` falls back to the map when the pasted bundle is cut for size.

- Real agent: refine of 18 files (src/core, src/server) for a guide-placement steer picked the 6 right files (3,870 lines) in 12 s; the guide on them then failed "too big" (over 160 KB): fixed with the byte fallback; rerun gave 13 notes in 36 s, all on matching lines.
- Bug review 1 (medium): "Use these files" reset the steer and depth. Fixed: carried across the remount; smoke checks the steer.
- Bug review 2: a pick outlived an edited steer. Fixed: dropped when the steer changes.
- Bug review 3: long lists were cut mid-row with no notice. Fixed: whole rows to the budget, "(N more files not listed)", shorter previews above 60 files.
- Bug review 4: diff mode offered unchanged files. Fixed: skipped; test "refines a diff from its changed files only".
- Bug review 5: Changes' extra ticks were dropped on use. Fixed: files the guide does not cover stay.
- Bug review 6: the line total was not shown. Fixed: in the pick header.
- Bug review 7: absolute paths from the model dropped; error matching too loose. Fixed both.

## Phase 4 / Step 1 — safety fixes

Status: CLOSED (loop mode; SPEC from design/cleanup.md § Safety)

### BUILD notes

Landed in commit 38bda9e: `src/core/services.ts::saveOver` and its 8 callers, `src/core/store.ts::read` (move aside), `src/core/storage.ts::prune` (age out), the JSON-only middleware at the top of `src/server/app.ts::createApi`, the static path check in `src/cli.ts`, temp folder cleanup in `src/core/agent/{codex,copilot}.ts`, the SIGKILL fallback in `src/core/agent/cli.ts::runCli`.

- Tests: "changes made while the model answers" (fails on the old code: shelf lost), "a corrupt store file", "refuses a POST that is not JSON"; live curl checks of the static paths.
- Bug review 1 (medium): a tutor thread deleted during a reply came back. Fixed (`isNew`); tested.
- Bug review 2: moved-aside files never aged out. Fixed in prune; tested.
- Bug review 3, 4: lens and walk revise built from the item read before the call. Fixed: re-check and build from the fresh copy.
- Bug review 5 (hint level from the old thread): not fixed, no worse than before.

## Phase 4 / Step 2 — typed user errors

Status: CLOSED (loop mode; SPEC from design/cleanup.md § Errors)

### BUILD notes

Landed in commit e71b564: `src/core/errors.ts` (UserError, notFound), about 60 throws in `src/core/{services,workspace,guide-source,store}.ts`, `api.onError` and the crud nouns in `src/server/app.ts`, the folder check in `workspace.ts::git`.

- Tests: "takes the status from the error, with one wording for a missing item"; hunt marks after grading now 409.
- Bug review: no high or medium. Low 1 (model picked no files is now 500): kept, it is a model failure. Low 2 (missing project folder gave 500 via git's spawn ENOENT): fixed with a folder check. "nothing to undo" made 400 in the service to match the route.

## Phase 4 / Step 3 — split services.ts

Status: CLOSED (loop mode, quick; SPEC from design/cleanup.md § Server core)

### BUILD notes

Commits 2fb2a8b (helpers to `src/core/{clean,lens-blocks,practice,hunt}.ts`) and 6f8a593 (`src/core/learn/{base,lens,shelves,quiz,practice,tutor,guide,walk}.ts`, `Learn` in services.ts now 120 lines). Proof: the same 178 tests and the smoke run pass; a review compared every method with the old file by script (bodies identical apart from private -> protected). Intended changes: `makeQuiz` (shelf quiz saves once), `lens()` returns what it saved. Smoke: the Activity check raced Explore clearing its address; it now waits for the guide. Left for later: shared `need()`, `clip`, `cleanConcepts`, `chunked` helpers and typed shelf access (design § Server core).

## Phase 4 / Step 4 — split app.ts, shared agent code

Status: CLOSED (loop mode, quick; SPEC from design/cleanup.md § Routes and agents)

### BUILD notes

Commit 6fcb476: `src/server/routes/ctx.ts::makeCtx` and `src/server/routes/{files,lenses,shelves,quizzes,cards,activities,guides,orientation}.ts`; `app.ts` about 130 lines; `src/core/related.ts::relatedTo` (new test); `systemWithFolder`, `oneText`, `modelFor` in `src/core/agent/cli.ts`. Proof: 179 tests (one new) and the smoke run pass; a review diffed every route and prompt string (identical) and checked route order. Fixed from review: a loop variable shadowing ctx. Left for later: `jobRoute` helper and body validation (the route bodies moved unchanged).

## Phase 4 / Step 5 — web shared parts

Status: CLOSED (loop mode; SPEC from design/cleanup.md § Web app)

### BUILD notes

Commit ee700a7: `web/src/lib/useSelectionPopover.ts`, `web/src/components/SelectionPopover.tsx`, `web/src/lib/useDismiss.ts`, `useElapsed` in `web/src/lib/api.ts`, `JobStatus` in `web/src/components/ui.tsx`; callers in Revise, AskOnSelect, Combobox, CodeIntelChip, Scope, Related, Shell, GuidePanel and 6 pages.

- Smoke: new checks for lens Revise (it had no UI test) and for a cleared draft; the Revise check scrolls its block into view.
- Bug review 1 (medium): a draft survived closing the box by an outside click or Escape. Fixed (onClose on every close); smoke check.
- Bug review 2: window scroll not followed when a container scrolls. Fixed: both are followed.
- Bug review 3 (Revise button now greys out while busy): kept, it matches Ask.

## Phase 4 / Step 6 — web Library and smaller files

Status: CLOSED (loop mode, quick; SPEC from design/cleanup.md § Web app)

### BUILD notes

Commit a0fa809: `web/src/pages/Library.tsx` (Tile, EMPTY, useList), `web/src/components/Activity.tsx`, `web/src/components/GuideRefine.tsx`. Proof: types clean, smoke run passes; a review compared every tile with the old markup. One intended change: the empty state's title under a file filter. Left for later: splitting Lens.tsx, ActionPanel.tsx, Practice.tsx, and one kinds table for nouns, labels and routes.

## Phase 4 / Step 7 — one LIMITS table

Status: CLOSED (loop mode; SPEC from design/cleanup.md § Limits table)

### BUILD notes

Commit 65d9eda: `src/core/limits.ts` (LENS_LIMITS, rangeText, totalText), DEPTH and SCREENS in `src/core/prompts.ts` and CAPS in `src/core/lens-blocks.ts` derived from it. Proof: every system prompt and the three tables dumped before and after are byte-identical (so cached replies still match); 179 tests pass. Found: `lensMoreSystem` reads the depth and never uses it (noted in TECH-DEBT). docs/TECH-DEBT.md has a "Status on 2026-12-11" section.


Status: done (archived 2026-12-12)
Step: Phase 5 / Step 1 [build]

### SPEC
- Does a new size hold at every zoom, or ignore zoom? (agent, mode loop) It is the size at 100%; + and - still scale it (user said earlier it must scale).
- How to make 100% bigger? (agent, mode loop) One base factor 1.1 on top of zoom, not 130 class edits; code and notes divide it out.

### Code
- `web/src/lib/zoom.ts`: becomes one store (useSyncExternalStore) for zoom, code size, notes size; `UI_BASE = 1.1`; sets `--code-size`, `--code-line`, `--notes-size`, `--read-scale` on #root.
- `web/src/index.css`: guide notes, brief and reading classes use the variables.
- `web/src/pages/Settings.tsx`: "Text size" card: Interface (zoom), Code, Notes and reading, each with reset; applies at once, per browser.
- `web/src/lib/embed.ts` + `extension/src/extension.ts`: extension sends `{type:"editor", fontSize}` on ready and on config change; used as the code default.
- Tests: smoke checks Settings sizes change the rendered code font and survive reload.

### BUILD notes
- Code: `web/src/lib/zoom.ts` (UI_BASE, screenScale, setSize, setEditorSize, useSizes), `web/src/pages/Settings.tsx::TextSizes`, `extension/src/extension.ts::sendEditorSettings`, `.app-zoom` in `web/src/index.css`.
- Own recheck: pane and Map drags ran 10% ahead of the mouse; fixed with screenScale() (measured 1:1 after). Portalled popovers stayed at 1.0x; fixed with .app-zoom and divided positions.
- Bug review (subagent): CodeMirror tooltips off the caret under zoom → tooltips({position:"absolute"}) in NameBox and Practice. Cards, tutor bubbles, headings ignored the notes size → read-scale. Markdown code blocks → --code-size. vh/vw overlays grew with zoom → divided by --app-zoom. Float noise in sizes → rounded to 0.1; smoke uses a tolerance.
- Not fixed: Tailwind breakpoints use the window width (only matters in very narrow panels); first VS Code load paints 13.5px code before the editor size arrives (cached after).

## 2026-12-12

## Phase 6 / Step 1 [build] — Guide import endpoint
Repo: .
Status: done (commit d289d3a)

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

## 2026-12-12

## Phase 6 / Step 2 [build] — `cognitune guide import`
Repo: .
Status: done (commit fedc237)

### SPEC
- Where do subcommands live? (agent, mode loop) A new `src/commands.ts` with `runCommand(argv)`; `cli.ts` calls it first and exits with its code, so the server code never runs for a command. Step 3 adds `skills` there.
- Which project? (agent, mode loop) The current folder, opened through `POST /api/projects {root}`; paths in the JSON are relative to it and sent absolute (the server resolves against its own cwd).

### Code
- `src/commands.ts` new (agent): `runCommand(argv): Promise<number> | undefined`; `guide import [file|-] [--port n]`.
- `src/cli.ts` (agent): call `runCommand` before `parseArgs`; HELP lists the command.
- `test/commands.test.ts` new (agent): against a server from `createApi` on a free port.

```ts
// stdin / file: the guide task's JSON plus optional selection
{ files?: string[]; diff?: { base: string; head: string }; title: string; summary: string; notes: [...]; route?: string[]; order?: [...] }
```

### Edge cases
- No server on the port → "cognitune is not running on port N; start it with `cognitune` or from VS Code", exit 1.
- 400 from the server → its error printed as is (one bad note per line), exit 1.
- Bad JSON on stdin → "the input is not JSON", exit 2.
- `files` missing → the unique `file` values of the notes.

### Tests
- Good JSON → exit 0, prints `http://127.0.0.1:<port>/p/<pid>/guide/<id>`, guide saved.
- A note on line 99 → exit 1, prints "note 3: line 99 ...".
- Nothing listening → exit 1 with the start hint.

### BUILD notes
- Code: `src/commands.ts::runCommand` (:12), `::guideImport`; hook `src/cli.ts:81`; tests `test/commands.test.ts`.
- Own review: from a subfolder the import made a second project and its relative paths missed; it now uses the open project holding the folder and rewrites note/order paths to the project root (test added). fetch's unreachable error is a TypeError, not always ECONNREFUSED. End-to-end over stdin with the built cli ok. 189 tests.

## 2026-12-12

## Phase 6 / Step 3 [build] — cognitune-guide skill and installer
Repo: .
Status: done (commit 2438217)

### SPEC
- Where do the note rules come from? (agent, mode loop) `guideRules()` split out of `guideSystem()` (prompts byte-identical, checked), plus `renderShape(jsonSchema(T.guide))` for the shape: no second copy to drift.
- Which command goes in the skill? (agent, mode loop) `node "<process.argv[1]>"`: the cli that is running, whoever started it, so no PATH is needed and the VS Code extension passes nothing.

### Code
- `src/core/prompts.ts::guideRules` (agent): rule block of `guideSystem`.
- `src/core/skills.ts` new (agent): `skillPath`, `skillStatus`, `installSkill`, `removeSkill` (moves to `<home>/archive/skills`), `skillText`, `cliCommand`.
- `src/server/app.ts` (agent): `GET /skills?project=`, `PUT|DELETE /skills/:scope?project=`.
- `src/commands.ts::skills` (agent): `cognitune skills [status|install|remove] [--project]`, no server needed.
- `test/skills.test.ts` new (agent).

### BUILD notes
- Code: `src/core/skills.ts` (installSkill, removeSkill, skillText), routes in `src/server/app.ts` (`/skills`), `src/commands.ts::skills`, `src/core/prompts.ts::guideRules`.
- Own review: unknown `?project=` gave a 500 from skillPath; now 404, and project scope without a project is a 400. Skill text reviewed by eye from a real install under a temp HOME; one line added explaining the shared model wording. 192 tests.

## 2026-12-12

## Phase 6 / Step 4 [build] — Agent skills in the web app
Repo: .
Status: done (commit e294f73)

### SPEC
- Settings has no project: how does it offer "this project"? (agent, mode loop) The Settings rail link carries `?project=<pid>` when a project is open; without it only "for you" shows.
- When does the update dot show? (agent, mode loop) Only for an installed skill that is out of date; a missing skill never nags (the one-time hint covers that).

### Code
- `src/core/types.ts` (agent): `SkillScope`, `SkillStatus`, `SkillsRead` (moved from skills.ts so the web can import them).
- `web/src/lib/skills.ts` new (agent): `useSkills(pid?)`, `SKILL_HINT_KEY`.
- `web/src/pages/Settings.tsx::AgentSkillsCard` (agent): rows per scope, Install/Update/Remove.
- `web/src/components/Shell.tsx` (agent): Settings link with `?project=`, `NavItem` `dot`.
- `web/src/components/GuidePanel.tsx::SkillHint` (agent): under a guide until closed or a skill is installed.
- `test/ui-smoke.mjs` (agent): hint shows and closes; Install/Remove when the server's HOME is not the real one.

### BUILD notes
- Code: `web/src/pages/Settings.tsx::AgentSkillsCard`, `web/src/components/GuidePanel.tsx::SkillHint`, `web/src/lib/skills.ts`, Shell `dot`.
- Own review: smoke could write the real ~/.claude; it now installs only when the server's skill path is outside this machine's home (smoke runs the server with HOME=<temp>). Smoke exit 0 twice; 192 tests.

## 2026-12-12

## Phase 6 / Step 5 [build] — Agent skills in VS Code
Repo: .
Status: done (commit 421354a)

### SPEC
- What does the click do? (agent, mode loop) One quick pick of the actions that apply (Install/Update/Remove per scope, plus Open Settings), calling the server's `/skills` routes: the same installer as Settings and the CLI.
- Which command goes into the skill from VS Code? (agent, mode loop) The running binary by absolute path; under VS Code's Electron with `ELECTRON_RUN_AS_NODE=1`, so users without Node work too.

### Code
- `extension/src/extension.ts` (agent): `Actions.skills` row "Agent skills", `skillState(id)`, `cognitune.skills` command; the row's state loads with cards due.
- `extension/package.json` (agent): `cognitune.skills` command ("Install agent skills") in the Actions ··· menu after Restart/Stop server.
- `src/core/skills.ts::cliCommand` (agent): absolute binary path, Electron prefix.

### BUILD notes
- Code: `extension/src/extension.ts::skillState`, `cognitune.skills` registration, `src/core/skills.ts::cliCommand`.
- Own review: `node "<cli>"` would fail for VS Code users with no Node (the server runs on Electron) and over WSL/SSH; fixed with the absolute execPath and the Electron prefix. Extension packaged; not installed. 192 tests.

## 2026-12-11

## Phase 7 / Step 1 [build] — One staleness check for the Library
Repo: .
Status: BUILD

### SPEC
- Cache where? (agent, mode loop) A `Workspace.snapshot()` view that remembers `hash` and `diff` results for one read-only pass; plain `Workspace` keeps reading fresh (jobs hash after a model call).
- Who uses it? (agent, mode loop) `changedItems` and the `/guides` list; `guideKey`/`guideCurrent` take an optional `ws`.

### Approach
`changedItems` and the guides list each make one snapshot and pass it down, so a file is read and hashed once per request and a diff spec runs `git diff` once.

### Code
- `src/core/workspace.ts` `snapshot()` (agent): returns a Workspace subclass instance whose `hash(path)` and `diff(spec, opts)` memoize by key.
- `src/core/guide-source.ts:61` `guideKey(project, req, ws?)`, `guideCurrent(project, g, ws?)` (agent): use the given ws; move `findGuide`'s doc back above it.
- `src/core/changed.ts` (agent): one `ws.snapshot()`, passed to `guideCurrent`.
- `src/server/routes/guides.ts:18` (agent): one snapshot for the list.

### Edge cases
A file deleted: `hash` caches null, still "changed". A diff error: not cached (throws each time), guide counts as changed as today.

### Tests
- snapshot reads a file once for two hashes; plain Workspace re-reads after an edit.
- changed.test stays green.

### BUILD notes
- Commit 973ce96. `src/core/workspace.ts` `snapshot()` and class `Snapshot`; `src/core/guide-source.ts:61` `guideKey(..., ws)`, `guideCurrent(..., ws)`; `src/core/changed.ts`; `src/server/routes/guides.ts:22`.
- Review: diff errors are not cached (throw each time, guide counts changed as before); snapshot returns the cached array, callers only filter it. 197 tests pass.

## 2026-12-11

## Phase 7 / Step 3 [build] — Removed skills in Storage
Repo: .
SPEC (agent, mode loop): one `HOME_ARCHIVES` table (`projects` -> forgotten projects, `skills` -> removed skills) read by usage, prune, items and the remove shapes; `removeSkill` touches the moved folder so the keep time starts at removal.

### BUILD notes
- Commit e83a49b. `src/core/storage.ts` `HOME_ARCHIVES`; `src/core/skills.ts` `removeSkill` utimes; test `test/skills.test.ts` "removed skills".
- Review: before, `<home>/archive` was walked whole under "forgotten projects" (skills counted there, never pruned). 198 tests pass.

## 2026-12-11

## Phase 7 / Step 5 [build] — Smoke check for Code changed
Repo: .
SPEC (agent, mode loop): a scratch project in the OS temp folder (never the served repo), a lens through the API, the file edited, then the Library filter and Remove in the browser.

### BUILD notes
- Commit 3a08893. `test/ui-smoke.mjs` block "Library \"Code changed\"".
- Smoke: 120 ok, exit 0 (also covers the Step 4 Settings split and ShelvedList renames).

## 2026-12-11

## Phase 8 / Step 2 [build] — Agent guide commands
Repo: .
Status: BUILD

### SPEC
- Update shape? (agent, mode loop) `show` prints the import shape; the agent edits it and runs `import --update <id>`, which replaces that guide through the Update path (lens, shelf, reader notes move), even when the code changed.
- Where does the export shape come from? (agent, mode loop) The server (`GET /guides/:id/export`, `guideReply` in core), so the shape lives next to the import checks; the cli only maps paths.
- No holding project for list/show/delete: an error that asks for `--project` (import still opens the folder as a project).

### Code
- `src/core/guide-source.ts` new `guideReply(ws, g)` (agent): title, summary, files, diff, notes (no reader-asked notes), route, order; paths from the project root.
- `src/core/learn/guide.ts` `guideImport` (agent): `req.update` -> 404 when missing, else `saveGuide(..., { updating })`.
- `src/server/routes/guides.ts` (agent): import passes `update`; new `GET /projects/:pid/guides/:id/export`.
- `src/commands.ts` (agent): `guide import|list|show|delete` share one connect + project pick; show maps paths to the run folder.
- `src/core/skills.ts` `skillText` (agent): a short "Change or remove a guide" section.

### Tests
- guide.test: import with `update` replaces the target guide even after the code changed; unknown update id -> 404; guideReply round-trips through guideImport.
- commands.test: list shows the guide; show prints notes relative to the run folder; import --update replaces; delete removes.

### BUILD notes
- Commit 2c6f920. `src/core/guide-source.ts` `guideReply`; `src/core/learn/guide.ts` `guideImport` update check; `src/server/routes/guides.ts` `/guides/:id/export`; `src/commands.ts` `connect`, `pickProject`, `guideCommand`; `src/core/skills.ts` "Change or remove a guide".
- Review: an unknown `--update` id fails before anything is saved (checked after the notes, before save); `show` leaves reader-asked notes out and the update carries them back from the target; a diff's repo stays absolute through show and import. 199 tests pass.

## 2026-12-13
## Phase 9 / Step 1 [build] — Skill in .claude and .agents
Repo: .
Status: CLOSE

### SPEC
- One install or two? One install writes both folders: Codex reads `~/.agents/skills` and `.agents/skills`, Copilot reads `~/.agents/skills` and `.github|.claude|.agents/skills`. (agent, mode loop)
- An old install with only the `.claude` copy: shown as out of date, so Update adds the `.agents` copy. (agent, mode loop)
- Remove: both folders move into one archive entry, so Storage shows one item. (agent, mode loop)

### Approach
`skillPaths(scope, root)` lists both SKILL.md paths; `skillPath` stays the first. Status reads every copy: installed if any exists, current only if all exist at this version. Install writes all; remove moves each folder into `<archive>/cognitune-guide-<scope>-<ms>/<claude|agents>`.

### Code
- `src/core/types.ts:705` `SkillStatus` (agent): add `paths: string[]`.
- `src/core/skills.ts` `skillPaths`, `skillStatus`, `installSkill`, `removeSkill` (agent): as above.
- `src/commands.ts` `skills()` (agent): print every path.
- `web/src/components/SettingsSkills.tsx` (agent): Codex and Copilot rows share the install cells (rowSpan), CLI found column stays.
- `extension/src/extension.ts:54,646` (agent): row tooltip and pick title name all agents.

### Edge cases
- Only `.claude` copy present → installed, not current. Only `.agents` copy → same.
- Project on another drive (EXDEV) → copy then remove, per folder, as before.

### Tests
- install writes both paths; deleting one copy → not current; update restores it; remove → one archive entry holding both.

### BUILD notes
- Commits beced18 (install to both folders), 852174e (wording).
- `src/core/skills.ts` `skillPaths`, `skillStatus`, `installSkill`, `removeSkill`; `web/src/components/SettingsSkills.tsx` rows share the install cells.
- Inline review: none found. Known: Copilot reads both `.claude/skills` and `.agents/skills` in a project, so a project install gives it two copies of the same skill.

## 2026-12-13 — Phase 10 / Step 1 [build] — Tree of a non-git folder that holds git repos
Repo: .
Status: REVIEW, last batch committed

### SPEC
1. A folder inside the walk has its own `.git` (dir or file): walk it by hand, or ask git? → ask git (`ls-files --cached --others --exclude-standard`), so its .gitignore holds and worktree copies drop out; if git fails, walk it by hand. (agent, mode loop)
2. The walk still finds `.claude/worktrees` in a folder that is not a repo: keep or skip? → skip it, like `node_modules`: each entry is a full copy of a repo. (agent, mode loop)
3. The tree is still cut at 20,000 files: silent, or say so? → say so under the project's root row, with the number. (agent, mode loop)

### Approach
`listFiles(root)` keeps its git branch for a root inside a repo. In the hand walk, before going into a folder, check for a `.git` entry there; if found, list that repo with git, prefix each path with the folder's relative path, and do not walk it. The cap stays one total for the whole root, counted as files are added. `Workspace.tree()` marks a root node `cut: true` when its list reached the cap, and `FileTree` shows one muted line under that root.

### Code
- `src/core/workspace.ts:388` `listFiles(root, max = MAX_TREE_FILES)` (agent): nested-repo branch in `walk`; skip a `worktrees` folder whose parent is `.claude`; `max` is a parameter for tests.
- `src/core/workspace.ts` new `gitFiles(dir): string[] | null` (agent): the `ls-files` call plus the `existsSync` filter, shared by the root branch and the nested branch; `null` when git fails.
- `src/core/workspace.ts:118` `tree()` (agent): `cut: files.length >= MAX_TREE_FILES` on each root node.
- `src/core/types.ts:22` `TreeNode` (agent): `cut?: boolean`, set only on a root.
- `web/src/components/FileTree.tsx` (agent): under a root with `cut`, a muted line "Showing the first 20,000 files. Open a smaller folder to see the rest."
```ts
export function listFiles(root: string, max = MAX_TREE_FILES): string[];
function gitFiles(dir: string): string[] | null;
```

### Edge cases
- Nested repo inside a nested repo (a submodule): the outer `ls-files` lists the submodule as one path; not walked further (same as today for a git root).
- `.git` is a file (a worktree or submodule checkout): counts as a repo; git handles it.
- A folder with `.git` but git missing or broken: hand walk, as before.
- The root itself is inside a repo: unchanged, one `ls-files` call.
- Symlinked temp folders on macOS (`/var` → `/private/var`): tests use `realpathSync` on their temp dirs.

### Tests
- Non-git folder with repos `a/` (has `.gitignore` with `build/`, a `build/x.js`, and `.claude/worktrees/w/f.ts` untracked but ignored by a `.git/info/exclude`) and `z/` (one file) → `a/src.ts` and `z/f.ts` listed; nothing from `a/build` or the worktree.
- Non-git folder with `.claude/worktrees/w/f.ts` and no repo → not listed.
- `listFiles(dir, 3)` on 5 files → 3 files; `tree()` on a project whose root holds more than the cap → root `cut: true` (checked through `listFiles` with a small max, since `tree()` uses the constant).

### BUILD notes
- `gitFiles` shared by the git root and nested repos; the walk checks for `.git` before reading a folder, and skips `.claude/worktrees`. Cap counted as files are added, inside nested repos too.
- Real check on the user's Dev folder: 20,008 capped files (17,860 from ios-app-idea worktrees) -> 2,263, every repo listed, llm-router included.
- Tests: test/listFiles.test.ts 3/3. Full suite: 198 pass, the same 4 macOS-only failures as before this step (/private/var temp paths in agents.test.ts and commands.test.ts); typecheck clean.
- Bug check (reread): no new issue. Seen, not changed: an untracked nested repo inside a git root still lists as one `dir/` entry from git (old behaviour); none on the user's Dev folder.
- Commit 003d00d: `src/core/workspace.ts:393` `gitFiles`, `:409` nested-repo branch, `:126` `cut`; `web/src/components/FileTree.tsx:137`.

## 2026-12-13 — Phase 10 / Step 2 [build] — Models API per backend
Repo: .
Status: REVIEW, last batch committed

### SPEC
1. Where does the Copilot list live, now that ef467f0 put it in `Settings.tsx`? → in core (`src/core/agent/models.ts`), returned by the route; Settings reads it from there in Step 3. (agent, mode loop)
2. `codex debug models` prints something unexpected (a new shape, an error, nothing): fail the request or return an empty list? → empty list with `error`, status 200. (agent, mode loop)
3. Test call: a fixed prompt through the normal adapter, or a separate CLI call? → the normal adapter with the model swapped in, so flags and login match real use. (agent, mode loop)

### Approach
`listModels` picks the source by provider (design § Listing), caches the result per `provider + command` in a module-level map, and never throws: every failure becomes `error` on the list. `testModel` builds the provider's adapter with the given model through `adapterFor`, shared with `providers()`, sends one tiny request with a 60 s limit, and maps a throw to `{ ok: false, error }`. Two routes in `src/server/app.ts` read the current settings from the store.

### Code
- `src/core/agent/models.ts` new (agent): `COPILOT_MODELS`, `CLAUDE_ALIASES`, `listModels`, `testModel`, `parseCodexCatalog`, `clearModelCache` (tests).
- `src/core/agent/index.ts:52` (agent): export `adapterFor(provider, settings, model?)`, used by `providers()` and `testModel`; export `Provider`.
- `src/server/app.ts:43` (agent): `GET /agent/models`, `POST /agent/models/test`; unknown provider or empty model → 400.
- `src/core/types.ts` (agent): `ModelOption`, `ModelList`, `ModelProvider` for the web app.
```ts
export async function listModels(provider: Provider, s: Settings, o?: { refresh?: boolean }): Promise<ModelList>;
export async function testModel(provider: Provider, s: Settings, model: string): Promise<{ ok: true } | { ok: false; error: string }>;
export function parseCodexCatalog(text: string): ModelOption[]; // throws on an unknown shape
```

### Edge cases
- Codex command not installed → spawn error → `error`, `models: []`.
- Codex catalog with no `visibility: "list"` entries → empty list, no error.
- `sdk` without a key → `error`, `models: []`.
- Test with an empty model → 400.
- Two Settings tabs asking at once → the command runs once each at worst; acceptable.

### Tests
- `parseCodexCatalog` on a sample → listed slugs only, priority order; on `"{}"` or junk → throws.
- `listModels("codex")` with `agent.codexCommand` set to a test script printing a catalog → models, `source: "cli"`; a script that exits 1 → `models: []`, `error` set.
- A second call does not run the script again (it appends to a counter file); `refresh` does.
- `listModels("claude")` and `("copilot")` → fixed lists; `("sdk")` with no key → `error`.
- `testModel("copilot")` with a script that prints `Model "x" is not available` and exits 1 → `ok: false` with that text; a script printing OK → `ok: true`.
- Route: `GET /api/agent/models?provider=nope` → 400.

### BUILD notes
- `adapterFor` replaces the four inline `new ...Agent(...)` calls in `providers()`; with a `model` it drops the plan model, so a Test call uses exactly that model.
- Real check: `listModels("codex")` on the installed Codex CLI → 9 listed models (gpt-6.3-astra first); `testModel("copilot", "not-a-model")` → `ok: false`, Copilot's own "is not available".
- Tests: test/models.test.ts 7/7; full suite 205 pass, the same 4 macOS-only failures; typecheck clean.
- Bug check (reread): no issue found. `COPILOT_MODELS` now exists twice (core and `Settings.tsx`) until Step 3 removes the Settings copy.
- Commit a71a174: `src/core/agent/models.ts:81` `listModels`, `:92` `testModel`, `:36` `parseCodexCatalog`; `src/core/agent/index.ts:52` `adapterFor`; `src/server/app.ts:54` routes.

## 2026-12-13 — Phase 10 / Step 3 [build] — Settings model pickers
Repo: .
Status: REVIEW, last batch committed

### SPEC
1. `agent.model` is shared by Claude Code and the API: which list feeds it? → the API's list when the mode is `sdk`, else Claude Code's aliases; same rule for the plan model. (agent, mode loop)
2. When is a list fetched? → when Settings opens (one query per backend, kept by the server until restart); the refresh button forces a new fetch. A changed command is listed after Save. (agent, mode loop)
3. Where does Test show? → Copilot only, as the design says; the result is one line under the field. (agent, mode loop)

### Approach
A `ModelInput` component wraps the existing text input: a `<datalist>` from `GET /api/agent/models?provider=`, and one muted line under it with the source, a "not in the list" hint, any fetch error, a refresh button and (Copilot) Test. `Settings.tsx` swaps its four model inputs for it and drops its own `COPILOT_MODELS` copy (now in core).

### Code
- `web/src/components/SettingsModels.tsx` new (agent): `ModelInput({ provider, value, onChange, placeholder, test? })`.
- `web/src/pages/Settings.tsx:35` (agent): remove `COPILOT_MODELS`; `:173`, `:177`, `:188`, `:194` use `ModelInput`.
```ts
function ModelInput(p: { provider: ModelProvider; value: string; onChange(v: string): void; placeholder: string; test?: boolean }): JSX.Element;
```

### Edge cases
- Fetch error → the error line, free typing still works.
- Empty value → no "not in the list" hint.
- Empty list with no error (Codex with nothing listed) → source line only.
- Test with an empty field → button disabled.

### Tests
- Smoke (test/ui-smoke.mjs): Settings shows the Claude aliases in the model datalist, and a typed unknown name shows "not in the list".
- Unit coverage of the API is in Step 2.

### BUILD notes
- `ModelInput` uses react-query with `staleTime: Infinity`; the server cache is the source of truth, refresh writes the new list into the query.
- Real check (screenshot, real backends): Claude fields show "6 models, Claude Code aliases"; layout holds with the command input beside it (`items-start`).
- Tests: smoke 121/121 (3 new checks); unit suite unchanged (4 macOS-only failures); typecheck clean.
- Bug check (reread): no issue found. The Copilot hint text changed to point at Test.
- Commit 8580abc: `web/src/components/SettingsModels.tsx:20` `ModelInput`; `web/src/pages/Settings.tsx:122` `claudeList`.

## 2026-12-13 — Phase 11 / Step 1 [build] — Plan models for Codex and Copilot, backend tabs
Repo: .
Status: REVIEW, last batch committed (mode loop; the approved chat proposal was the SPEC)

### SPEC
1. Setting names? → `agent.codexPlanModel`, `agent.copilotPlanModel`, empty = the writer plans. (agent, mode loop)
2. Settings layout? → (user) a tab per backend: command, writer, planning model; shared settings under "All backends"; opens on the backend in use. 

### BUILD notes
- Adapters pick with `modelFor`; `adapterFor(..., model)` (Test) clears the plan model.
- `BackendSettings` in `web/src/components/SettingsModels.tsx`; the API key tab shares `agent.model`/`agent.planModel` with Claude Code and says so.
- Tests: test/planModels.test.ts 3/3; smoke 123/123; unit suite 208 pass, the same 4 macOS-only failures.
- Bug check (reread): none. Commit 7fd10ee.

## 2026-12-13 — Phase 11 / Step 2 [build] — Codex structured replies
Repo: .
Status: REVIEW, last batch committed (mode loop; design: design/structured-replies.md)

### BUILD notes
- `src/core/agent/strict.ts`: `strictSchema` (optional → required + `anyOf [x, null]`, `additionalProperties: false`; a map → null), `stripNulls`.
- `src/core/agent/codex.ts`: `canEnforceSchemas` from `exec --help`; schema file per call; refused schema → `NativeOutputError`.
- Real check: Codex lens + light guide on the demo through an argument-logging wrapper: 5/5 calls carried `--output-schema`, 0 refused, 6-note guide.
- Tests: test/strict.test.ts 7/7; unit suite unchanged otherwise. Bug check (reread): none. Commit 6a4cc0f.

## 2026-12-24 — Phase 15 / Step 1 [build] — Match VS Code's theme
Repo: .
Status: REVIEW, approved

### Approach
The webview page has VS Code's `--vscode-*` variables. Its relay script sends a fixed list of them to the app on
"ready" and whenever they change. The app maps them to its 15 tokens, with contrast fallbacks, and sets them on <html>.
The extension reads the active theme's file (with its includes and the user's token overrides) and sends the
syntax rules; Shiki and the practice editor use them. Nothing arrives in a browser, so nothing changes there.

### Code
- `extension/src/theme.ts` new (agent): JSONC, includes, overrides, picking the active theme. No `vscode` import.
- `extension/src/extension.ts` `page()`, `sendEditorSettings()` (agent): send colours and syntax.
- `web/src/lib/vscodeTheme.ts` new (agent): variables → tokens, contrast.
- `web/src/lib/theme.ts` (agent): one shared store, the `vscode` choice, `useCodeThemes()`.
- CodeView, DiffView, Markdown, Practice, Shell, Settings (agent): use it.

### Edge cases
- opened in a browser → no "VS Code" choice; a stored one falls back to System
- syntax file is dark while the UI is light (a theme preview) → built-in code colours
- include loop, missing file, bad JSON → null, fallback
- transparent or missing colours → blended on the background, or derived from it

### Tests
- `test/vscodeTheme.test.ts`: mapping, blending, contrast floor, JSONC, include order, overrides, active theme
- every theme VS Code ships, in a real VS Code; browser keeps the default tokens

### BUILD notes
- Main symbols: `readSyntax`, `findTheme` (extension/src/theme.ts), `tokensFrom` (web/src/lib/vscodeTheme.ts), `useLook`, `useCodeThemes` (web/src/lib/theme.ts).
- Checked with the real extension in a throwaway VS Code: 30 themes. Not checked: WSL, SSH, containers.
- Phase review: a diagram went blank when the theme choice changed but its colours did not (same mermaid id). Fixed, with a smoke check.
- The smoke test's Progress check also failed on the released code (it wanted `core/prompts.ts`, the page shows `prompts.ts`); loosened.

### Report
**What you get:** the panel in VS Code looks like the rest of VS Code: UI, diagrams and syntax colours, live. Commit 62480c8.
**Try it:** reload the window, open cognitune, switch the colour theme. Settings > Appearance > Theme picks System, Light or Dark instead.
**Know this:** an earlier Light or Dark pick in the panel stays. Unreadable theme files (some remote setups, .tmTheme) keep the built-in code colours. Not tested on WSL, SSH or containers.
**Read in this order:** `extension/src/theme.ts` → `web/src/lib/vscodeTheme.ts` → `web/src/lib/theme.ts` → their tests

# 2026-12-24
## Phase 16 / Steps 1-5 [build] — Reading help in Explore and Changes
Repo: .
Status: done (mode loop). How it works: [design/reading-help.md](design/reading-help.md).

### BUILD notes
- Main symbols: `usesIn` (web/src/lib/codeNames.ts), `CodeNames` (web/src/components/CodeNames.tsx), `AskBar`, `useCodeAnswers` (web/src/lib/codeAnswers.ts), `Helper` (src/core/helper.ts), `startLive` (src/core/agent/live.ts).
- Checked live with Copilot and Codex, and with the TypeScript language server. Claude starts with the right flags, but its answers are untested: the CLI login had expired.
- Copilot asks permission even for searches in a folder from --add-dir, so its requests are answered by path.
- Phase review, fixed: pictures in model text loaded by themselves; closing the helper mid-answer started the next agent; a failed Claude turn passed as an answer; Escape in the corner bar; a slow Alt+arrow counted as a tap.
- Left: the POST routes check no Origin, so a page that knows a project id could start a question (it cannot read the answer).
- Not checked: the Alt key inside the VS Code panel. The status bar's Ask button does the same as Alt twice.

## 2026-12-30 — Phase 17 / Step 1 [build] — Code is coloured once per file
Repo: .
Status: REVIEW, approved

### Approach
`CodeView` runs Shiki over the whole text whenever the focused line or a mark changes, because the marks are baked into the HTML.
One hook gives a text's coloured lines and remembers them; the marks become classes put on the drawn lines.
`NotedCode` colours the whole file once and hands each piece its lines, so a cut never restarts the highlighter.

### Code
- `web/src/lib/codeLines.ts` new (agent): `useCodeLines(text, lang): string[] | null`, a small cache, `linesOfHtml`, `plainLines`.
- `web/src/components/CodeView.tsx` (agent): draws lines, own or given; marks and focus as classes in a layout effect.
- `web/src/components/NotedCode.tsx` (agent): colours once, slices.
- `web/src/components/DiffView.tsx` `useHighlightedLines` (agent): on the same hook.

### Edge cases
- over 4,000 lines, or an unknown language → plain text, as before
- the theme changes → coloured again under its own key
- CRLF files → same lines as the server counts

### Tests
- 1.1 a click on a line keeps the drawn code elements (smoke); lines of HTML = lines of text (unit, real Shiki)
- 1.2 a block comment cut by a note keeps its colour (smoke)

### BUILD notes
- Main symbols: `useCodeLines` (web/src/lib/codeLines.ts:51), `linesOfHtml` (web/src/lib/htmlLines.ts), `CodeLines` (web/src/components/CodeView.tsx:32).
- The review blamed the click handler; the profile showed the highlighter (WebAssembly), started by the focused line.
- Still there: the first time a long file opens, colouring it blocks the page once, as before.

### Report
**What you get:** clicking a name no longer freezes the page. 3,000 lines: 1.9 s before, nothing now. An answer placed in the code: 2.4 s before, 0.6 s now.
**Try it:** open a long file in Explore, click names, press Alt with "In code" on.
**Know this:** the times are from a headless browser on this Mac with a generated file.
**Read in this order:** `codeLines.ts` → `CodeView.tsx` → `NotedCode.tsx`

## 2026-12-30 — Phase 17 / Step 2 [build] — Three wrong behaviours
Repo: .
Status: REVIEW, approved

### Approach
- The server ends an answer with `done`, `stopped` or `error`; the reader ignored a stream that ends with none. It now counts as cut off.
- An open answer lived in the card's component, with a copy (`carried`) for links to another page. The conversation now lives outside the pages, so any page can show it and it keeps being written.
- The ask box looked for the answer's card in the page to decide who takes Escape. It now asks the code pane to close its top thing.

### Code
- `src/core/helpStream.ts` new `readHelp(body, on)` (agent): the stream's lines as events; throws when stopped, failed or cut off.
- `web/src/lib/helpSession.ts` new `HelpSession` (agent), in place of `useHelper.ts`; `web/src/lib/openAnswer.ts` new (agent): the one open answer.
- `web/src/components/CodeNames.tsx` (agent): `carried`, `helping`, `pinned` go; `closeTop`; `web/src/lib/reading.ts` `closeTop` (agent); `web/src/components/AskBar.tsx` key handler (agent).

### Edge cases
- cut off before any text → the message alone; after some text → the text stays, with the message
- focus in the ask box → Escape closes the box first

### Tests
- 2.1 `test/helpStream.test.ts`: done, stopped, error, cut off, a character split over two chunks; smoke: a cut-off answer says so
- 2.2 smoke: leave the page while an answer is written, come back: it is there, whole; after Escape it is not
- 2.3 smoke: Alt answer and ask box open, in code: two Escapes, one each

### BUILD notes
- Escape: with "In code" on, the answer has no card or strip in the page, so the ask box took the key and closing it took the answer along.
- Changed while building, on the user's word: 2.2 was "does not come back", now "stays through page switches".
- Main symbols: `readHelp` (src/core/helpStream.ts), `HelpSession` (web/src/lib/helpSession.ts), `explain`, `closeAnswer`, `useOpenAnswer` (web/src/lib/openAnswer.ts).

### Report
**What you get:** a cut-off answer says so; an Alt answer stays, and goes on being written, while you look at other pages; Escape closes one thing at a time.
**Try it:** press Alt on a name, go to the Library, come back.
**Know this:** a reload of the browser tab still ends an open answer. The Alt twice box already lived outside the pages.
**Read in this order:** `helpStream.ts` → `helpSession.ts` → `openAnswer.ts` → `CodeNames.tsx`

## 2026-12-30 — Phase 17 / Step 3 [build] — An honest API helper
Repo: .
Status: REVIEW, approved

### Approach
The API conversation has no tools, but its instructions tell it to search the project. An addition to those instructions, for the API only, takes that back: answer from what was sent, cite only lines that were shown, and say what to open when it is not enough.

### Code
- `src/core/agent/live.ts` `NO_TOOLS`, `SdkLive` (agent)

### Edge cases
- a project question with nothing open → only file names are sent; it must not say what is in them

### Tests
- 3.1 `test/helper.test.ts`: a local stand-in for the API gets the addition at the end of the instructions, no tools, and the earlier turns

### Report
**What you get:** with an Anthropic API key as the agent, an answer says when it was not sent enough code, instead of guessing.
**Know this:** tested against a local stand-in for the API; what the real model does with the words is not checked (no key here). CLI agents (Claude Code, Copilot) are unchanged: they do have tools.

## 2026-12-30 — Phase 17 / Step 4 [build] — Shared answer code in core
Repo: .
Status: REVIEW, approved

### Approach
What turns an agent's answer into text, notes, cards and links has no browser code in it. It moves to `src/core/answer/`, where the web app and the extension can both import it. The four patterns for "file:12-20" are built from one.

### Code
- `src/core/answer/cites.ts` (was web `lines.ts`), `notes.ts` (was `helpNotes.ts`), `cards.ts` (was `askCards.ts`), `stream.ts` (was core `helpStream.ts`) (agent)
- `cites.ts` new `PATH`, `SPAN` (agent): the one pattern; `NOTE`, `REF`, `SPAN_FILE`, `TEXT_FILE` use it
- `cards.ts` `linkCards` (agent): links are `card:2`, not a file link in disguise (task of Step 5, done here because the code moves here)
- `web/src/components/Markdown.tsx` `CodeLinks.card` (agent)

### Edge cases
- a path with no ending is a path only with a folder and a line (`docker/Dockerfile:3`), as cards had it; plain text keeps needing an ending
- endings up to 12 characters (`.properties`, `.dockerignore`), was 8; a name that matches no file stays plain text, as before

### Tests
- 4.1 the existing tests of the three files, unchanged but for their import
- 4.2 `test/lines.test.ts`: the same mentions read alike as a note, a card's place, a code span and plain text

### BUILD notes
- Main symbols: `PATH`, `SPAN` (src/core/answer/cites.ts), `splitHelp`, `splitCards`, `readHelp` beside it.
- Built in one go with Step 5, so both are in one commit: the same lines moved twice otherwise.

### Report
**What you get:** nothing new to see; the VS Code editor can now read answers with the same code as the web app.
**Know this:** the extension imports it in Phase 18, not yet.
**Read in this order:** `cites.ts` → `notes.ts` → `cards.ts`

## 2026-12-30 — Phase 18 / Steps 2-5 [build] — Alt+A in the VS Code editor
Repo: .
Status: done 2026-12-30

### SPEC
- (user) Alt+A explains, Alt+A twice asks; on from the start; a new answer replaces the last one.
- (user) The box names the agent and says "Press Esc to close"; Escape removes the answer and every note, also from inside the box.
- (agent, mode loop) Steps 2 to 5 are built together: one class draws the box, the notes and the cards, in a file and in a diff.
- (agent, mode loop) A quick first press shows the box at once and asks the agent after 0.3 s, so a double press wastes no agent turn.

### Approach
`extension.ts` keeps the server and the panel. `editorHelp.ts` owns the open answer: what was asked, the turns, the
comment threads. It posts to the same `/projects/:pid/helper` as the web app and reads the reply with `src/core/answer`.
Pure parts stand apart so they can be tested without VS Code: `taps.ts` (one press, two, held) and `helpText.ts` (markdown with command links).
The box shows before the server is up, so every failure is said inside it.

### Code
- `src/server/routes/helper.ts` (agent): takes `content` (text on screen), `old` (it is the version before the change), `before` (other side of a diff git does not know).
- `src/core/workspace.ts` new `asRead(path, text)`, `patchOf(rel, before, after)` (agent).
- `src/core/helper.ts` (agent): `old` marks the FILE and the AT line.
- `extension/src/taps.ts`, `helpText.ts`, `editorHelp.ts` new (agent).
- `extension/package.json` (agent): commands, Alt+A, Escape and Option+Escape while an answer is open, comment menus.

### Edge cases
- Cursor not on a name → one line in the status bar, nothing asked. Alt+A held down → one press.
- Unsaved edits → the text on screen is sent. Old side of a diff → its own text and line numbers; its notes stay on the old side.
- A diff made by a tool, not git → the change is worked out from its two texts.
- A note in a file that is gone → said in the box instead. A line past the end → the last line.
- No agent, server down, answer cut off → the reason in the box; Alt+A asks again.

### Tests
- taps: one, two, held, slow second press, a third press. Text: code and card links become commands, pictures are cut.
- API: unsaved text and the old version reach the agent; a diff git does not know becomes a CHANGE.
- A test run in a real VS Code window with the fake agent: explain, follow-up, notes in other files, close, question with cards, both sides of a diff, no agent.

### BUILD notes
- Main symbols: `EditorHelp` (extension/src/editorHelp.ts), `Taps` (taps.ts), `helpText` and `noPictures` (helpText.ts), `moved` (moved.ts), `asRead` and `patchOf` (src/core/workspace.ts).
- `npm run test:vscode` opens a VS Code window of its own with a stand-in agent (test/vscode/).
- Review by a separate reviewer: eight findings, seven fixed. Kept: Escape in the reply box closes everything, as the user asked.

### Report
**What you get:** Alt+A and Alt+A twice in the VS Code editor, in files and on both sides of a diff.
**Know this:** VS Code lists the boxes in its own Comments panel too; an extension cannot turn that off for its own boxes.
**Read in this order:** `editorHelp.ts` → `helpText.ts` → `taps.ts`
