import { z } from "zod/v4";
import { NativeOutputError, type Agent, type AgentRequest } from "./agent/index.js";

/**
 * One model task is one value: its instructions and the zod schema of its reply. The prompt's shape
 * text, the native JSON Schema, the check and the result type all come from that schema, so they
 * cannot drift apart (see .claude/sessions/cognitune/design/model-calls.md).
 */
export interface Task<S extends z.ZodType = z.ZodType> {
  name: string;
  /** What to do, in prose. The reply shape is added from `output`. */
  instructions: string;
  output: S;
  /** "plan": run on the planning model when one is set. */
  role?: "plan";
}

type Json = Record<string, unknown>;

const jsonSchemas = new WeakMap<z.ZodType, Json>();

/** The reply's JSON Schema, with each field's `.describe()` text. */
export function jsonSchema(t: Task): Json {
  let s = jsonSchemas.get(t.output);
  if (!s) {
    const { $schema: _, ...rest } = z.toJSONSchema(t.output) as Json;
    jsonSchemas.set(t.output, (s = rest));
  }
  return s;
}

/**
 * The reply shape as the JSON-like text prompts have always used: each field with its description,
 * "// optional" on fields that may be left out.
 */
export function renderShape(schema: Json, pad = ""): string {
  const type = schema.type;
  const desc = typeof schema.description === "string" ? schema.description : "";
  if (Array.isArray(schema.enum)) return JSON.stringify(schema.enum.join("|"));
  if (type === "string") return JSON.stringify(desc || "...");
  if (type === "integer" || type === "number") return "1";
  if (type === "boolean") return "true";
  if (type === "array") return `[${renderShape((schema.items ?? {}) as Json, pad)}]`;
  if (type === "object" && schema.properties) {
    const props = schema.properties as Record<string, Json>;
    const required = new Set((schema.required ?? []) as string[]);
    const inner = pad + "  ";
    const entries = Object.entries(props);
    const lines = entries.map(([k, v], i) => {
      const notes = [v.type === "string" || Array.isArray(v.enum) ? "" : (v.description as string) ?? "", required.has(k) ? "" : "optional"]
        .filter(Boolean).join("; ");
      return `${inner}"${k}": ${renderShape(v, inner)}${i < entries.length - 1 ? "," : ""}${notes ? `   // ${notes}` : ""}`;
    });
    return `{\n${lines.join("\n")}\n${pad}}`;
  }
  if (type === "object" && schema.additionalProperties) return `{"<key>": ${renderShape(schema.additionalProperties as Json, pad)}}`;
  return "{}";
}

/** The system prompt: the instructions, then the reply shape. */
export function systemPrompt(t: Task): string {
  return `${t.instructions.trim()}

Reply with ONLY one JSON object inside a single \`\`\`json fence, no text outside it, in this shape:
${renderShape(jsonSchema(t))}`;
}

/** Pull the JSON object out of a model reply: the last ```json fence, else the outermost braces. */
export function parseJson<T>(text: string): T {
  const fences = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)];
  const candidates = fences.map((m) => m[1]).reverse();
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c) as T;
    } catch {
      /* try the next one */
    }
  }
  throw new Error(`model reply had no valid JSON: ${text.slice(0, 300)}`);
}

/** The leaves of a value when every leaf is text (`{example, diagram}`), else null. */
const textParts = (v: unknown): string[] | null => {
  if (typeof v === "string") return [v];
  if (!v || typeof v !== "object") return null;
  const parts = Object.values(v).map(textParts);
  return parts.every(Boolean) ? (parts as string[][]).flat() : null;
};

/**
 * Fix what models commonly get almost right: `"12"` for 12, `"Right"` for "right", null for a
 * left-out field, and text parts where one text was asked (other values become their JSON).
 */
