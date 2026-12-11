# Implementation (in progress) — cognitune

Status: BUILD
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
