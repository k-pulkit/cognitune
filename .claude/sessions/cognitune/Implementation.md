# Implementation (in progress) — cognitune

## Phase 17 / Step 2 [build] — Three wrong behaviours
Repo: .
Status: REVIEW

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
