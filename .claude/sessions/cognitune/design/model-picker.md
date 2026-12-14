# Model picker

How Settings offers the models each backend accepts, instead of empty text boxes.

## Overview

For anyone who switches backends in Settings > Model. Each backend's model field lists what that backend
accepts, fetched when it can be, and still takes any typed name. It worked when switching to Codex shows
Codex's own models, and a Copilot name can be checked before saving.

## Listing

`src/core/agent/models.ts`, `listModels(provider, settings, { refresh })` → `ModelList`:

| Backend | Source | How |
|---|---|---|
| `codex` | `cli` | `<codexCommand> debug models`: JSON `{ models: [{ slug, display_name, visibility, priority }] }`; keep `visibility: "list"`, sort by `priority` |
| `sdk` | `api` | Anthropic `models.list()` with `ANTHROPIC_API_KEY` |
| `claude` | `aliases` | fixed: `fable`, `opus`, `sonnet`, `haiku`, plus the two defaults (`claude-sonnet-5-5`, `claude-opus-5-5`) |
| `copilot` | `suggested` | the `COPILOT_MODELS` list (moved from `Settings.tsx` into core), `auto` first |

```ts
interface ModelOption { id: string; label?: string }
interface ModelList { provider: "claude" | "codex" | "copilot" | "sdk"; source: "cli" | "api" | "aliases" | "suggested"; models: ModelOption[]; error?: string }
```

- Kept in memory per provider and command until the server restarts; `refresh` fetches again.
- A failed fetch (CLI missing, `debug models` gone or reshaped, no key) is not an error to the caller: `models: []`
  (or the fixed list) with `error` set, and Settings falls back to free text. `codex debug models` is a debug
  command, so any shape it does not expect counts as a failure.
- Routes: `GET /api/agent/models?provider=<id>[&refresh=1]`; `POST /api/agent/models/test { provider, model }`.

## Test

`testModel(provider, settings, model)` → `{ ok: true } | { ok: false, error }`: one tiny call through that
backend's adapter with the model set ("Reply with OK."), 60 s limit. The error is the CLI's own text
(`Model "x" is not available`). Settings shows Test for Copilot only, since it has no list; the route takes any
CLI backend.

## Settings

- The writer model field of each backend (`agent.model` for Claude Code and the API, `agent.codexModel`,
  `agent.copilotModel`) and the plan model (`agent.planModel`, Claude Code and the API only) are text inputs with
  a `<datalist>` from `listModels`; typing any name still works.
- Under a field: where the list came from ("from codex", "from the API", "aliases", "suggested"), a refresh, and
  for a value not in the list a muted "not in the list" hint. A fetch error shows as one muted line.
- The list is fetched when Settings opens a backend's section, not on every keystroke.

## Plan models

Plan calls (`role: "plan"`) go to a planning model when one is set; empty = the writer model plans too.

| Backend | Writer | Planner |
|---|---|---|
| Claude Code, API key | `agent.model` | `agent.planModel` |
| Codex | `agent.codexModel` | `agent.codexPlanModel` |
| Copilot | `agent.copilotModel` | `agent.copilotPlanModel` |

Each adapter picks with `modelFor(req, model, planModel)`. Settings shows a planning picker under each backend's
writer, fed by the same list. A Test call (`adapterFor` with a model) uses only that model.

## Tests

- `listModels` with a fake codex command printing a catalog → visible models in priority order; printing junk →
  `models: []` with `error`.
- Claude and Copilot lists are fixed and need no command; `sdk` with no key → `error`.
- The cache: a second call does not run the command; `refresh` does.
- `testModel` with a fake CLI that exits 1 with "not available" → `ok: false` and that text.
