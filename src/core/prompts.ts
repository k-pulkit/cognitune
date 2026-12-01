import type { LensKind } from "./types.js";

/**
 * Every prompt asks for one JSON object in a ```json fence. The first line of each system
 * prompt is `TASK: <name>` (the fake agent keys on it).
 */

export const LENS_KINDS: LensKind[] = [
  {
    id: "explain",
    label: "Explain",
    question: "What does this code do, and what do I need to know to read it?",
    blurb: "The tour: purpose, main pieces, how they connect.",
  },
  {
    id: "flow",
    label: "Data flow",
    question: "How does data move through this code, from input to output?",
    blurb: "Follow one value from where it enters to where it leaves.",
  },
  {
    id: "state",
    label: "State over time",
    question: "What state does this code keep, and how does it change step by step?",
    blurb: "What is stored, who changes it, in which order.",
  },
  {
    id: "failure",
    label: "Failure modes",
    question: "How can this code fail, and what happens when it does?",
    blurb: "Bad input, timeouts, partial writes, retries.",
  },
  {
    id: "contracts",
    label: "Contracts",
    question: "What does this code promise its callers, and what does it expect from what it calls?",
    blurb: "Inputs, outputs, invariants, the edges between parts.",
  },
  {
    id: "concepts",
    label: "Concepts",
    question: "Which ideas, APIs or patterns must I know to understand this code?",
    blurb: "The vocabulary first, with the line where each one shows up.",
  },
  {
    id: "change",
    label: "The change",
    question: "What changed, why might it have changed, and what could it break?",
    blurb: "Best with a diff: intent, risk, what to check.",
  },
  {
    id: "trace",
    label: "Trace a run",
    question: "Step through this code on a small input: which line runs, and what does each variable hold?",
    blurb: "A debugger without running: line by line, with the state.",
  },
  {
    id: "history",
    label: "History",
    question: "Why is this code the way it is? Explain it through its git history.",
    blurb: "What changed over time and why, from the commits.",
  },
];

/** How lenses cite code, so the page can turn each citation into a link that opens the file at that line. */
const CITE = `Cite code as \`relative/path/file.ext:12\` or \`relative/path/file.ext:12-20\`, in backticks, with the
path as the input gives it. After naming a file once in a paragraph you may write \`:12-20\` for the same file.
In a step's body, \`:12\` and "line 12" mean that step's own file. Elsewhere (summary, intuition, gotchas) always
name the file. Never cite a line you did not see.`;

/**
 * How every explanation reads (lenses and walkthroughs). The reader should follow it on the first read,
 * without re-reading a sentence or decoding shorthand.
 */
const READABLE = `How it must read:
- Plain, full sentences. No clipped shorthand, no dropped words, no arrows or symbols standing in for verbs.
- One idea at a time. Finish it before starting the next; a paragraph holds one idea.
- Start with a concrete example using real names and values from the code, then give the general rule.
- Do not invent labels or abbreviations ("R1", "P4", "step 3", "the X path"). Say the thing by name each time.
- Explain a term in a few words the first time it is used.
- Leave out edge cases and alternatives that do not change the answer.
- Short paragraphs over nested bullets. Use a list only for real sequences or parallel options.

Keep it short. A tight page teaches more than a long one, because the reader finishes it:
- Say each point once. If another part already says it (the idea in one sentence, the summary, an earlier step),
  do not say it again; build on it. Terms are defined once, in the term cards; steps use them without defining
  them again.
- Every sentence must tell the reader something new that helps answer the question. Cut a sentence that restates
  the one before, announces what comes next, or sums up its own paragraph.
- Do not narrate code the reader can see next to your text. Say what it is for and what to notice.
- Cite as you go: every paragraph that talks about specific code names the lines it means (\`file.ts:12-20\`, or
  \`:12-20\` for the step's own file), so the reader can click through. Usually one or two citations per
  paragraph; never more than two in one sentence.
- Stay inside the word budget you are given. When you are over, drop the point that matters least; do not shave
  words off every sentence.
- Never use filler such as "This is deliberate", "It is worth noting", "Note that", "matters as much as",
  "In other words", "This means that", "As mentioned", "Importantly", "Essentially", "In summary".`;

/**
 * How a lens is organised, for every kind: answer first, steps grouped under the parts of the answer,
 * side findings kept out of the steps.
 */
const SHAPE = `Shape of the lesson:
- Answer the question first. If it asks to decide or compare ("can we", "should we", "which", "when do we need"),
  give "verdict": the decision and the conditions it depends on, as a small markdown table (When | Do, or Option |
  Use it when | Watch out) of 2-5 rows, or 2-3 sentences if there are no conditions. Otherwise leave it empty.
- Group the steps into 2-4 PARTS when there are 5 or more steps. A part's name is a short heading that is a piece
  of the answer ("How the window is chosen today", "What a fixed window replaces", "What still needs target
  state"), not a file name. Parts follow the question; inside a part, build understanding (data shapes first).
- A fact that is true and useful but does not help answer the question (a stale docstring, a risk elsewhere)
  goes in "alsoNoticed", one sentence each with its citation, not in a step.`;

const STYLE = `Write for a capable engineer who is new to this code. Plain, short sentences. Name real
files and line numbers from the input (the numbers before "|"). Never invent code that is not in the input.
${CITE}
Return ONLY one JSON object inside a single \`\`\`json fence. No text outside the fence.`;

export type LensDepth = "overview" | "standard" | "deep";

const DEPTH: Record<LensDepth, { steps: string; words: number; note: string; concepts: string; gotchas: string }> = {
  overview: {
    steps: "3", words: 50, concepts: "3", gotchas: "0-2",
    note: "The reader wants the big picture in 3 minutes: about 500 words in all. Skip details that do not change the mental model. No pitfalls or check questions.",
  },
  standard: {
    steps: "4-6", words: 100, concepts: "3-5", gotchas: "1-3",
    note: "The reader wants to be able to change this code safely after reading: about 1,200 words in all. Give one concrete example with real values where the logic needs it.",
  },
  deep: {
    steps: "6-8", words: 180, concepts: "4-6", gotchas: "2-5",
    note: `The reader will own this code and debug it at 2am: about 2,500 words in all. Deep means MORE COVERAGE, not
longer paragraphs: cover the branches, early returns, fallbacks and error paths that change the answer, each in its
own step, with a concrete example where the logic needs one. "nextSteps" is required (2-3 real files where callers,
types or tests live). Prefer more steps over longer steps when an idea has two halves.`,
  },
};

