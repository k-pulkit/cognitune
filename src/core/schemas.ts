import { z } from "zod/v4";

/**
 * The minimum shape each task's reply must have. Services still clean every field (cut lengths,
 * drop bad paths); these schemas only decide "usable or ask again". Loose on purpose: extra
 * fields pass, numbers may come as strings.
 */

const text = z.string();
const line = z.coerce.number().int().positive();
const verdict = z.enum(["right", "partial", "wrong"]);
/** A field the prompt marks "only when ..." : models send it missing or null, and the services take both. */
const maybe = text.nullish();

export const SCHEMAS = {
  lens: z.object({
    title: text,
    tldr: text.min(10),
    summary: text,
    concepts: z.array(z.object({ term: text, explain: text })).optional(),
    intuition: text.optional(),
    deepDives: z.array(z.object({ title: text, body: text })).min(1),
  }),
  lensPlan: z.object({
    title: text,
    tldr: text.min(10),
    steps: z.array(z.object({ title: text })).min(1),
  }),
  lensIntro: z.object({ summary: text, intuition: text.optional() }),
  lensSteps: z.object({ steps: z.array(z.object({ body: text })).min(1) }),
  lensRevise: z.object({ block: z.record(z.string(), z.unknown()) }),
  walkRevise: z.object({ block: z.record(z.string(), z.unknown()) }),
  shelve: z.object({ place: z.array(z.object({ shelf: text }).and(z.union([z.object({ item: text }), z.object({ lens: text })]))) }),
  shelveOne: z.object({ shelf: text, name: maybe, about: maybe }),
  lensUpdate: z.object({
    note: text.optional(),
    blocks: z.array(z.object({ id: text, change: text })).optional(),
    steps: z.array(z.record(z.string(), z.unknown())).min(1),
  }),
  lensMore: z.object({ answer: text.min(1), deepDives: z.array(z.object({ title: text, body: text })).optional() }),
  plan: z.object({ outline: text.min(10) }),
  lensSketch: z.object({ differences: z.array(text).min(1) }),
  lensTrace: z.object({
    trace: z.object({ input: text, steps: z.array(z.object({ note: text, state: z.record(z.string(), z.unknown()).optional() })).min(1) }),
  }),
  quiz: z.object({ questions: z.array(z.object({ prompt: text })).min(1) }),
  grade: z.object({
    grades: z.array(z.object({ qid: text, verdict, feedback: maybe, modelAnswer: maybe, misconception: maybe })).min(1),
  }),
  practice: z.object({ holes: z.array(z.object({ startLine: line, endLine: line, intent: text })).min(1) }),
  review: z.object({ holes: z.array(z.object({ id: z.coerce.number(), verdict })) }),
  teachback: z.object({
    score: z.coerce.number().min(1).max(5), summary: maybe, right: z.array(text), missing: z.array(text), wrong: z.array(text),
  }),
  tutor: z.object({ reply: text.min(1) }),
  walk: z.object({ blocks: z.array(z.object({ startLine: line, endLine: line, question: text })).min(2) }),
  walkPlan: z.object({ blocks: z.array(z.object({ startLine: line, endLine: line, title: text })).min(2) }),
  walkBlocks: z.object({ blocks: z.array(z.object({ question: text })).min(1) }),
  walkcheck: z.object({ verdict, feedback: text, misconception: maybe }),
  hunt: z.object({ bugs: z.array(z.object({ line, original: text, buggy: text, what: text })).min(1) }),
  huntgrade: z.object({ found: z.array(z.object({ line })), falseAlarms: z.array(z.object({ line })) }),
  path: z.object({ title: text, stops: z.array(z.object({ title: text, files: z.array(text).min(1), why: text })).min(2) }),
} satisfies Record<string, z.ZodTypeAny>;

export type TaskName = keyof typeof SCHEMAS;

/**
 * Tasks whose schema lists every field the services read from the reply. Only these may use a
 * backend's native structured output: it returns only the fields the schema lists (verified with
 * the Claude CLI), so a field missing here would be dropped without an error. Add a task once its
 * schema is complete, and keep it complete: a service that starts reading a new field of one of
 * these replies must add it to the schema. (These tasks are not cached; if one ever is, the reply
 * cache key should include whether the call was native.)
 */
export const COMPLETE: ReadonlySet<TaskName> = new Set<TaskName>(["plan", "tutor", "walkcheck", "shelveOne", "teachback", "grade"]);

const jsonSchemas = new Map<TaskName, Record<string, unknown>>();

/**
 * The JSON Schema for a native call that checks `tasks`, or null when it must stay prompted: only
 * a single complete task qualifies. Generated from the zod schema (its input side, so coerced
 * numbers stay open), never written by hand.
 */
export function jsonSchemaFor(tasks: TaskName[]): Record<string, unknown> | null {
  if (tasks.length !== 1 || !COMPLETE.has(tasks[0])) return null;
  const task = tasks[0];
  let s = jsonSchemas.get(task);
  if (!s) {
    const { $schema: _, ...rest } = z.toJSONSchema(SCHEMAS[task], { io: "input" }) as Record<string, unknown>;
    jsonSchemas.set(task, (s = rest));
  }
  return s;
}

/** null when usable; else a short message to send back to the model. */
export function problems(task: TaskName, value: unknown): string | null {
  const r = SCHEMAS[task].safeParse(value);
  if (r.success) return null;
  return r.error.issues
    .slice(0, 6)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
}