function normalize(v: unknown, s: Json): unknown {
  const t = s.type;
  if (Array.isArray(s.enum) && typeof v === "string") {
    return (s.enum as unknown[]).find((e) => typeof e === "string" && e.toLowerCase() === v.trim().toLowerCase()) ?? v;
  }
  if (t === "string") {
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (v && typeof v === "object") return textParts(v)?.map((x) => x.trim()).filter(Boolean).join("\n\n") ?? JSON.stringify(v);
  }
  if ((t === "integer" || t === "number") && typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  if (t === "boolean" && (v === "true" || v === "false")) return v === "true";
  if (t === "array" && Array.isArray(v)) return v.map((x) => normalize(x, (s.items ?? {}) as Json));
  if (t === "object" && v && typeof v === "object" && !Array.isArray(v)) {
    const props = (s.properties ?? {}) as Record<string, Json>;
    const required = new Set((s.required ?? []) as string[]);
    const extra = s.additionalProperties && typeof s.additionalProperties === "object" ? (s.additionalProperties as Json) : undefined;
    const out: Json = {};
    for (const [k, x] of Object.entries(v)) {
      if (x === null && !required.has(k)) continue;
      const child = props[k] ?? extra;
      out[k] = child ? normalize(x, child) : x;
    }
    return out;
  }
  return v;
}

/**
 * The deepest optional field on `path`, which can go without breaking the reply, or null when the
 * problem is in a required field. List items are never dropped: services match them by position
 * or id, so a missing one would shift or lose the rest.
 */
function droppable(value: unknown, s: Json, path: PropertyKey[]): { parent: Json; key: string } | null {
  let best: { parent: Json; key: string } | null = null;
  let node = value;
  let schema = s;
  for (const key of path) {
    if (!node || typeof node !== "object") break;
    if (Array.isArray(node)) schema = (schema.items ?? {}) as Json;
    else {
      const required = new Set((schema.required ?? []) as string[]);
      if (!required.has(String(key))) best = { parent: node as Json, key: String(key) };
      schema = ((schema.properties ?? {}) as Record<string, Json>)[String(key)] ?? {};
    }
    node = (node as Json)[key as string];
  }
  return best;
}

/**
 * Check a reply against the task's schema, leniently: after `normalize`, a bad optional field is
 * dropped (and logged) rather than failing the reply. Returns the value or the problem to send back
 * to the model.
 */
export function check<S extends z.ZodType>(t: Task<S>, raw: unknown): { value: z.output<S> } | { issue: string } {
  const s = jsonSchema(t);
  let v = normalize(raw, s);
  const dropped: string[] = [];
  for (let i = 0; i < 50; i++) {
    const r = t.output.safeParse(v);
    if (r.success) {
      if (dropped.length) console.warn(`${t.name}: dropped ${dropped.join(", ")} from the reply`);
      return { value: r.data };
    }
    const issue = r.error.issues[0];
    const d = droppable(v, s, issue.path);
    if (!d) return { issue: `${issue.path.join(".") || "(root)"}: ${issue.message}` };
    dropped.push(issue.path.join("."));
    delete d.parent[d.key];
  }
  return { issue: "too many problems in the reply" };
}

export interface RunOptions {
  cwd: string;
  /** Let an agent that can enforce a JSON Schema do so. */
  native: boolean;
  /** A longer time limit for this call; default: the agent's own. */
  timeoutMs?: number;
}

/**
 * One task, one checked value. Native when allowed and the agent can enforce schemas, else the
 * prompt carries the shape; a native call that gives no data falls back to the prompt. A reply with
 * a problem in a required field is asked for once more with the problem named.
 */
export async function run<S extends z.ZodType>(
  agent: Agent, t: Task<S>, prompt: string, o: RunOptions,
): Promise<{ value: z.output<S>; text: string }> {
  let schema = o.native && agent.canEnforceSchemas?.() ? jsonSchema(t) : undefined;
  const base: AgentRequest = { task: t.name, system: systemPrompt(t), prompt, cwd: o.cwd, role: t.role, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) };
  const call = async (p: string): Promise<string> => {
    if (!schema) return agent.complete({ ...base, prompt: p });
    try {
      return await agent.complete({ ...base, prompt: p, schema });
    } catch (e) {
      if (!(e instanceof NativeOutputError)) throw e;
      console.warn(`${t.name}: structured output failed (${e.message.slice(0, 200)}); asking again without it`);
      schema = undefined;
      return agent.complete({ ...base, prompt: p });
    }
  };
  const attempt = (text: string) => {
    try {
      return check(t, parseJson(text));
    } catch (e) {
      return { issue: e instanceof Error ? e.message.slice(0, 200) : "no JSON" };
    }
  };
  let text = await call(prompt);
  let r = attempt(text);
  if ("issue" in r) {
    text = await call(`${prompt}\n\nYOUR LAST REPLY COULD NOT BE USED: ${r.issue}\nReply again with the full JSON object in the required shape.`);
    r = attempt(text);
    if ("issue" in r) throw new Error(`the model reply did not have the expected shape: ${r.issue}`);
  }
  return { value: r.value, text };
}
