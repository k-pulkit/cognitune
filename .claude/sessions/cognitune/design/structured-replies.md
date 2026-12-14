# Structured replies

How a backend is made to return the reply's JSON shape itself, so it cannot come back malformed.

## Overview

For anyone on Codex with Settings > Structured replies on. Grades, tutor turns and the other short replies come back
in the required shape on the first try, as they already do on Claude Code. It worked when a Codex run has no
"asking again" retries for shape.

| Backend | How | When |
|---|---|---|
| Claude Code | `--json-schema` (as today) | its `--help` lists the flag |
| Codex | `exec --output-schema <file>` | its `exec --help` lists the flag |
| Copilot, API key | none: the prompt carries the shape, the reply is checked after it arrives | — |

## Strict schemas

Codex (OpenAI strict mode) accepts only strict schemas: every object `additionalProperties: false` and every
property in `required`. `strictSchema(schema)` in `src/core/agent/strict.ts` converts a task's schema:

- each object: `additionalProperties: false`, all properties required; a property that was optional becomes
  `anyOf: [<its schema>, { type: "null" }]`.
- a map (an object with no `properties`, from `z.record`) cannot be strict: the whole schema converts to `null`
  and the call goes without `--output-schema` (the prompt still carries the shape).

The reply's `null` fields are removed before it is returned (`stripNulls`), so it matches the original schema;
no task schema has a nullable field of its own.

## Errors

- Codex rejects the schema (`invalid_json_schema`, `response_format` in its error) → `NativeOutputError`, and
  `run()` asks again without the schema, as for Claude Code.
- Any other failure (timeout, login) stays a real failure.
- A reply that is not JSON is returned as text; `run()` checks it and asks again once.

## Tests

- `strictSchema`: optional → required + nullable, nested objects and array items too; a record → `null`.
- `stripNulls`: nulls removed at every depth, arrays kept.
- A fake codex that fails unless `--output-schema` names a strict file returns the JSON; a fake that prints the
  `invalid_json_schema` error → `NativeOutputError`.
- One real Codex run on the demo with Structured replies on.
