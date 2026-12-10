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
