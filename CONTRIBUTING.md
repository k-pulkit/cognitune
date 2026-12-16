# Contributing to cognitune

Issues and pull requests are welcome: [open an issue](https://github.com/k-pulkit/cognitune/issues) first for
anything larger than a small fix, so we can agree on the shape.

## Build and test

```bash
npm install
npm run dev          # API on :4711 (tsx watch) + Vite on :5173 with hot reload
npm test             # core and API tests (vitest, fake model, temp git repos)
npm run typecheck
npm run build        # dist/web (Vite) + dist/cli.js (tsup)

# Browser smoke test over every page (needs a Chromium; set CHROME or have one in ~/.cache/ms-playwright)
COGNITUNE_HOME=$(mktemp -d) COGNITUNE_AGENT=fake node dist/cli.js . --port 4799 --no-open &
node test/ui-smoke.mjs [--dark] [--shots DIR]
```

## Code layout

```
src/cli.ts              CLI: serves the API and the built web app
src/server/app.ts       Hono routes under /api
src/core/               no HTTP here: workspace (files, git), graph (imports), store, storage (limits, cache),
                        tasks (each model task's prose and reply schema), model (one checked call), prompts,
                        services (model work), insights (cards, progress, today), jobs, agent adapters
demo/sample/            the small repo --demo opens
web/src/                React + Vite + Tailwind: pages/, components/, lib/
```

Stack: TypeScript everywhere. Hono on Node 20+, zod, ts-fsrs. React 18, React Router, TanStack Query,
Tailwind, Shiki (code), CodeMirror (practice editor), Mermaid (diagrams), d3-force (map).
## The VS Code extension

```bash
npm run build          # the server and web app the extension carries
npm run package:ext    # extension/cognitune.vsix
code --install-extension extension/cognitune.vsix --force
```

`extension/src/extension.ts` is the whole extension: the right-click menu, the sidebar, the status bar and the
panel. It starts the bundled server with VS Code's own Node.

## Before a pull request

- `npm test` and `npm run typecheck` pass.
- The repo is public: no employer or internal project names, personal paths or keys in code, commits or
  screenshots. Screenshots come from the bundled demo repo (`demo/sample`).