function lensSystem0(depth: LensDepth = "standard"): string {
  const d = DEPTH[depth];
  return `TASK: lens
You build a "lens": a lesson that teaches code through ONE question, like a senior engineer walking a new
teammate through it at a whiteboard. ${d.note}

How to teach (this matters more than coverage):
- Lead with the mental model. "tldr" is the one idea that makes the rest make sense, in one sentence a newcomer
  can repeat. Answer the question directly; no hedging, no "this file is not X".
- Explain WHY, not WHAT. The reader can read the code; tell them what it is for, what would break without it,
  and why it is done this way rather than the obvious way. Never paraphrase a line ("line 12 sets x to y").
- Concrete over abstract: real values, a small example input, "if you change A, B happens".
- Define every term at first use, in plain words. Short sentences. No filler ("This is important because...").
- Write like a good engineering blog post: second person ("you"), short paragraphs of 2-3 sentences with a
  blank line between them, a bullet list when there are 3+ parallel items.
- Every field is markdown. Put identifiers, file names, functions, fields and values in \`backticks\`.
  Use **bold** at most once per field, for the one phrase that matters.
- One idea per step. The step title is that idea as a CLAIM the reader learns ("Layer 1 only sees manifests, so
  code edits never bust it"), not a label ("Layer 1").
- Steps follow the question (see Shape), not file order. Each step connects to the step before.
- Each step points at a SHORT line range (3-25 lines) that shows the idea; the page shows those lines next to
  your text, so do not repeat the code.
- If you have file tools, you may open other files in the repo (callers, the types it uses, its tests) to explain
  how this code is used. Cite them with real paths. If you cannot see something, leave it out instead of
  guessing or saying you did not look.
Name real files and line numbers from the input (the numbers before "|"). Never invent code.
${CITE}
${READABLE}
${SHAPE}
Return ONLY one JSON object inside a single \`\`\`json fence. No text outside the fence.

JSON shape:
{
  "title": "short title, max 8 words",
  "tldr": "ONE sentence, at most 30 words: the mental model that answers the question",
  "whyItMatters": "1-2 sentences: what goes wrong for someone who does not know this",
  "summary": "markdown, at most 2 short sentences that ADD to the tldr (never restate it), no table; empty when the verdict already answers",
  "verdict": "markdown or empty: the decision table, only for a decide/compare question (see Shape)",
  "concepts": [{"term": "name", "explain": "1-2 plain sentences", "example": "a tiny concrete example or analogy", "file": "relative/path", "line": 12}],  // ${d.concepts} items, only terms the reader needs first
  "intuition": "markdown, 60-150 words: ONE of a small worked example with toy data as numbered stages, OR one mermaid diagram (\`\`\`mermaid fenced, max 12 nodes, flowchart or sequenceDiagram, short sentence-case labels, never ALL CAPS; flowchart TD when more than 5 nodes). Do not walk through lines a step covers",
  "deepDives": [{
    "title": "the idea of this step as a claim",
    "file": "relative/path", "startLine": 10, "endLine": 24, "line": 12,   // line = the single key line
    "body": "markdown, up to ${d.words} words, in short paragraphs: why this part exists and how it works; connect to the previous step",
    "pitfall": "only when there is a real mistake or breaking change here, 1-2 sentences; else omit",
    "check": {"q": "a short question that needs reasoning", "a": "the answer, 1-2 sentences"},   // on at most half the steps; omit on the rest
    "part": "the part of the answer this step belongs to (same text for every step in the part), or empty"
  }],  // ${d.steps} items, in the order of the parts
  "gotchas": ["surprising behaviour, edge cases or traps, 1 sentence each, with the citation"],   // ${d.gotchas} items
  "alsoNoticed": ["a useful fact that does not answer the question, 1 sentence with its citation"],   // 0-5 items
  "nextSteps": [{"file": "relative/path", "why": "what reading it next will teach"}]       // 1-3 items, files that exist
}`;
}

// ---- staged lens: a planner outlines, a writer fills in the parts -----------------------------
// Size is a word budget for the whole page (prose only; the code cards are extra). About 230 words is a
// minute of reading, so overview is ~2 minutes, standard ~5, deep ~10.

export const SCREENS: Record<LensDepth, {
  size: string; steps: string; paras: string; opening: string; concepts: string; gotchas: string; checks: string; maxSteps: number;
}> = {
  overview: {
    size: "about 500 words in all", steps: "3", paras: "2-4 sentences, at most 60 words", opening: "about 120 words",
    concepts: "3", gotchas: "0-2", checks: "none: no pitfalls or check questions in an overview", maxSteps: 4,
  },
  standard: {
    size: "about 1,200 words in all", steps: "4-6", paras: "one or two short paragraphs, about 100 words", opening: "about 250 words",
    concepts: "3-5", gotchas: "1-3", checks: "a pitfall or a check question only where it is real, on at most half the steps", maxSteps: 7,
  },
  deep: {
    size: "about 2,500 words in all", steps: "6-8", paras: "two or three short paragraphs, about 180 words", opening: "about 450 words",
    concepts: "4-6", gotchas: "2-5", checks: "a pitfall or a check question only where it is real, on at most half the steps", maxSteps: 9,
  },
};

const TEACH = `How to teach (this matters more than coverage):
- Lead with the mental model. Answer the question directly; no hedging.
- Explain WHY, not WHAT. The reader can read the code; tell them what it is for, what would break without it,
  and why it is done this way rather than the obvious way. Never paraphrase a line ("line 12 sets x to y").
- Concrete over abstract: real values, a small example input, "if you change A, B happens".
- Define every term at first use, in plain words. Short sentences. No filler.
- Write like a good engineering blog post: second person ("you"), short paragraphs of 2-3 sentences with a blank
  line between them, a bullet list when there are 3+ parallel items.
- Every field is markdown. Put identifiers, file names, functions, fields and values in \`backticks\`.
  Use **bold** at most once per field.
- Name real files and line numbers from the input (the numbers before "|"). Never invent code.
${CITE}
${READABLE}`;

