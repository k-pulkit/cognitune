# Structured output

Status: accepted (2026-12-07). Picks as recommended; see "Decisions".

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

## Later

- Complete schemas for the big tasks (lens, quiz, walk, hunt), ideally with the prompt's shape text
  generated from the same schema so the two cannot drift. Then they go native too.
- The Anthropic API and Codex native paths, once complete schemas exist and each can be tested.
