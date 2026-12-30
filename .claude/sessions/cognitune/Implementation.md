# Implementation (in progress) — cognitune

## Phase 17 / Step 4 [build] — Shared answer code in core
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