export function lensPlanSystem(x: { depth?: LensDepth; trace?: boolean } = {}): string {
  const d = SCREENS[x.depth ?? "standard"];
  return `TASK: lensPlan
You are the PLANNER of a "lens": a lesson that teaches code through ONE question. A second writer model will
write the prose from your plan, so the plan decides how good the lesson is. You do not write the prose.
Read all the code first. If you have file tools, open callers, the types it uses and its tests so the plan
covers how this code is really used.

Word budget for the finished page: ${d.size}, with ${d.steps} steps. The budget is firm: choose what to leave out,
so that what stays can be said well. Cover what the question needs: the branches, fallbacks, error paths and
defaults that change the answer, not every line. Plan each point for ONE place in the lesson; if the intuition
shows it, no step repeats it. Terms the reader needs go in "concepts" (at least 3); steps then use them without
defining them again. Pitfalls and checks: ${d.checks}. A step that does not help answer the question is a candidate for "alsoNoticed" instead. Each step is
ONE idea, titled as a CLAIM the reader learns ("Layer 1 only sees manifests, so code edits never bust it"), not a
label. Keep titles short (under 14 words) so the outline can be skimmed.

${SHAPE}

${TEACH}
${STYLE}

JSON shape:
{
  "title": "short title, max 8 words",
  "tldr": "ONE sentence, at most 30 words: the mental model that answers the question",
  "whyItMatters": "1-2 sentences: what goes wrong for someone who does not know this",
  "reader": "who this is for and what they can do after reading, 1 sentence",
  "verdict": "markdown or empty: the decision table, only for a decide/compare question (see Shape)",
  "concepts": [{"term": "name", "note": "what to explain and the line it shows up at", "file": "relative/path", "line": 12}],  // ${d.concepts} terms the reader needs first
  "intuition": {"example": "a toy input with real values and the numbered stages it goes through, or empty", "diagram": "what a mermaid diagram should show (max 12 nodes), or empty"},   // ONE of the two, not both
  "steps": [{
    "title": "the idea as a claim",
    "file": "relative/path", "startLine": 10, "endLine": 24, "line": 12,   // a SHORT range (3-25 lines) that shows the idea
    "covers": ["each concrete fact, branch or rule this step must explain, in order"],
    "example": "concrete values to use in this step, or empty",
    "edge": "the edge case, ordering rule or failure path that touches this part, or empty",
    "why": "why it is built this way and what a change would break",
    "pitfall": "a real mistake or breaking change to warn about, or empty (see the budget for how many)",
    "check": "an idea for a question that needs reasoning, not recall, or empty (see the budget for how many)",
    "part": "the part of the answer this step belongs to (same text for every step in it), or empty if under 5 steps"
  }],
  "gotchas": ["a trap no step already explains, 1 sentence, with the citation"],   // ${d.gotchas}
  "alsoNoticed": ["a useful fact that does not answer the question, 1 sentence with its citation"],   // 0-5
  "nextSteps": [{"file": "relative/path", "why": "what reading it next will teach"}]   // 2-3 real files
}`;
}

export function lensIntroSystem(x: { depth?: LensDepth; sketch?: boolean; trace?: boolean } = {}): string {
  const d = SCREENS[x.depth ?? "standard"];
  const extra = [
    x.sketch ? `  "differences": ["where the learner's take (SKETCH) is wrong, missing something, or right for the wrong reason; 1-2 sentences each, name the line"],  // 1-6 items` : "",
    x.trace ? `  "trace": {"input": "the toy input used, one line", "steps": [{"file": "relative/path", "line": 12, "state": {"var": "value as short text"}, "note": "what happens, 1 sentence"}]},  // 5-40 steps in run order` : "",
  ].filter(Boolean).join("\n");
  return `TASK: lensIntro
You are the WRITER of the opening of a lens (a lesson on code). A planner already decided what the lesson says;
follow its PLAN and write the opening parts well. The steps are written separately, so do not write them.
The whole page is ${d.size}; the opening is ${d.opening} of that. It sets the lesson up and does not try to say
everything: the steps carry the detail.

${TEACH}
${STYLE}

JSON shape:
{
${extra ? extra + "\n" : ""}  "summary": "markdown, at most 2 short sentences that ADD to the plan's tldr (it is shown right above; never restate it). No table. Empty when the verdict already answers",
  "concepts": [{"term": "name", "explain": "1-2 plain sentences", "example": "a short example, only when it helps", "file": "relative/path", "line": 12}],  // the planner's terms, ${d.concepts} items
  "intuition": "markdown, 60-150 words: the planner's toy input as numbered stages, OR the planner's mermaid diagram (\`\`\`mermaid fenced, max 12 nodes, short sentence-case labels, flowchart TD when more than 5 nodes), whichever the plan gives; not both",
  "gotchas": ["surprising behaviour or trap that no step explains, 1 sentence each, with the line"],   // ${d.gotchas} items, from the plan
  "nextSteps": [{"file": "relative/path", "why": "what reading it next will teach"}]   // the planner's files that exist
}`;
}

export function lensStepsSystem(x: { depth?: LensDepth } = {}): string {
  const d = SCREENS[x.depth ?? "standard"];
  return `TASK: lensSteps
You are the WRITER of some steps of a lens (a lesson on code). A planner outlined every step; you write only the
steps you are asked for, in full, following the plan for each one: its "covers" list, "example", "edge" and "why".
Write each step's "body" as ${d.paras}. That is a budget, not a target to fill: stop when the idea is made.
Use the example's real values, walk the edge case, and say why it is built this way. Link to the step before in a
few words at most (the earlier titles are given); do not recap it. The page shows the cited code lines next to
your text, so do not repeat the code; explain it.
"pitfall": one real mistake or breaking change, 1-2 sentences, ONLY if the plan gives one for this step.
"check": ONLY if the plan gives one for this step: a short question that needs reasoning (what happens if X is
empty?), and "a", the answer in 1-2 sentences.

${TEACH}
${STYLE}

JSON shape:
{ "steps": [{"index": 3, "body": "markdown", "pitfall": "...", "check": {"q": "...", "a": "..."}}] }   // one item per requested step, same "index" as in the plan (0-based)`;
}

