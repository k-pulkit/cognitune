# Implementation (in progress) — cognitune

## Phase 15 / Step 1 [build] — Match VS Code's theme
Repo: .
Status: REVIEW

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
