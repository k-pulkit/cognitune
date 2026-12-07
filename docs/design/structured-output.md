# Structured output

Status: superseded (2026-12-07) by [model-calls.md](model-calls.md): one task object per task, and
every task may go native. `schemas.ts`, `structured.ts`, `COMPLETE` and the drift guard below are gone.
Kept for the verified facts about the Claude CLI.

## Contents

- [Goal](#goal)
- [What happens today](#what-happens-today)
- [Verified facts](#verified-facts)
- [Design](#design)
- [Decisions](#decisions)
- [Steps](#steps)
- [Tests](#tests)
- [Later](#later)

## Goal

Every model call that wants JSON goes through one box with one entry point: "ask for this task's
data". Behind it, two paths:

- **Native**: the backend enforces a JSON Schema and hands back parsed data.
- **Prompted**: today's logic, unchanged. The prompt describes the shape; the reply text is parsed,
  checked with zod, and retried once with the problems listed.

The services do not know which path ran. Swapping a backend, or moving a task from prompted to
native, touches the box and the adapter, never the services.

## What happens today

`Learn.ask()` in `src/core/services.ts` does everything in one method:

1. Optional plan-then-write (a planner call first).
2. The reply cache (keyed on agent name, system and prompt; stores the raw text).
3. `agent.complete()` (text in, text out), `parseJson()` (fenced or bare JSON), `problems()` (zod).
4. One retry with "YOUR LAST REPLY COULD NOT BE USED: ...", then an error.

The zod schemas in `src/core/schemas.ts` are minimal on purpose: they decide "usable or ask again"
and the services clean every field afterwards. A lens schema checks `title`, `tldr`, `summary` and
`deepDives`; the other fields the page shows (`gotchas`, `whyItMatters`, ...) are asked for in the
prompt and read when present.

## Verified facts

Checked on 2026-12-07 with Claude Code CLI 2.1.334:

- `claude -p --output-format json --json-schema '<schema>'` returns a JSON object whose
  `structured_output` field holds the parsed data; `result` holds the same as text.
- **Only the properties the schema lists come back.** A schema with just `title` returned just
  `title`, although the prompt asked for `gotchas` and `level`, and also with
  `"additionalProperties": true`. So native output needs a *complete* schema for the task, or
  fields disappear without an error.
- It costs one extra turn: about +1 s and a little more cost on a small call (6.0-6.6 s vs
  5.2-5.3 s, haiku).
- The Anthropic API's structured outputs (SDK 0.69, beta `output_format: {type: "json_schema"}`)
  require `additionalProperties: false` on every object: the same "complete schema" need. Not
  tried here: no API key in this environment.
- Codex CLI is not installed here, so its schema option is unverified.

## Design

### The box: `src/core/structured.ts`

```ts
/** One call for a task's JSON: native when the agent and the task allow it, else prompted. */
export async function askStructured<T>(agent: Agent, req: AgentRequest, tasks: TaskName[], opts: { native: boolean }):
  Promise<{ value: T; text: string }>;
```

- Picks the path: native when `opts.native`, the agent can enforce schemas, and the task has a
  complete schema (`jsonSchemaFor(tasks)` returns one). Else prompted.
- Both paths share the parse, the zod check and the one retry. Native replies are plain JSON text,
  so `parseJson()` reads them as it reads prompted replies.
- A native call that gives no usable data (`NativeOutputError`) falls back to the prompted path
  for the rest of that call, the retry included. Other errors (timeouts, login, a bad model) are
  real failures and are not asked again.
- Returns the text too, so the services' cache keeps storing text, unchanged.

`Learn.ask()` keeps the plan-then-write step and the cache, and calls the box for the rest.

### The agent interface

```ts
interface AgentRequest {
  ...
  /** A JSON Schema the reply must match. Only set for an agent whose canEnforceSchemas() is true. */
  schema?: Record<string, unknown>;
}
interface Agent {
  readonly name: string;
  complete(req: AgentRequest): Promise<string>;
  /** True when this agent enforces `req.schema` itself; its reply is then the JSON as text. */
  canEnforceSchemas?(): boolean;
}
```

Optional, so the inline test agents and the adapters without schema support stay as they are.

### Schemas: `src/core/schemas.ts`

- Stay the single source of truth, and the final check on both paths.
- Move to `zod/v4` (shipped inside the installed `zod` 3.25 package), which has
  `z.toJSONSchema()`. No new dependency.
- `COMPLETE`: the tasks whose schema lists every field the services read. Only these go native.
  First set: `plan`, `tutor`, `walkcheck`, `shelveOne`, `teachback`, `grade` (the last four after
  adding their optional fields: `feedback`, `misconception`, `name`, `about`, `summary`,
  `modelAnswer`). They accept a missing key or `null` (`nullish`), as the zod 3 schemas did by not
  listing them, so the prompted path takes the same replies as before.
- `jsonSchemaFor(tasks)`: the JSON Schema for one complete task, else `null` (a call that checks
  several tasks at once, like a lens with a sketch, stays prompted).

### Adapters

| Backend | Path | How |
|---|---|---|
| Claude CLI | native for complete tasks | `--output-format json --json-schema <schema>`; returns `JSON.stringify(structured_output)`. The CLI reports failures as a JSON result and exits 1, so that output is kept: an API failure (`terminal_reason: "api_error"`: bad model, login, quota) is a real error; any other error result or a result without data is a `NativeOutputError` (the box falls back, and the retry stays prompted). `canEnforceSchemas()` runs `--help` only when a complete task could go native, and remembers only a clean answer. |
| Anthropic API | prompted | Needs `additionalProperties: false` schemas and a key to test with. Later. |
| Codex CLI | prompted | Not verifiable here. Later. |
| Copilot CLI | prompted | No schema option known. |
| Fake | both | `new FakeAgent({ schemas: true })` enforces nothing but records the schema and replies with bare JSON, for tests. |

### Setting

`agent.structured` (default on): use native output where the backend and the task allow it. Off =
today's behaviour everywhere. In Settings > Model.

## Decisions

1. **JSON Schema from zod**: `zod/v4`'s `z.toJSONSchema()`, not the `zod-to-json-schema` package:
   no new dependency, and the v4 API is the one zod keeps.
2. **Strictness**: the native schema is generated from the same loose zod schema. The model fills
   what the schema lists; zod still checks and the services still clean.
3. **Native only for complete tasks**: a task goes native when its schema lists every field the
   services read. This is what makes it safe (verified: the CLI drops unlisted fields).
4. **Cache**: keeps storing reply text. A native reply's text is its JSON.
5. **Default on**: about +1 s per call, for a reply that cannot come back in the wrong shape.

## Steps

1. **Box, no behaviour change.** `structured.ts` with the prompted path; `Learn.ask()` calls it.
   All existing tests pass unchanged.
2. **Schemas on zod/v4**, plus `COMPLETE` and `jsonSchemaFor()`, plus the optional fields for the
   first complete tasks.
3. **Interface and native path**: `AgentRequest.schema`, `canEnforceSchemas()`, the native branch
   with fallback, the setting, the fake agent's schema mode.
4. **Claude CLI native.** Unit tests with a fake `claude` script; one opt-in real call.

## Tests

- The box: the prompted path retries once with the problems listed and fails after the second bad
  reply; a native-capable agent gets a schema only for a complete task; an incomplete task, the
  setting off, or several tasks send no schema; a native error falls back to prompted.
- Schemas: `jsonSchemaFor()` returns an object schema with `required` for complete tasks and
  `null` otherwise; every `COMPLETE` task converts.
- Claude adapter: the arguments carry `--json-schema` only when a schema is set; the reply is read
  from `structured_output`; `is_error` and a missing field throw. A fake `claude` script stands in.
- Opt-in: `COGNITUNE_TEST_CLAUDE=1` runs one real `claude -p --json-schema` call.

## Phase 2: planner calls

Status: built (2026-12-07), with `lensUpdate` added; then replaced the same day by [model-calls.md](model-calls.md).

### Why the planners

With "Plan first" on (the default), a stronger model plans each lens and walkthrough before the
writer writes it. The short outline planner (`plan`) is already native. The two structured planners
are not:

| Task | What it decides | Prompt asks for | Schema lists |
|---|---|---|---|
| `lensPlan` | the lesson's steps: file, lines, title, what each covers, pitfall, part | 11 top-level fields; 11 per step; concepts, intuition, next steps | `title`, `tldr`, `steps[].title` |
| `walkPlan` | the reading order: blocks with lines, title, what each covers, a question idea | 6 per block | `startLine`, `endLine`, `title` |
| `lensUpdate` | on a refresh or rework at the same depth (always, not only with "Plan first"): which blocks change, and the new step list | note, title, tldr, whyItMatters, blocks; steps that keep, rewrite or add | `note`, `blocks`, `steps` as open records |

A planner reply is short and full of structure (line numbers, file paths, lists), which is what
native output is good at, and a bad plan spoils the whole item: a step planned at the wrong lines
gives a whole step of wrong links. The long lesson text stays prompted.

### What "complete" means for a planner

The services read a few fields directly (`lensStaged` reads `title`, `tldr`, `whyItMatters`,
`verdict`, `alsoNoticed`, `concepts`, `gotchas`, `nextSteps`, and per step `title`, `file`, `line`,
`startLine`, `endLine`, `covers`, `why`, `pitfall`, `part`). But the **whole plan** is also sent to
the writer calls as JSON (`lensWritePrompt`, `walkWritePrompt`). So a complete planner schema lists
every field the planner prompt asks for, not only the ones the code reads: `reader`, `intuition`,
and per step `example`, `edge` and `check` reach the writer only through the plan.

### Steps

1. **Complete the two schemas** from the prompts' JSON shapes (`lensPlanSystem`, `walkPlanSystem`).
   Required: only what the services cannot do without (`title`, `tldr`, `steps` with `title`, `file`,
   `startLine`, `endLine`; walk `blocks` with `startLine`, `endLine`, `title`). Everything else
   `nullish`, as for the first complete tasks, so the prompted path takes the same replies as today.
2. **A drift guard for every complete task.** A test reads the keys out of each complete task's
   prompt "JSON shape" block and checks the task's schema lists all of them (nested ones too). A
   prompt that gains a field without the schema fails the test, so a native reply can never drop a
   field silently. This also covers the six tasks already native.
3. **Add `lensPlan`, `walkPlan` and `lensUpdate` to `COMPLETE`.** A `lensUpdate` step is one flat
   object with every field optional (`keep`, `from`, `new`, `change` and the planned step's fields),
   since the prompt mixes three kinds of step.
4. **Tests.** The fake agent's native mode keeps only the fields the schema lists, as the Claude CLI
   does. A staged lens, its rework and a walkthrough through the native fake come out equal to the
   prompted run. Removing one field (`part`) from a schema fails both this test and the drift guard.

The drift guard found one gap in the first set at once: the `shelveOne` prompt asks for `why`,
which the schema did not list. Nothing reads it, but it is the model's reason, so it is now listed.
5. **One real check, by hand.** Make the same lens on the demo repo with structured replies on and
   off (haiku as writer and planner, so it stays cheap): compare the plan's fields, the step links,
   and the time.

### Decisions

- **The reply cache stays as it is.** Both planners are cached. A cached prompted reply has every
  field; a cached native reply has every field the schema lists, which the drift guard makes the
  same set. So either reply serves either path, and the cache key does not need the path.
- **No step-count limit in the schema.** The depth's step budget stays in the prompt, and the
  services already cut extra steps (`SCREENS[depth].maxSteps`).
- **Trace and sketch** are not in the plan (they are written by the intro call), so the plan has one
  shape for every lens.

### Risks

- A planner reads files with tools before it answers; with a schema the answer arrives as one more
  turn. Expected cost: about a second on a call that takes 30-90 s with the planning model.
- If the real check shows the native plan is worse (thinner `covers`, fewer steps), keep the
  planners prompted and keep only the drift guard.

## Later

- Complete schemas for the big tasks (lens, quiz, walk, hunt), ideally with the prompt's shape text
  generated from the same schema so the two cannot drift. Then they go native too.
- The Anthropic API and Codex native paths, once complete schemas exist and each can be tested.