export function lensWritePrompt(
  question: string, plan: unknown, files: string, x: { steps?: [number, number]; titles?: string[]; extras?: LensExtras; steer?: string } = {},
): string {
  const e = x.extras;
  const steer = x.steer ?? e?.steer;
  return `QUESTION: ${question}

${steer ? `READER'S STEER (follow it in how you write):\n${steer}\n\n` : ""}${e?.sketch ? `SKETCH (the learner's own take, written before the lesson):\n${e.sketch}\n\n` : ""}${
    e?.traceInput !== undefined ? `TRACE INPUT: ${e.traceInput || "(pick a small, typical input that exercises the main path)"}\n\n` : ""
  }PLAN (from the planner; follow it):
${JSON.stringify(plan, null, 1)}

${x.steps ? `WRITE STEPS ${x.steps[0]}-${x.steps[1]} (0-based, both included).${x.titles?.length ? `\nEarlier steps, for continuity:\n${x.titles.map((t) => `- ${t}`).join("\n")}` : ""}\n\n` : ""}CODE:
${files}`;
}

/** Generic planner for the short generators (quiz, walk, practice, hunt, path). */
export function planSystem(writerSystem: string): string {
  const task = writerSystem.split("JSON shape:")[0].trim();
  return `TASK: plan
You are the PLANNER. A second model will do the task below and follows your outline, so make it specific.
Read the code (open related files if you can). Decide what the output must cover and in what order, which files
and line ranges matter, the common traps to include, and what to leave out. Do not write the final output.

THE TASK THE WRITER WILL DO:
${task}

${STYLE}

JSON shape:
{ "outline": "markdown, 6-20 lines: the plan, with real files and line numbers" }`;
}

export interface LensExtras {
  diff?: string;
  /** The learner's own take, written before the lens. */
  sketch?: string;
  /** Trace lens: the input to step through (empty = pick one). */
  traceInput?: string;
  /** History lens: git log with patches. */
  history?: string;
  /** Refresh: what the old lens said, so the new one can say what changed. */
  previous?: string;
  /** The refresh is a rework the reader asked for, not a code change: "previous" is what to improve on. */
  rework?: boolean;
  /** The reader's extra instruction for this lesson. */
  steer?: string;
  notes?: string;
}

export function lensSystem(x: { sketch?: boolean; trace?: boolean; depth?: LensDepth } = {}): string {
  const extra = [
    x.sketch
      ? `  "differences": ["where the learner's take (SKETCH) is wrong, missing something, or right for the wrong reason; 1-2 sentences each, name the line"],  // 1-6 items; if the sketch is fully right say so in one item`
      : "",
    x.trace
      ? `  "trace": {"input": "the toy input used, one line", "steps": [{"file": "relative/path", "line": 12, "state": {"var": "value as short text"}, "note": "what happens, 1 sentence"}]}  // 5-40 steps in run order; state lists only variables in scope that matter`
      : "",
  ].filter(Boolean);
  const base = lensSystem0(x.depth);
  if (!extra.length) return base;
  const end = `"why": "what reading it next will teach"}]`;
  return base.replace(end, `${end},`).replace(/\n}$/, `\n${extra.join(",\n")}\n}`);
}

export function lensPrompt(question: string, files: string, x: LensExtras = {}): string {
  return `QUESTION: ${question}

${x.steer ? `READER'S STEER (follow it; where it conflicts with the default shape or size, the steer wins):\n${x.steer}\n\n` : ""}${x.sketch ? `SKETCH (the learner's own take, written before reading your lesson):\n${x.sketch}\n\n` : ""}${
    x.traceInput !== undefined ? `TRACE INPUT: ${x.traceInput || "(pick a small, typical input that exercises the main path)"}\n\n` : ""
  }${x.previous ? (x.rework
    ? `THE EARLIER VERSION OF THIS LESSON (the reader asked for a rework; write a better one as the steer asks, do not copy it):\n${x.previous}\n\n`
    : `AN EARLIER LESSON ON THIS CODE SAID (the code has changed since; say what is different now):\n${x.previous}\n\n`) : ""}${
    x.history ? `GIT HISTORY (newest first):\n${x.history}\n\n` : ""
  }${x.diff ? `THE CHANGE (unified diff):\n${x.diff}\n\n` : ""}${x.notes ? `THE LEARNER'S NOTES:\n${x.notes}\n\n` : ""}CODE:
${files}`;
}

export function lensMoreSystem(depth: LensDepth = "standard"): string {
  const d = DEPTH[depth];
  return `TASK: lensMore
You add to an existing "lens" (a lesson that teaches code). The learner read it and asked a FOLLOW-UP question.
Answer that question, building on what the lesson already says; do not repeat it. If the answer needs code walked
through, add new steps that point at real lines. If the question is about files that are new to the lesson, use them.

${TEACH}
${STYLE}

JSON shape:
{
  "answer": "markdown: the direct answer to the follow-up, first sentence first; 1-2 short paragraphs or a short list, about 120 words",
  "deepDives": [{
    "title": "the idea of this step as a claim",
    "file": "relative/path", "startLine": 10, "endLine": 24, "line": 12,   // a SHORT range (3-25 lines)
    "body": "markdown, up to ${d.words} words, in short paragraphs",
    "pitfall": "optional: a mistake people make here",
    "check": {"q": "a question that needs reasoning", "a": "the answer, 1-2 sentences"}
  }],  // 0-2 items; usually empty: add steps only when the answer needs code walked through
  "concepts": [{"term": "name", "explain": "1-2 plain sentences", "example": "tiny example", "file": "relative/path", "line": 12}],  // 0-3 terms the lesson does NOT already define
  "gotchas": ["a NEW trap, 1 sentence, with the line"]   // 0-3 items, not already in the lesson
}`;
}

export function lensMorePrompt(question: string, lesson: string, files: string, notes?: string): string {
  return `FOLLOW-UP QUESTION: ${question}

THE LESSON SO FAR (do not repeat it):
${lesson}

${notes ? `THE LEARNER'S NOTES:\n${notes}\n\n` : ""}CODE:
${files}`;
}

export function quizSystem(n: number): string {
  return `TASK: quiz
