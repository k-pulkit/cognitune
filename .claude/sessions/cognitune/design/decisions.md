# Decisions — cognitune

## Phase 15 — Match VS Code's theme

### 1. You already picked Light or Dark inside VS Code
- **Keep your pick** (agent, mode loop): "VS Code" is the default only if you never chose; switch in the status bar or Settings. Cost: someone who once clicked the toggle has to click it again.
- **Switch everyone**: all panels match at once, but a deliberate choice is lost.
A: (agent, mode loop) keep your pick

### I decided these
- (user) UI and syntax colours both match; the browser keeps System, Light and Dark.
- Colours too faint to read on the theme's background are moved toward its text colour until they can be read.
- A theme file the extension cannot read (WSL, SSH, old .tmTheme) → the built-in light or dark code colours.
- Word-by-word language-server (semantic) colours are not copied.
