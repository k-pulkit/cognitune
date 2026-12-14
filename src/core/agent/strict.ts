/**
 * OpenAI strict mode (Codex `--output-schema`) accepts a schema only when every object lists all its
 * properties as required and forbids others. cognitune's task schemas leave fields out of `required`
 * when they are optional, so those become required-but-nullable here, and `stripNulls` takes the
 * nulls out of the reply so it matches the original schema again.
 */

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** The schema in strict form, or null when it cannot be (a map from `z.record`: an object with no fixed properties). */
export function strictSchema(schema: Json): Json | null {
  const go = (s: unknown): unknown => {
    if (Array.isArray(s)) return s.map(go);
    if (!isObj(s)) return s;
    const isObject = s.type === "object" || "properties" in s;
    if (isObject && !isObj(s.properties)) throw new NotStrict();
    if (isObject && isObj(s.additionalProperties)) throw new NotStrict();
    const out: Json = {};
    for (const [k, v] of Object.entries(s)) {
      if (k === "properties" && isObj(v)) {
        const required = new Set(Array.isArray(s.required) ? (s.required as string[]) : []);
        const props: Json = {};
        for (const [name, p] of Object.entries(v)) {
          const inner = go(p) as Json;
          if (required.has(name)) props[name] = inner;
          else {
            // Optional → required, but null allowed. The description stays on the outside, where a model reads it.
            const { description, ...rest } = inner;
            props[name] = { ...(description ? { description } : {}), anyOf: [rest, { type: "null" }] };
          }
        }
        out.properties = props;
      } else if (k !== "required" && k !== "additionalProperties") out[k] = go(v);
    }
    if (isObject) {
      out.required = Object.keys(out.properties as Json);
      out.additionalProperties = false;
    }
    return out;
  };
  try {
    return go(schema) as Json;
  } catch (e) {
    if (e instanceof NotStrict) return null;
    throw e;
  }
}

class NotStrict extends Error {}

/** The value with every null-valued object field removed, at any depth (array items are kept). */
export function stripNulls(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripNulls);
  if (!isObj(v)) return v;
  const out: Json = {};
  for (const [k, x] of Object.entries(v)) if (x !== null) out[k] = stripNulls(x);
  return out;
}
