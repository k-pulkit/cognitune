# Implementation (in progress) — cognitune

## Phase 17 / Step 1 [build] — Code is coloured once per file
Repo: .
Status: REVIEW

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