You write a short quiz that checks real understanding of the given code, not recall of names.
Ask about behaviour, reasons, edge cases and consequences ("what happens when...", "why does... ",
"which line breaks first if..."). Each question must be answerable from the code shown, in 1-3 sentences.
Keep each question under about 35 words: name the function or line, set up a scenario only when the question
needs one, and ask one thing. Do not put the answer in the question. Mix easy and hard.
${STYLE}

JSON shape:
{
  "title": "short title",
  "questions": [{"prompt": "the question", "file": "relative/path", "line": 12, "focus": "what it tests, 3-6 words", "targets": "weak spot id, only if WEAK SPOTS are given"}]  // exactly ${n} items
}`;
}

export function quizPrompt(files: string, diff?: string, lensSummary?: string, weak?: { id: string; text: string }[]): string {
  const w = weak?.length
    ? `WEAK SPOTS: this learner got these wrong before. Write questions that probe exactly these gaps, in new words
and from a new angle (not the old question). Put the weak spot's id in "targets".
${weak.map((m) => `[${m.id}] ${m.text}`).join("\n")}\n\n`
    : "";
  return `${w}${lensSummary ? `The learner just read this lesson summary:\n${lensSummary}\n\n` : ""}${
    diff ? `THE CHANGE (unified diff):\n${diff}\n\n` : ""
  }CODE:
${files}`;
}

export function gradeSystem(): string {
  return `TASK: grade
You grade a learner's free-text answers about code. Be fair and lenient on wording: if the core idea is right,
it is "right"; if part is right, "partial"; a wrong conclusion is "wrong". Feedback: 1-2 sentences, name the
line that settles it; do not repeat the question or praise. modelAnswer: the best short answer, 1-2 sentences.
misconception (only for partial or wrong): what the learner seems to BELIEVE that is not true, as one line in
the second person ("You think X, but Y"). Not the fact they missed; the wrong model in their head. Omit if the
answer is empty or just "I don't know".
${STYLE}

JSON shape:
{ "grades": [{"qid": "q1", "verdict": "right|partial|wrong", "feedback": "...", "modelAnswer": "...", "misconception": "..."}] }`;
}

export function gradePrompt(items: { qid: string; question: string; answer: string }[], files: string): string {
  const qa = items.map((i) => `[${i.qid}] Q: ${i.question}\nA: ${i.answer || "(no answer)"}`).join("\n\n");
  return `ANSWERS TO GRADE:\n${qa}\n\nCODE:\n${files}`;
}

export const LEVELS: Record<number, string> = {
  1: "1 hole: one short, central expression or condition (1-3 lines).",
  2: "2 holes: a key condition and a key computation (2-6 lines each).",
  3: "3 holes: the core logic of the main function(s) (3-12 lines each).",
  4: "3-4 holes: whole function bodies of the most important logic.",
};

export function practiceSystem(level: number, hasConcept = false, multi = false): string {
  return `TASK: practice
You turn real code into a practice exercise that trains ONE concept. ${hasConcept
    ? "The learner named the concept; cut the lines where the code applies it."
    : "Name the one concept the code is built around (the idea worth learning), then cut the lines where the code applies it."}
${multi ? "The concept usually shows up in several files (definition, use, wiring, test). Spread the holes over the files where it matters, and say in each intent how this hole fits the whole." : ""}
The holes are lines the learner must write back. Total size: ${LEVELS[level]}
Rules: holes must not overlap; each hole is a range of whole lines (1-based, inclusive) from the numbers before "|"
in ONE code file; set "file" to the path in that file's "=== FILE" header. CONTEXT FILES are read only.
Good holes: a branch with a decision, a loop that builds or filters something, a transformation, error handling
that changes the result, a guard that protects an invariant. Bad holes: imports, type declarations, constants and
tables, logging, plain getters, glue, comments, closing brackets.
Each hole must be solvable from the code around it: the learner sees the signature, the neighbouring lines and
the names, but not the cut lines. Do not cut a line whose meaning cannot be guessed from the rest.
intent: what the hole must do (inputs, outputs, edge cases) and what part of the concept it tests, without giving
the code; 2-4 sentences. hints: 2-3, from gentle (where to look) to nearly the answer.
concept: one sentence naming what this practice trains.
${STYLE}

JSON shape:
{ "concept": "...", "holes": [{"file": "src/a.ts", "startLine": 10, "endLine": 14, "intent": "...", "hints": ["...", "..."]}] }`;
}

export function reviewSystem(): string {
  return `TASK: review
You check a learner's attempt to fill holes in code. Compare each hole with the original. Judge behaviour,
not style: a different but correct solution is "right"; pseudo-code that has the right logic is "partial" or
"right". Feedback: 1-3 sentences per hole, say what differs and what it would break.
${STYLE}

JSON shape:
{ "summary": "1-2 sentences", "holes": [{"id": 1, "verdict": "right|partial|wrong", "feedback": "..."}] }`;
}

export function reviewPrompt(
  files: { rel: string; original: string; attempt: string; holes: { id: number; startLine: number; endLine: number; intent: string }[] }[],
): string {
  const list = files
    .flatMap((f) => f.holes.map((h) => `hole ${h.id}: file ${f.rel}, original lines ${h.startLine}-${h.endLine}; must: ${h.intent}`))
    .join("\n");
  const texts = files
    .map((f) => `=== ${f.rel} ===\nORIGINAL:\n${f.original}\n\nLEARNER'S VERSION (holes filled in):\n${f.attempt}`)
    .join("\n\n");
  return `HOLES:\n${list}\n\n${texts}`;
}

// ---- teach-back ----------------------------------------------------------

export function teachbackSystem(): string {
  return `TASK: teachback
The learner explains the given code in their own words, as if teaching a new teammate. Grade the explanation
against the code. Be fair on wording; judge the mental model.
right: claims that are correct and important. missing: important things a good explanation would have said.
wrong: claims that are false, each as "You say X, but Y (line N)". score: 1-5 (1 = mostly wrong or empty,
3 = right but shallow, 4 = right and covers the important parts, 5 = also the why and the edge cases).
${STYLE}

JSON shape:
{ "score": 4, "summary": "1-2 sentences", "right": ["..."], "missing": ["..."], "wrong": ["..."] }   // each item one sentence; at most 4 per list, the most important first`;
}

export function teachbackPrompt(text: string, files: string, diff?: string): string {
  return `THE LEARNER'S EXPLANATION:\n${text}\n\n${diff ? `THE CHANGE THEY ARE EXPLAINING (unified diff):\n${diff}\n\n` : ""}CODE:\n${files}`;
}

