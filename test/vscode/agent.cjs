#!/usr/bin/env node
// Stands in for the `claude` CLI: writes each prompt to $AGENT_LOG and answers by what it was asked.
const { appendFileSync } = require("node:fs");
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const say = async (text) => {
  for (const w of text.split(/(?<= |\n)/)) {
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: w } } });
    await new Promise((r) => setTimeout(r, 15));
  }
  out({ type: "result", subtype: "success" });
};
require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l);
  if (m.type !== "user") return;
  const p = m.message.content, q = /^QUESTION: (.*)/m.exec(p)?.[1];
  appendFileSync(process.env.AGENT_LOG, `${JSON.stringify(p)}\n`);
  if (/^PROJECT QUESTION$/m.test(p)) {
    void say("A job gets three attempts; after the third it stays in `dead` [2].\n## The worker reports the failure\nsrc/worker.ts:13-16\nA rejected handler calls `fail()`, which decides in [2].\n## The queue decides\nsrc/queue.ts:43-53\nIt counts attempts and waits as long as `backoff.ts:3` says.\n");
  } else if (q) void say(`Three, set in the constructor: \`queue.ts:21\`.\n@21 The default is here.\n@src/queue.ts:34 Counted again here.`);
  else if (/in the old version/.test(p)) void say("This was the first id before the change.\n@24 It is used here.");
  else void say("`inFlight` holds jobs that `take()` handed out and no worker has finished. If a worker never calls `ack()`, the job stays there.\n@34 The count goes up when the job is **taken**, so the first run is attempt 1.\n@src/worker.ts:15 A rejected handler lands here.\n@src/gone.ts:3 This file does not exist.\n");
});
