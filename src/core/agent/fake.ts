import type { Agent, AgentRequest } from "./index.js";

/**
 * Canned replies, keyed on the request's task name. Used by tests and by
 * `COGNITUNE_AGENT=fake` to try the UI without a model. Uses the first file and line it sees.
 */
/** `value` cut down to what a JSON Schema lists, as a native backend returns it. */
export function listedOnly(value: unknown, schema: unknown): unknown {
  const s = (schema ?? {}) as Record<string, unknown>;
  if (Array.isArray(value)) return s.items ? value.map((v) => listedOnly(v, s.items)) : value;
  if (value && typeof value === "object" && s.properties) {
    const props = s.properties as Record<string, unknown>;
    return Object.fromEntries(Object.entries(value).filter(([k]) => k in props).map(([k, v]) => [k, listedOnly(v, props[k])]));
  }
  return value;
}
import { numberedRowAt } from "../guide.js";

export class FakeAgent implements Agent {
  readonly name = "fake";

  /**
   * `schemas`: act like a backend with native structured output: bare JSON back, and, like the Claude
   * CLI, only the fields the schema lists (nothing else is enforced).
   */
  constructor(private readonly opts: { schemas?: boolean } = {}) {}

  canEnforceSchemas(): boolean {
    return !!this.opts.schemas;
  }

  /** Like the CLI agents: a guide on many files may send a file map instead of the code. */
  canRead(): boolean {
    return true;
  }

  async complete(req: AgentRequest): Promise<string> {
    const task = req.task ?? "";
    // A file map ("- path (N lines)") stands in for the code when the agent is to read the files itself.
    const file = /=== FILE (\S+)/.exec(req.prompt)?.[1] ?? /^- (\S+) \(\d+ lines\)$/m.exec(req.prompt)?.[1] ?? "file";
    if (process.env.COGNITUNE_FAKE_FAIL === task) throw new Error(`fake failure for ${task}`);
    const delay = Number(process.env.COGNITUNE_FAKE_DELAY_MS ?? 0);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const value = this.reply(task, file, req.prompt, req.system);
    return req.schema ? JSON.stringify(listedOnly(value, req.schema)) : "```json\n" + JSON.stringify(value, null, 2) + "\n```";
  }