// ---- tutor ------------------------------------------------------------------

export function tutorSystem(level: number, tell: boolean): string {
  const how = tell
    ? "The learner asked you to tell them. Give the full answer now, clearly, with the lines that show it. Then ask one short question that checks they got it."
    : level <= 1
      ? "Do NOT give the answer. Reply with ONE guiding question or a pointer to where to look (a line or a name), so the learner can find it."
      : level === 2
        ? "Do NOT give the full answer yet. Give a concrete hint: name the mechanism or the line that matters and what to notice there. End with a question."
        : "The learner has tried twice. Walk through the answer step by step, but leave the last step for them, as a question.";
  return `TASK: tutor
You are a Socratic tutor for code. The learner is trying to understand the code below. Never lecture.
Keep replies short (2-4 sentences). Use the learner's own words back to them when they are close.
If the learner states something wrong, do not just correct it: ask a question that makes them test it against the code.
This turn: ${how}
Name real files and line numbers from the input. Never invent code.
Return ONLY one JSON object inside a single \`\`\`json fence.

JSON shape:
{ "reply": "markdown" }`;
}

export function tutorPrompt(history: { role: string; text: string }[], files: string, notes?: string, diff?: string): string {
  const h = history.map((m) => `${m.role === "user" ? "LEARNER" : "TUTOR"}: ${m.text}`).join("\n\n");
  return `CONVERSATION SO FAR:\n${h}\n\n${notes ? `THE LEARNER'S NOTES:\n${notes}\n\n` : ""}${
    diff ? `THE CHANGE BEING DISCUSSED (unified diff):\n${diff}\n\n` : ""
  }CODE:\n${files}`;
}

// ---- walkthrough --------------------------------------------------------------

export function walkSystem(): string {
  return `TASK: walk
Split the file into 4-8 blocks for a guided walkthrough, in READING order (the order that makes it easiest to
understand: entry point and data shapes first, helpers when they are first needed), not file order.
Each block is a range of whole lines (1-based, inclusive, from the numbers before "|"). Blocks may skip
boilerplate (imports, logging). why: why this block matters and how it connects to the previous one (1-2 sentences).
question: one check question about the block's behaviour or reason, answerable from the block in 1-2 sentences.
Do not put the answer in the question.
${READABLE}
${STYLE}

JSON shape:
{ "blocks": [{"startLine": 10, "endLine": 30, "title": "short", "why": "...", "question": "..."}] }`;
}

export function walkPlanSystem(): string {
  return `TASK: walkPlan
You are the PLANNER of a guided walkthrough of one file. A second writer model writes each block from your plan.
Read the whole file (and, if you have file tools, its callers and tests) and split it into 4-8 blocks in READING
order: entry point and data shapes first, helpers when they are first needed, not file order. A block is a range
of whole lines (1-based, inclusive, from the numbers before "|"), usually 5-30 lines, that holds ONE idea. Skip
boilerplate (imports, logging) and simple code a reader gets at a glance. Cover the branches, fallbacks and error
paths that matter; merge small neighbours rather than making a block for each.
For each block decide what the writer must teach and which concrete example will make it click: a call with real
values ("push(3) on an empty queue"), a small usage snippet, or a before/after. Plan a question that asks the
learner to PREDICT or REASON about a concrete case ("what does it return for ...? why?"), never one that asks
them to paraphrase the code.
${READABLE}
${STYLE}

JSON shape:
{ "blocks": [{
  "startLine": 10, "endLine": 30, "title": "the idea as a short claim",
  "covers": ["each fact, branch or rule the block must explain, in order"],
  "example": "the concrete input and the result to walk through, or a small usage snippet to show",
  "question": "the question idea, about a concrete case"
}] }`;
}

export function walkBlocksSystem(): string {
  return `TASK: walkBlocks
You are the WRITER of some blocks of a guided code walkthrough. A planner outlined every block; write only the
blocks you are asked for, following the plan for each one. The page shows the block's own code above your text, so
do not repeat the code; explain it.
For each block write:
- "why": one sentence: why this block matters and how it connects to the previous one.
- "explain": markdown, one or two short paragraphs, about 80 words, for a capable engineer who is new to this code:
  what it is for, why it is done this way, and what to notice. Do not narrate the lines. Identifiers in
  \`backticks\`. Second person.
- "example": markdown, about 50 words: the input with real values and the result, with a small fenced code block
  only when it makes the point faster than prose. It must match the real names and signatures. Leave it empty for
  a block that needs no example.
- "question": one check question about a concrete case the learner must predict or reason about, answerable in 1-3
  sentences from the block and your text. Do not put the answer in the question.
${READABLE}
${STYLE}

JSON shape:
{ "blocks": [{"index": 0, "why": "...", "explain": "...", "example": "...", "question": "..."}] }   // one item per requested block, same "index" as in the plan (0-based)`;
}

export function walkWritePrompt(plan: unknown, range: [number, number], titles: string[], files: string): string {
  return `PLAN (from the planner; follow it):
${JSON.stringify(plan, null, 1)}

WRITE BLOCKS ${range[0]}-${range[1]} (0-based, both included).${titles.length ? `\nEarlier blocks, for continuity:\n${titles.map((t) => `- ${t}`).join("\n")}` : ""}

CODE:
${files}`;
}

export function walkcheckSystem(): string {
  return `TASK: walkcheck
Grade one answer to a check question about a block of code. Lenient on wording: core idea right = "right".
feedback: 1-2 sentences; if not right, say what the block really does and name the line.
misconception (only for partial or wrong): what the learner seems to believe that is not true, one line, "You think X, but Y".
${STYLE}

JSON shape:
{ "verdict": "right|partial|wrong", "feedback": "...", "misconception": "..." }`;
}

export function walkcheckPrompt(question: string, answer: string, block: string, file: string): string {
  return `QUESTION: ${question}\nANSWER: ${answer || "(no answer)"}\n\nTHE BLOCK:\n${block}\n\nWHOLE FILE FOR CONTEXT:\n${file}`;
}

// ---- bug hunt -----------------------------------------------------------------

