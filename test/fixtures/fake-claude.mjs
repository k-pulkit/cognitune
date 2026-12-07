#!/usr/bin/env node
// Stands in for `claude` in the adapter tests. Logs its arguments to FAKE_CLAUDE_LOG and answers
// like `claude -p`: plain text, or the JSON result with structured_output when --json-schema is set.
// FAKE_CLAUDE_MODE=error answers with an error result and exits 1 (as the real CLI does);
// =apierror the same with terminal_reason "api_error"; =nodata leaves structured_output out.
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(process.env.FAKE_CLAUDE_OLD ? "Usage: claude [options]\n  -p, --print" : "Usage: claude [options]\n  --json-schema <schema>  JSON Schema for structured output");
  process.exit(0);
}
const stdin = readFileSync(0, "utf8");
if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, stdin }) + "\n");
const mode = process.env.FAKE_CLAUDE_MODE;
if (!args.includes("--json-schema")) {
  process.stdout.write('```json\n{"reply": "prompted"}\n```');
} else if (mode === "error") {
  process.stdout.write(JSON.stringify({ type: "result", is_error: true, result: "boom" }));
  process.exitCode = 1;
} else if (mode === "apierror") {
  process.stdout.write(JSON.stringify({ type: "result", is_error: true, result: "model not found", terminal_reason: "api_error", api_error_status: 404 }));
  process.exitCode = 1;
} else if (mode === "nodata") {
  process.stdout.write(JSON.stringify({ type: "result", is_error: false, result: "text only" }));
} else {
  process.stdout.write(JSON.stringify({ type: "result", is_error: false, result: '{"reply":"native"}', structured_output: { reply: "native" } }));
}