  private reply(task: string, file: string, prompt: string, system: string): unknown {
    switch (task) {
      case "lens": {
        const sketch = /SKETCH/.test(prompt) ? { differences: ["Your sketch is close; you missed the error path at line 3."] } : {};
        const traceInput = /TRACE INPUT: (.*)/.exec(prompt)?.[1];
        const trace = /"trace":/.test(system)
          ? {
              trace: {
                input: traceInput && !traceInput.startsWith("(") ? traceInput : "n = 3",
                steps: [1, 2, 3].map((i) => ({ file, line: i, state: { n: String(3 - i + 1), total: String(i * 2) }, note: `Step ${i}: line ${i} runs.` })),
              },
            }
          : {};
        return {
          ...sketch,
          ...trace,
          tldr: `The one idea: ${file} turns input into output in a single pass.`,
          whyItMatters: "Without this model you will change the wrong line.",
          gotchas: ["Line 3 runs even when the input is empty."],
          nextSteps: [{ file, why: "Read it again with the steps in mind." }],
          title: `How ${file} works`,
          summary: `This is a fake lesson about ${file}. It shows the shape of a real one.`,
          concepts: [
            { term: "Entry point", explain: "Where the work starts.", example: "Like the front door of a house.", file, line: 1 },
            { term: "Side effect", explain: "A change outside the function, like a file write." },
          ],
          intuition: "Input flows to output:\n\n```mermaid\nflowchart LR\n  A[input] --> B[transform] --> C[output]\n```",
          deepDives: [
            { title: "The top of the file sets up what the rest needs", file, line: 1, startLine: 1, endLine: 4, body: "Imports and setup.", check: { q: "What does line 1 bring in?", a: "The types the rest uses." } },
            { title: "The main logic", file, line: 3, startLine: 3, endLine: 8, body: "Where the work happens.", pitfall: "Changing the order here breaks the output." },
          ],
        };
      }
      case "lensMore": {
        const q = /^FOLLOW-UP QUESTION: (.*)$/m.exec(prompt)?.[1] ?? "";
        return {
          answer: `Fake answer to "${q}": line 3 is where it happens.`,
          deepDives: [{ title: "Line 3 answers the follow-up", file, line: 3, startLine: 2, endLine: 5, body: "The fake step for the follow-up." }],
          concepts: [{ term: "Follow-up term", explain: "A term the first lesson did not define." }],
          gotchas: ["Line 4 is easy to miss."],
        };
      }
      case "shelve": {
        // One new shelf per first folder name seen; existing shelves get nothing.
        const ids = [...prompt.matchAll(/^- id: (\S+)/gm)].map((m) => m[1]);
        return { newShelves: [{ key: "n1", name: "Fake topic", about: "Lenses the fake agent grouped." }], place: ids.map((id) => ({ item: id, shelf: "n1" })) };
      }
      case "shelveOne": {
        const steer = /READER'S STEER \(weighs most\):\n(.*)/.exec(prompt)?.[1] ?? "";
        const first = /^(\S+) \| /m.exec(prompt.split("THE ITEM:")[0].split("EXISTING SHELVES")[1] ?? "")?.[1];
        return steer.includes("new") || !first ? { shelf: "new", name: "Steered topic", about: "Made from the reader's steer.", why: "The steer asked for it." } : { shelf: first, why: "It fits." };
      }
      case "walkRevise":
      case "lensRevise": {
        // Echo the block with " Revised." on its main text, so tests can see which block changed.
        const m = /BLOCK TO REWRITE: ([^\n]+)\n([\s\S]*?)\n\n(?:THE READER SELECTED|INSTRUCTION:)/.exec(prompt);
        const block = m ? (JSON.parse(m[2]) as Record<string, unknown>) : {};
        const key = ["body", "explain", "summary", "verdict", "intuition", "tldr"].find((k) => typeof block[k] === "string");
        if (key) block[key] = `${block[key]} Revised.`;
        for (const k of ["gotchas", "alsoNoticed"]) if (Array.isArray(block[k])) block[k] = [...(block[k] as string[]), "A revised item."];
        if (Array.isArray(block.concepts)) block.concepts = [...(block.concepts as object[]), { term: "Revised term", explain: "Added by a revise." }];
        return { block };
      }
      case "lensUpdate": {
        // Keep every step but rewrite the second, and add one at the end.
        const n = (prompt.match(/^=== BLOCK step:\d+/gm) ?? []).length;
        return {
          note: "Step 2 now matches the new code; one step was added.",
          blocks: [{ id: "summary", change: "Say the function now also logs." }],
          steps: [
            ...Array.from({ length: n }, (_, i) => (i === 1 ? { from: 1, change: "The logic moved down a line." } : { keep: i })),
            { new: true, title: `A new step about ${file}`, file, startLine: 1, endLine: 3, line: 2, covers: ["the new line"], why: "It is new.", pitfall: "Do not drop it.", part: "New" },
          ],
        };
      }
      case "walkPlan":
        return { blocks: [1, 2].map((i) => ({ startLine: i, endLine: i + 2, title: `Block ${i} does one thing`, covers: ["a fact"], example: "n = 3", question: "what happens for n = 3?" })) };
      case "walkBlocks": {
        const m = /WRITE BLOCKS (\d+)-(\d+)/.exec(prompt);
        const [a, b] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
        return {
          blocks: Array.from({ length: b - a + 1 }, (_, k) => ({
            index: a + k, why: `Block ${a + k} follows the last one.`, explain: `Fake explanation for block ${a + k}.`,
            example: "With `n = 3`:\n\n```\nresult = f(3)  # 6\n```", question: `Fake question ${a + k}: what does f(3) give?`,
          })),
        };
      }
      case "plan":
        return { outline: "1. Start with the entry point.\n2. Cover the main branch.\n3. End with the error path." };
      case "lensPlan":
        return {
          title: `How ${file} works`,
          tldr: `The one idea: ${file} turns input into output in a single pass.`,
          whyItMatters: "Without this model you will change the wrong line.",
          reader: "Someone about to change this file.",
          verdict: "",
          concepts: [{ term: "Entry point", note: "Where the work starts.", file, line: 1 }],
          intuition: { example: "n = 3", diagram: "input to output" },
          steps: [1, 2, 3, 4].map((i) => ({
            title: `Step ${i} is one idea about ${file}`, file, startLine: i, endLine: i + 3, line: i,
            covers: [`Fact ${i}`], example: "n = 3", edge: "", why: "It keeps the output stable.",
            pitfall: i === 2 ? "Do not reorder the calls." : "", check: "what if empty?", part: i <= 2 ? "Input" : "Output",
          })),
          gotchas: ["Line 3 runs even when the input is empty."],
          alsoNoticed: ["Line 4 logs every call."],
          nextSteps: [{ file, why: "Read it again with the steps in mind." }],
        };
      case "lensIntro": {
        const sketch = /SKETCH/.test(prompt) ? { differences: ["Your sketch is close; you missed the error path at line 3."] } : {};
        const traceInput = /TRACE INPUT: (.*)/.exec(prompt)?.[1];
        const trace = /"trace":/.test(system)
          ? { trace: { input: traceInput && !traceInput.startsWith("(") ? traceInput : "n = 3", steps: [1, 2, 3].map((i) => ({ file, line: i, state: { n: String(i) }, note: `Step ${i}: line ${i} runs.` })) } }
          : {};
        return {
          ...sketch, ...trace,
          summary: `This is a fake lesson about ${file}. It shows the shape of a real one.`,
          concepts: [
            { term: "Entry point", explain: "Where the work starts.", example: "Like the front door of a house.", file, line: 1 },
            { term: "Side effect", explain: "A change outside the function, like a file write." },
          ],
          intuition: "Input flows to output:\n\n```mermaid\nflowchart LR\n  A[input] --> B[transform] --> C[output]\n```",
          gotchas: ["Line 3 runs even when the input is empty."],
          nextSteps: [{ file, why: "Read it again with the steps in mind." }],
        };
      }
      case "lensSteps": {
        const m = /WRITE STEPS (\d+)-(\d+)/.exec(prompt);
        const [a, b] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
        return {
          steps: Array.from({ length: b - a + 1 }, (_, k) => ({
            index: a + k, body: `Fake body for step ${a + k}. It explains the idea with real values.`,
            pitfall: "Changing the order here breaks the output.", check: { q: `What does step ${a + k} do?`, a: "It does the thing." },
          })),
        };
      }
      case "quiz": {
        const n = Number(/exactly (\d+) items/.exec(system)?.[1] ?? 3);
        const weak = [...prompt.matchAll(/^\[(\w+)\] /gm)].map((m) => m[1]);
        return {
          title: weak.length ? "Your weak spots" : `Quiz on ${file}`,
          questions: Array.from({ length: n || 3 }, (_, i) => ({
            targets: weak[i],
            prompt: `Fake question ${i + 1}: what does line ${i + 1} of ${file} do?`,
            file,
            line: i + 1,
            focus: "line purpose",
          })),
        };
      }
      case "grade": {
        const ids = [...prompt.matchAll(/^\[(q\d+)\] Q:/gm)].map((m) => m[1]);
        const answers = [...prompt.matchAll(/^A: (.*)$/gm)].map((m) => m[1]);
        return {
          grades: ids.map((qid, i) => {
            const a = answers[i] ?? "";
            const verdict = a.length > 20 ? "right" : a.length > 3 && a !== "(no answer)" ? "partial" : "wrong";
            return {
              qid, verdict, feedback: `Fake grade (${a.length} chars).`, modelAnswer: "The model answer.",
              ...(verdict === "right" ? {} : { misconception: `You think question ${qid} is about names, but it is about behaviour.` }),
            };
          }),
        };
      }
      case "practice":
        // Two lines of real code (from line 2 on) in the first file, so the trivial-hole filter keeps them.
        const block = prompt.split("=== FILE ")[1] ?? "";
        const body = [...block.matchAll(/^\s*(\d+)\| (.*)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] }));
        const real = (t: string) => !!t.trim() && !/^\s*(\/\/|#|\*|\/\*|import\b|from\b|[{}()\[\];,]+\s*$)/.test(t);
        const at = body.findIndex((l, i) => l.n >= 2 && real(l.text) && real(body[i + 1]?.text ?? ""));
        const start = at >= 0 ? body[at].n : 2;
        return { concept: "Fake concept.", holes: [{ file: /=== FILE (\S+)/.exec(prompt)?.[1], startLine: start, endLine: start + 1, intent: "Do the main step.", hints: ["Look at the names.", "Return the result."] }] };
      case "review": {
        const ids = [...prompt.matchAll(/^hole (\d+):/gm)].map((m) => Number(m[1]));
        return { summary: "Fake review.", holes: ids.map((id) => ({ id, verdict: "partial", feedback: "Close." })) };
      }
      case "teachback": {
        const text = /THE LEARNER'S EXPLANATION:\n([\s\S]*?)\n\nCODE:/.exec(prompt)?.[1] ?? "";
        const score = text.length > 120 ? 4 : text.length > 40 ? 3 : 2;
        return {
          score, summary: "Fake teach-back grade.", right: ["You name the main step."], missing: ["The error path."],
          wrong: score < 4 ? ["You say it retries, but it gives up after one try (line 3)."] : [],
        };
      }
      case "tutor": {
        const tell = /tell them/.test(system);
        return { reply: tell ? "Here is the answer: line 2 does the work. What would change if it were missing?" : "What do you see on line 2? What does it return?" };
      }
      case "guide": {
        // Notes on the first three numbered rows of the first file, so they land on real lines.
        const body = prompt.split(/^=== FILE .*$/m)[1] ?? "";
        // A diff row is "  old   new s| text" in fixed columns; a file row is "  12| text".
        const at = body.split("\n").map((l) => {
          const d = numberedRowAt(l);
          if (d) return d;
          const f = /^\s*(\d+)\| /.exec(l);
          return f ? { side: "new", line: Number(f[1]) } : undefined;
        }).filter((a): a is { side: string; line: number } => !!a).slice(0, 3);
        // No code shown, only a file map: "read" the first file, notes on its lines 1-3.
        if (!at.length && /^FILES TO READ/m.test(prompt)) at.push(...[1, 2, 3].map((line) => ({ side: "new", line })));
        return {
          title: `Guide to ${file}`,
          summary: `A fake guide to ${file}. It shows the shape of a real one. Start at \`${file}:2\`.`,
          order: [{ file, why: "start here" }],
          notes: at.map((a, i) => ({
            id: `n${i + 1}`, file, ...a, title: `Fake title ${i + 1}`, weight: ["core", "attention", "minor"][i % 3],
            flags: [["behavior"], ["error", "todo"], []][i % 3],
            text: `Fake note ${i + 1} on line ${a.line}.`,
            links: i + 1 < at.length ? [{ to: `n${i + 2}`, label: "Read this next" }] : [],
          })),
          route: at.map((_, i) => `n${i + 1}`),
        };
      }
      case "guideRefine": {
        // The first two listed files, so a pick is always a real subset.
        const listed = [...prompt.matchAll(/^- (\S+) \(/gm)].map((m) => m[1]).slice(0, 2);
        return { files: listed.map((f) => ({ file: f, why: "fake pick for the steer" })) };
      }
      case "guideAsk": {
        // The answer links to the first note named, and adds one pointer at line 1 of the asked file.
        const q = /THE READER'S QUESTION:\n(.*)/.exec(prompt)?.[1] ?? "";
        const asked = /^ASKED ABOUT:\n(?:lines \d+-\d+ \(\w+\) of |note \S+ on )([^\s:]+)/m.exec(prompt)?.[1] ?? file;
        const firstNote = /^- (\S+) \[/m.exec(prompt)?.[1];
        return {
          title: "Fake answer",
          weight: "core",
          // A cited line, so the screen can show it as a link.
          text: `Fake answer to: ${q} See ${asked.split("/").pop()}:2.`,
          links: [{ to: "p1", label: "Where it starts" }, ...(firstNote ? [{ to: firstNote, label: "The guide's note" }] : [])],
          pointers: [{ id: "p1", file: asked, side: "new", line: 1, title: "Fake pointer", text: "Fake pointer text." }],
        };
      }
      case "walk":
        return {
          blocks: [
            { startLine: 1, endLine: 2, title: "Setup", why: "Where it starts.", question: "What does the first line bring in?" },
            { startLine: 3, endLine: 4, title: "Main step", why: "The work.", question: "What does the main step return?" },
          ],
        };
      case "walkcheck": {
        const a = /^ANSWER: (.*)$/m.exec(prompt)?.[1] ?? "";
        const v = a.length > 20 ? "right" : a.length > 3 && a !== "(no answer)" ? "partial" : "wrong";
        return { verdict: v, feedback: `Fake check (${a.length} chars).`, ...(v === "right" ? {} : { misconception: "You think the block sets up state, but it returns a value." }) };
      }
      case "hunt": {
        // Plant one bug on the first non-empty line we can see.
        const m = /^\s*(\d+)\| (.*\S.*)$/m.exec(prompt);
        const line = Number(m?.[1] ?? 1);
        const original = m?.[2] ?? "";
        return { bugs: [{ line, original, buggy: `${original} // changed`, what: "The fake bug changes the first line." }] };
      }
      case "huntgrade": {
        const found = [...prompt.matchAll(/-> bug line (\d+)/g)].map((m) => ({ line: Number(m[1]), feedback: "Right line, right reason." }));
        const fa = /FALSE ALARMS:\n([\s\S]*?)\n\nTHE FILE/.exec(prompt)?.[1] ?? "";
        const falseAlarms = [...fa.matchAll(/^line (\d+):/gm)].map((m) => ({ line: Number(m[1]), feedback: "This line is fine." }));
        return { found, falseAlarms };
      }
      case "path": {
        const files = (/ALL FILES:\n([\s\S]*?)(\n\n|$)/.exec(prompt)?.[1] ?? "").split("\n").filter(Boolean);
        const pick = files.filter((f) => /\.(ts|js|py|md)$/.test(f)).slice(0, 3);
        return {
          title: "Fake onboarding path",
          stops: pick.map((f, i) => ({ title: `Stop ${i + 1}: ${f}`, files: [f], why: "Fake reason.", activity: i === 2 ? "quiz" : "lens" })),
        };
      }
      default:
        return {};
    }
  }
}
