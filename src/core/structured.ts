import { NativeOutputError, type Agent, type AgentRequest } from "./agent/index.js";
import { parseJson } from "./prompts.js";
import { jsonSchemaFor, problems, type TaskName } from "./schemas.js";

/**
 * One model call for a task's JSON, checked against the task's schema. The services ask here and
 * never see how the reply was obtained (see docs/design/structured-output.md).
 */

/** The first problem any of the tasks' schemas finds in `value`, or null when it is usable. */
export function issueOf(tasks: TaskName[], value: unknown): string | null {
  return tasks.map((t) => problems(t, value)).find(Boolean) ?? null;
}

/**
 * Two paths behind one call:
 * - native: the agent enforces the task's JSON Schema itself (only when `native` is on, the agent
 *   can, and the task's schema is complete). A native call that gives no data falls back to prompted.
 * - prompted: the prompt describes the shape and the reply text is parsed.
 * Both are checked against the zod schema, and a bad reply is asked for once more with the problems
 * listed. Returns the value and the reply text (the text is what the reply cache stores).
 */
export async function askStructured<T>(
  agent: Agent, req: AgentRequest, tasks: TaskName[], { native = false }: { native?: boolean } = {},
): Promise<{ value: T; text: string }> {
  // The task's schema first: asking the agent may cost a CLI check, worth it only when native could run.
  let schema = native ? jsonSchemaFor(tasks) : null;
  if (schema && !agent.canEnforceSchemas?.()) schema = null;
  const call = async (r: AgentRequest): Promise<string> => {
    if (!schema) return agent.complete(r);
    try {
      return await agent.complete({ ...r, schema });
    } catch (e) {
      if (!(e instanceof NativeOutputError)) throw e;
      console.warn(`structured output failed (${e.message.slice(0, 200)}); asking again without it`);
      schema = null; // and the retry, if any, stays prompted too
      return agent.complete(r);
    }
  };
  let text = await call(req);
  let value: T | undefined;
  let issue: string | null;
  try {
    value = parseJson<T>(text);
    issue = issueOf(tasks, value);
  } catch (e) {
    issue = e instanceof Error ? e.message.slice(0, 200) : "no JSON";
  }
  if (issue) {
    const retry = `${req.prompt}\n\nYOUR LAST REPLY COULD NOT BE USED: ${issue}\nReply again with the full JSON object in the required shape.`;
    text = await call({ ...req, prompt: retry });
    value = parseJson<T>(text);
    const again = issueOf(tasks, value);
    if (again) throw new Error(`the model reply did not have the expected shape: ${again}`);
  }
  return { value: value as T, text };
}