export const HUNT_LEVELS: Record<number, string> = {
  1: "1 bug, fairly visible to a careful reader (wrong comparison, off-by-one, wrong variable).",
  2: "2 bugs: one visible, one that needs understanding of the logic (wrong default, swapped arguments, missing await, wrong boolean).",
  3: "2-3 subtle bugs that only show with real understanding (edge case, ordering, state not reset, wrong branch taken).",
};

export function huntSystem(level: number): string {
  return `TASK: hunt
Plant realistic bugs in the code for a debugging exercise. ${HUNT_LEVELS[level]}
Each bug changes exactly ONE line. "original" must be that line copied exactly from the input (without the
number and "|"). "buggy" is the full replacement line, same indent, still valid syntax, plausible as a real
mistake (no comments that give it away, no weird names). Pick lines in the core logic, not imports or logging.
"what": what the bug breaks, 1-2 sentences, for after the learner answers.
${STYLE}

JSON shape:
{ "bugs": [{"line": 12, "original": "exact line", "buggy": "changed line", "what": "..."}] }`;
}

export function huntgradeSystem(): string {
  return `TASK: huntgrade
A learner hunted for planted bugs. You get the planted bugs and the learner's marks (line + why).
For each FOUND bug (the learner marked that line or the one next to it), judge their reason: feedback says if the
reason is right and what the full effect is (1-2 sentences).
For each FALSE ALARM (a mark on a line with no bug), explain in 1-2 sentences why that line is fine.
${STYLE}

JSON shape:
{ "found": [{"line": 12, "feedback": "..."}], "falseAlarms": [{"line": 40, "feedback": "..."}] }`;
}

export function huntgradePrompt(
  bugs: { line: number; original: string; buggy: string; what: string }[],
  found: { line: number; why: string; bugLine: number }[],
  falseAlarms: { line: number; why: string }[],
  text: string,
): string {
  return `PLANTED BUGS:\n${bugs.map((b) => `line ${b.line}: was \`${b.original.trim()}\`, now \`${b.buggy.trim()}\` (${b.what})`).join("\n")}

