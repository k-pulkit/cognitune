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
