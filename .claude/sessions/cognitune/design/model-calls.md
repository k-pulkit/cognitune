# Model calls: a fresh design

Status: built (2026-12-07). Replaces the box in [structured-output.md](structured-output.md).
The user approved the design with "optimise for no over-engineering and clean design"; where the
build is simpler than the draft below, [As built](#as-built) says so.

## Contents

- [The root cause](#the-root-cause)
- [The idea: one task, one object](#the-idea-one-task-one-object)
- [The runner](#the-runner)
- [Plan, then write](#plan-then-write)
- [Where cleaning happens](#where-cleaning-happens)
- [Layout](#layout)
- [Migration](#migration)
- [Decisions](#decisions)
- [Risks](#risks)
- [As built](#as-built)

## The root cause

Take one task, `walkPlan`. Today it lives in five places that nothing ties together:

| Place | What it holds for `walkPlan` |
|---|---|
| `prompts.ts` `walkPlanSystem()` | the instructions, and the reply shape as hand-written JSON-like text |
| `schemas.ts` `SCHEMAS.walkPlan` | a second description of the shape, in zod, kept minimal on purpose |
| `services.ts` `walk()` | the call `ask<{ blocks: Record<string, unknown>[] }>`, then hand cleaning with `str()`, `num()`, `arr()` |
| `agent/fake.ts` | a canned reply, found by reading the `TASK: walkPlan` line out of the system prompt |
| `schemas.ts` `COMPLETE`, `test/structured.test.ts` | whether it may go native, and the drift guard's prompt map |

Every structured-output fix this week patched that split instead of removing it:

- **The shape is written twice**, so it drifts. The drift guard found `shelveOne`'s `why` missing on
  its first run. Only "complete" tasks may go native, and `COMPLETE` is a list kept by hand.
- **The types are a guess.** 26 call sites ask for `Record<string, unknown>` or a hand-written type
  the reply is never checked against, so 1409 lines of `services.ts` clean every field by hand.
- **One bad optional field throws the whole reply away.** A lens intro whose `intuition` came as an
  object cost a 29 s retry, although the summary was fine.
- **Plan-then-write is built four ways**: the outline planner inside `ask()`, `lensStaged`, `walk`,
  and `lensUpdate`. The plan goes to the writer as raw JSON, so the writer copies the plan's shapes.
  That is where the `intuition` object came from.

## The idea: one task, one object

A task is one value that holds everything about it. Everything else is derived from it.

```ts
export const walkPlan = task({
  name: "walkPlan",
  role: "plan",
  cache: true,
  instructions: `You are the PLANNER of a guided walkthrough of one file. ...`,  // prose only, no shape
  prompt: (x: { code: string }) => `CODE:\n${x.code}`,
  output: z.object({
    blocks: z.array(z.object({
      startLine: line.describe("first line of the block, 1-based, from the numbers before |"),
      endLine: line.describe("last line, inclusive"),
      title: z.string().describe("the idea as a short claim"),
      covers: z.array(z.string()).describe("each fact, branch or rule the block must explain, in order"),
      example: z.string().describe("the concrete input and result to walk through, or a small usage snippet"),
      question: z.string().describe("a question idea about a concrete case"),
    })).min(2).max(14),
  }),
  example: { blocks: [/* one realistic reply */] },
});
```

From this one object come:

- **the prompt's shape text**, rendered from the schema and its `.describe()` texts;
- **the native JSON Schema** (`z.toJSONSchema`, which keeps the descriptions);
- **the check** of every reply, and **the TypeScript type** of the result (`z.output`);
- **the fake agent's reply and the test fixture** (`example`), found by task name, not by parsing the prompt.

Nothing is kept in sync by hand, so `COMPLETE`, the drift guard and the separate prompt map go away:
every task is complete by construction, and every task may go native.

## The runner

```ts
const plan = await models.run(walkPlan, { code });   // typed: z.output<typeof walkPlan.output>
```

```mermaid
flowchart TD
  A[run task, input] --> B{cached?}
  B -- yes --> R[typed value]
  B -- no --> C{backend enforces schemas?}
  C -- yes --> N[native call with JSON Schema]
  C -- no --> P[prompted call, shape text in the prompt]
  N --> V[parse and check with zod]
  P --> V
  V -- required field bad --> X[one retry with the problems listed]
  V -- ok --> R
  X --> V
```

- **Lenient where it can be.** A bad *required* field (no `blocks`, a line that is not a number) gets
  one retry, as today. A bad *optional* field is dropped and logged, and the reply is used.
- **The cache key** is the task name, a hash of the instructions and the schema, the model and the
  input. A changed prompt or schema no longer serves old replies, and the key does not depend on the path.
- **The agent interface stays**: `complete({ task, system, prompt, schema?, role })`. The only new field
  is `task`, so the fake agent and logs stop parsing `TASK:` lines. The adapters do not change.

## Plan, then write

Planners and writers become ordinary tasks. A writer's `prompt()` takes the typed planner fields it
needs and renders them as prose ("Block 3, lines 29-39: ... Cover: ...; Example: ..."), not as raw JSON.
The writer sees no planner shapes to copy.

The generic outline planner (quiz, practice, bug hunt, path) becomes a wrapper,
`planned(task)`, instead of a flag inside `ask()`. One place decides "Plan first" for every feature.

## Where cleaning happens

- **In the schema**, for rules that need no context: trim, cut to a length, coerce `"12"` to `12`,
  turn the planner-shaped `intuition` into text. These become zod transforms, written once per field.
- **In the service**, for rules that need the workspace: a path made absolute and checked, a line range
  clamped to the file. The service works on typed data, so `str()`, `num()` and `arr()` go away.

## Layout

```
src/core/model/      runner, shape renderer, cache, agent adapters (today's agent/)
src/core/tasks/      one file per feature: lens.ts (lensPlan, lensIntro, lensSteps, lensRevise,
                     lensUpdate, lensMore), walk.ts, quiz.ts, practice.ts, hunt.ts, shelves.ts, path.ts
src/core/services.ts domain rules only: what to read, what to store, how to merge
```

`prompts.ts` keeps only the shared prose blocks (`STYLE`, `CITE`, `TEACH`, `READABLE`, `SHAPE`).
`schemas.ts`, `structured.ts` and `COMPLETE` are removed at the end.

## Migration

The runner lives beside `ask()` and tasks move one family at a time. Each move: the prose moves
unchanged, the schema gets the `.describe()` texts from the old shape block, the service switches to
typed data, and the tests stay green.

1. **Runner, renderer, `task()`**, with the small tasks: `tutor`, `walkcheck`, `grade`, `teachback`,
   `shelveOne`, `shelve`, `huntgrade`, `review`.
2. **Walkthrough**: `walkPlan`, `walkBlocks`, `walk`, `walkRevise`. One real check with haiku.
3. **Lens family**: the six lens tasks and the trace and sketch parts. One real check.
4. **Quiz, practice, bug hunt, path**, and `planned()` replaces the outline flag.
5. **Remove** `ask()`, `schemas.ts`, `structured.ts`, the shape blocks in `prompts.ts`, the drift guard.

## Decisions

**1. The prompt's shape text.**
`[DECIDE]` (a) rendered from the schema and its descriptions; (b) hand-written as today, with the
drift guard. Pick: (a). One description is the whole point; (b) keeps the split this design removes.

**2. Build it or use a library.**
`[DECIDE]` (a) our own runner, about 150 lines; (b) the Vercel AI SDK with its community Claude Code
and Codex providers. Pick: (a). The AI SDK needs zod 4.1.8 (we are on 3.25 with the `zod/v4` subpath),
has no Copilot provider, and we would still own the cache, the planner role and the retry. It can be
added later as one adapter behind `Agent`.

**3. A bad optional field.**
`[DECIDE]` (a) drop it, log it, use the reply; (b) retry as today. Pick: (a). The `intuition` retry cost
29 s for one field the service could have done without.

`[VERIFY]` The rendered shape text teaches as well as the hand-written one. The hand-written blocks
carry budgets ("${d.steps} steps", "max 8 words") that must become descriptions built per call. Check
with a real lens and walkthrough before and after the lens move.

`[VERIFY]` `z.toJSONSchema` output with descriptions and transforms is accepted by
`claude --json-schema` (transforms need `io: "input"`, as today).

`[ASSUME]` The prose instructions do not change during the migration, so any quality change comes
from the shape text alone.

## Risks

- **Size.** 26 call sites and 924 lines of prompts move. Mitigation: one family per step, tests green
  after each, a real check after steps 2 and 3.
- **Prompt quality.** A rendered shape reads differently from a hand-written one. Mitigation: the
  `[VERIFY]` check above; if one family gets worse, its shape text can be tuned through the descriptions.
- **Depth-dependent prompts** (`lensPlanSystem({ depth })` changes the budget in the shape). The task's
  `output` may be a function of the options, so the schema is built per call.

## As built

Decisions: 1 (a) rendered shape, 2 (a) our own runner, 3 (a) drop a bad optional field. The rest was
made simpler than the draft:

- **Files**: `src/core/model.ts` (task type, shape renderer, lenient check, `run`) and one
  `src/core/tasks.ts` (every task's schema). The prose stays in `prompts.ts` as functions the tasks
  call, so no prompt text moved. `agent/` stays where it is.
- **Schemas are strict shapes, no transforms.** Leniency is one generic pass in `check()`: `"12"` for a
  number, `null` for a left-out field, parts (`{example, diagram}`) where text was asked are joined;
  then a bad optional field is dropped and logged. A bad required field, or a bad list item, gets the
  one retry: list items are never dropped, because the services match writer steps and grades by
  position or id, and a missing one would shift or lose the rest (found in review). `"Right"` matches
  the enum value `right`; a non-text value where text was asked becomes its JSON.
  This fixed the `intuition` retry for every field, without the special case it had before.
- **Required fields are the old minimal schemas' required fields**, so the prompted path takes the same
  replies as before; everything else is optional. Every task may go native now.
- **Cache and "Plan first" stay in `Learn.ask()`.** The cache key already includes the system prompt,
  which now includes the rendered shape, so a changed schema no longer serves old replies.
- **Not done**: an `example` per task (the fake agent's replies depend on the prompt, so they stay in
  the fake agent); a `planned()` wrapper (the `plan` option does the same); writers getting the plan as
  prose (the joined-parts rule already stops the copied shape from costing a retry); moving length cuts
  and path checks out of the services (they need the workspace or are one `slice` each).
- **The task name** travels as `AgentRequest.task`; the `TASK:` first line is gone from every prompt.