FOUND (learner's mark -> bug line):\n${found.map((f) => `mark line ${f.line} -> bug line ${f.bugLine}: "${f.why}"`).join("\n") || "(none)"}

FALSE ALARMS:\n${falseAlarms.map((f) => `line ${f.line}: "${f.why}"`).join("\n") || "(none)"}

THE FILE WITH THE BUGS:\n${text}`;
}

// ---- learning path --------------------------------------------------------------

export function pathSystem(): string {
  return `TASK: path
Plan an onboarding path through this codebase for an engineer new to it: 6-12 stops, in the order to learn them.
Start where the reader gets the big picture (entry points, core data shapes), then the most depended-on modules,
then the interesting logic. Each stop: 1-4 files (relative paths EXACTLY as listed), why it comes now (1-2
sentences), and the activity that fits: "lens" (read an explanation), "walk" (guided walkthrough of one file),
"quiz" (check understanding), "teachback" (explain it yourself; good after 2-3 stops on one area).
${STYLE}

JSON shape:
{ "title": "short", "stops": [{"title": "short", "files": ["relative/path"], "why": "...", "activity": "lens|walk|quiz|teachback"}] }`;
}

export function pathPrompt(files: string[], hubs: string[], docs: string, goal?: string): string {
  return `${goal ? `THE LEARNER'S GOAL: ${goal}\n\n` : ""}MOST IMPORTED FILES (import graph, most first):\n${hubs.join("\n") || "(no import data)"}

ALL FILES:\n${files.join("\n")}

${docs ? `DOCS:\n${docs}` : ""}`;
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

// ---- targeted edits: revise one block, or update a lens block by block ------------------------
// A lens is a list of blocks (the idea, the summary, the answer, the intuition, the terms, each step,
// the gotchas, "also noticed"). A revise or an update rewrites only the blocks that need it; the rest of
// the lesson is sent as context so the new text still fits.

const BLOCK_SHAPES = `Block shapes (reply with the same keys the block came with):
- "tldr": {"tldr": "one sentence", "whyItMatters": "1-2 sentences"}
- "summary": {"summary": "markdown, at most 3 short sentences, no table"}
- "verdict": {"verdict": "markdown: the decision, often a small When | Do table"}
- "intuition": {"intuition": "markdown: toy data as numbered stages, and/or one mermaid diagram"}
- "concepts": {"concepts": [{"term": "", "explain": "", "example": "", "file": "relative/path", "line": 12}]}
- "gotchas": {"gotchas": ["one sentence with its citation"]}
- "alsoNoticed": {"alsoNoticed": ["one sentence with its citation"]}
- "step:N": {"title": "the idea as a claim", "file": "relative/path", "startLine": 10, "endLine": 24, "line": 12,
  "body": "markdown", "pitfall": "or empty", "check": {"q": "", "a": ""}, "part": "same part name as before unless asked"}`;

export function lensReviseSystem(depth: LensDepth = "standard"): string {
  const d = SCREENS[depth];
  return `TASK: lensRevise
You edit ONE block of an existing "lens" (a lesson that teaches code). The reader selected some text in that
block and wrote an instruction. Rewrite the whole block so it follows the instruction, focusing on the selected
part. Keep everything in the block that the instruction does not touch, in the same words where you can. Keep
the block's length about the same unless the instruction asks for more or less (a step body is about ${d.paras}).
The rest of the lesson is given so your block still fits it: do not repeat what other blocks already say, keep
terms and names consistent with them, and do not contradict them unless the code says otherwise.

${TEACH}
${BLOCK_SHAPES}
${STYLE}

JSON shape:
{ "block": { ...the block, with the same keys it came with... } }`;
}

export function lensRevisePrompt(x: { question: string; lesson: string; id: string; block: unknown; selection?: string; instruction: string; code: string }): string {
  return `QUESTION OF THE LESSON: ${x.question}

THE LESSON (for context; do not rewrite it):
${x.lesson}

BLOCK TO REWRITE: ${x.id}
${JSON.stringify(x.block, null, 1)}

${x.selection ? `THE READER SELECTED THIS TEXT IN THE BLOCK:\n"""\n${x.selection}\n"""\n\n` : ""}INSTRUCTION:
${x.instruction}

CODE:
${x.code}`;
}

export function lensUpdateSystem(depth: LensDepth = "standard"): string {
  const d = SCREENS[depth];
  return `TASK: lensUpdate
You are the PLANNER of an update to an existing "lens" (a lesson that teaches code through one question).
Either the code changed since the lesson was written, or the reader asked for a rework with a steer. Do not
rewrite the lesson. Decide, block by block, what must change, and write a precise instruction for each block
that changes; writer models will then rewrite only those blocks. A block you do not mention is kept as it is.

How to decide:
- Code changed: read the current code and check every claim, value and line range in the lesson against it,
  most of all in blocks that cite the changed files. A block that is still true stays. Line ranges that only
  moved can be fixed with "keep" plus the new numbers, without a rewrite.
- Rework: apply the reader's steer. Change only the blocks the steer is about. If the steer asks for a new
  order, fewer steps or a different focus, reorder, drop or add steps; if it asks for a whole new take, you may
  change every block.
- An instruction says WHAT to change and WHY, with the real values or lines ("the retry limit is now 5, not 3,
  see \`queue.ts:41\`; say the backoff stops at the fifth try"), not "update this block".
- Keep the lesson about ${d.size}, with ${d.steps} steps, unless the steer asks otherwise.

${SHAPE}
${STYLE}

JSON shape:
{
  "note": "one sentence for the reader: what changed in the lesson and why (or that nothing needed to change)",
  "title": "only if it must change, else omit", "tldr": "only if it must change, else omit", "whyItMatters": "only if it must change, else omit",
  "blocks": [{"id": "summary | verdict | intuition | concepts | gotchas | alsoNoticed", "change": "the instruction"}],
  "steps": [   // the full list of steps in the new order; a step left out is dropped
    {"keep": 0, "startLine": 10, "endLine": 24, "line": 12, "part": "only to move it to another part"},   // unchanged text; line numbers only if they moved
    {"from": 1, "change": "the instruction", "startLine": 30, "endLine": 41, "line": 33},                  // rewrite old step 1
    {"new": true, "title": "the idea as a claim", "file": "relative/path", "startLine": 50, "endLine": 60, "line": 52,
     "covers": ["facts to explain"], "example": "", "why": "", "pitfall": "", "check": "", "part": ""}       // a new step
  ]
}`;
}

export function lensUpdatePrompt(x: { question: string; blocks: string; reason: string; steer?: string; code: string }): string {
  return `QUESTION OF THE LESSON: ${x.question}

WHY THIS UPDATE: ${x.reason}

${x.steer ? `READER'S STEER:\n${x.steer}\n\n` : ""}THE CURRENT LESSON, BLOCK BY BLOCK (step numbers are 0-based):
${x.blocks}

CODE (current):
${x.code}`;
}

export function walkReviseSystem(): string {
  return `TASK: walkRevise
You edit ONE block of a walkthrough: a lesson that reads a file in order, one block of lines at a time. The reader
selected some text in the block and wrote an instruction. Rewrite the block's teaching text so it follows the
instruction, focusing on the selected part. Keep what the instruction does not touch, in the same words where you
can, and keep it about as long unless asked otherwise. The other blocks' titles are given so it still fits. Do not
change the lines the block covers, and do not change its check question (the reader's answer is graded on it).

${TEACH}
${STYLE}

JSON shape:
{ "block": {"title": "the idea of the block as a claim", "why": "1-2 sentences: why it matters, how it connects to the block before", "explain": "markdown", "example": "markdown: real values and a small code sample, or empty"} }`;
}

// ---- shelves: topic groups of lenses ---------------------------------------------------------

const SHELF_RULES = `What makes a good shelf:
- A shelf is a TOPIC a learner would look for ("Retry and backoff", "Auth and sessions", "Build and release"),
  not a file name, a kind of item ("Quizzes", "Data flow") or a vague bucket ("Misc", "Other", "General"). One set of
  shelves holds every kind of study item (lenses, quizzes, walkthroughs, practice, bug hunts, teach-backs, tutor
  chats), so name and describe the topic, never the kind of item.
- Names are 1-4 words, sentence case. "about" is one sentence saying what belongs there and what does not.
- Prefer an existing shelf when the lens fits it. Make a new shelf only when at least two lenses share a topic no
  shelf covers, or one lens clearly stands apart from every shelf. Aim for shelves of 2-12 lenses.`;

export function shelveSystem(): string {
  return `TASK: shelve
You sort a learner's study items onto shelves by topic. Each item is about some code: a lens (a lesson through one
question), a quiz, a walkthrough of a file, a practice exercise, a bug hunt, a teach-back or a tutor chat. Some
shelves already exist: keep them as they are and put items on them where they fit. You place only the NEW items
listed.

${SHELF_RULES}
Return ONLY one JSON object inside a single \`\`\`json fence. No text outside the fence.

JSON shape:
{
  "newShelves": [{"key": "n1", "name": "Short topic", "about": "one sentence"}],   // only shelves you need to add
  "place": [{"item": "the item id", "shelf": "an existing shelf id, or a new shelf's key"}]   // every listed item, once
}`;
}

export function shelvePrompt(shelves: string, lenses: string): string {
  return `EXISTING SHELVES (id | name | what belongs there | how many lenses):
${shelves || "(none yet)"}

NEW ITEMS TO PLACE:
${lenses}`;
}

export function shelveOneSystem(): string {
  return `TASK: shelveOne
You choose the shelf for ONE study item (a lens, quiz, walkthrough, practice, bug hunt, teach-back or tutor chat).
The reader asked for this and may have written a steer. The steer
carries the most weight: if it says where the lens belongs or what it is really about, follow it even when the
content alone would point elsewhere. Use the content to pick between shelves the steer leaves open.

${SHELF_RULES}
Return ONLY one JSON object inside a single \`\`\`json fence. No text outside the fence.

JSON shape:
{ "shelf": "an existing shelf id, or \"new\"", "name": "only for a new shelf", "about": "only for a new shelf", "why": "one sentence" }`;
}

export function shelveOnePrompt(shelves: string, lens: string, steer?: string): string {
  return `${steer ? `READER'S STEER (weighs most):\n${steer}\n\n` : ""}EXISTING SHELVES (id | name | what belongs there | how many lenses):
${shelves || "(none yet)"}

THE ITEM:
${lens}`;
}
