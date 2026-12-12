import type { GuideDepth, LensKind } from "./types.js";

/**
 * The prose of every model task, and the user-prompt builders. The reply shape is not written here:
 * each task's schema in tasks.ts adds it (see model.ts).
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
path as the input gives it. Name the file in every citation, also when it is the step's own file or the file you
cited a sentence ago: never a bare \`:12\` or "line 12". Never cite a line you did not see.`;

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
- Cite as you go: every paragraph that talks about specific code names the lines it means, with the file each
  time (\`path/file.ts:12-20\`), so the reader can click through. Usually one or two citations per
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
${CITE}`;

export type { LensDepth } from "./limits.js";
import { LENS_LIMITS as LIM, rangeText as R, totalText, type LensDepth } from "./limits.js";

export const DEPTH: Record<LensDepth, { steps: string; words: number; note: string; concepts: string; gotchas: string }> = {
  overview: {
    steps: R(LIM.overview.steps), words: LIM.overview.words, concepts: R(LIM.overview.concepts), gotchas: R(LIM.overview.gotchas),
    note: `The reader wants the big picture in 3 minutes: ${totalText("overview")}. Skip details that do not change the mental model. No pitfalls or check questions.`,
  },
  standard: {
    steps: R(LIM.standard.steps), words: LIM.standard.words, concepts: R(LIM.standard.concepts), gotchas: R(LIM.standard.gotchas),
    note: `The reader wants to be able to change this code safely after reading: ${totalText("standard")}. Give one concrete example with real values where the logic needs it.`,
  },
  deep: {
    steps: R(LIM.deep.steps), words: LIM.deep.words, concepts: R(LIM.deep.concepts), gotchas: R(LIM.deep.gotchas),
    note: `The reader will own this code and debug it at 2am: ${totalText("deep")}. Deep means MORE COVERAGE, not
longer paragraphs: cover the branches, early returns, fallbacks and error paths that change the answer, each in its
own step, with a concrete example where the logic needs one. "nextSteps" is required (2-3 real files where callers,
types or tests live). Prefer more steps over longer steps when an idea has two halves.`,
  },
};

export function lensSystem(depth: LensDepth = "standard"): string {
  const d = DEPTH[depth];
  return `You build a "lens": a lesson that teaches code through ONE question, like a senior engineer walking a new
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
${SHAPE}`;
}

// ---- staged lens: a planner outlines, a writer fills in the parts -----------------------------
// Size is a word budget for the whole page (prose only; the code cards are extra). About 230 words is a
// minute of reading, so overview is ~2 minutes, standard ~5, deep ~10.

export const SCREENS: Record<LensDepth, {
  size: string; steps: string; paras: string; opening: string; concepts: string; gotchas: string; checks: string; maxSteps: number;
}> = {
  overview: {
    size: totalText("overview"), steps: R(LIM.overview.steps), paras: "2-4 sentences, at most 60 words", opening: "about 120 words",
    concepts: R(LIM.overview.concepts), gotchas: R(LIM.overview.gotchas), checks: "none: no pitfalls or check questions in an overview", maxSteps: LIM.overview.maxSteps,
  },
  standard: {
    size: totalText("standard"), steps: R(LIM.standard.steps), paras: "one or two short paragraphs, about 100 words", opening: "about 250 words",
    concepts: R(LIM.standard.concepts), gotchas: R(LIM.standard.gotchas), checks: "a pitfall or a check question only where it is real, on at most half the steps", maxSteps: LIM.standard.maxSteps,
  },
  deep: {
    size: totalText("deep"), steps: R(LIM.deep.steps), paras: "two or three short paragraphs, about 180 words", opening: "about 450 words",
    concepts: R(LIM.deep.concepts), gotchas: R(LIM.deep.gotchas), checks: "a pitfall or a check question only where it is real, on at most half the steps", maxSteps: LIM.deep.maxSteps,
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
  return `You are the PLANNER of a "lens": a lesson that teaches code through ONE question. A second writer model will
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
${STYLE}`;
}

export function lensIntroSystem(x: { depth?: LensDepth } = {}): string {
  const d = SCREENS[x.depth ?? "standard"];
  return `You are the WRITER of the opening of a lens (a lesson on code). A planner already decided what the lesson says;
follow its PLAN and write the opening parts well. The steps are written separately, so do not write them.
The whole page is ${d.size}; the opening is ${d.opening} of that. It sets the lesson up and does not try to say
everything: the steps carry the detail.

${TEACH}
${STYLE}`;
}

export function lensStepsSystem(x: { depth?: LensDepth } = {}): string {
  const d = SCREENS[x.depth ?? "standard"];
  return `You are the WRITER of some steps of a lens (a lesson on code). A planner outlined every step; you write only the
steps you are asked for, in full, following the plan for each one: its "covers" list, "example", "edge" and "why".
Write each step's "body" as ${d.paras}. That is a budget, not a target to fill: stop when the idea is made.
Use the example's real values, walk the edge case, and say why it is built this way. Link to the step before in a
few words at most (the earlier titles are given); do not recap it. The page shows the cited code lines next to
your text, so do not repeat the code; explain it.
"pitfall": one real mistake or breaking change, 1-2 sentences, ONLY if the plan gives one for this step.
"check": ONLY if the plan gives one for this step: a short question that needs reasoning (what happens if X is
empty?), and "a", the answer in 1-2 sentences.

${TEACH}
${STYLE}`;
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
export function planSystem(writerInstructions: string): string {
  return `You are the PLANNER. A second model will do the task below and follows your outline, so make it specific.
Read the code (open related files if you can). Decide what the output must cover and in what order, which files
and line ranges matter, the common traps to include, and what to leave out. Do not write the final output.

THE TASK THE WRITER WILL DO:
${writerInstructions.trim()}

${STYLE}`;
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
  /** The reading guide this lens is made from: its brief and note titles. */
  guide?: string;
}


export function lensPrompt(question: string, files: string, x: LensExtras = {}): string {
  return `QUESTION: ${question}

${x.steer ? `READER'S STEER (follow it; where it conflicts with the default shape or size, the steer wins):\n${x.steer}\n\n` : ""}${x.sketch ? `SKETCH (the learner's own take, written before reading your lesson):\n${x.sketch}\n\n` : ""}${
    x.traceInput !== undefined ? `TRACE INPUT: ${x.traceInput || "(pick a small, typical input that exercises the main path)"}\n\n` : ""
  }${x.previous ? (x.rework
    ? `THE EARLIER VERSION OF THIS LESSON (the reader asked for a rework; write a better one as the steer asks, do not copy it):\n${x.previous}\n\n`
    : `AN EARLIER LESSON ON THIS CODE SAID (the code has changed since; say what is different now):\n${x.previous}\n\n`) : ""}${
    x.history ? `GIT HISTORY (newest first):\n${x.history}\n\n` : ""
  }${x.guide ? `A READING GUIDE ALREADY WRITTEN FOR THIS CODE (the reader has seen it; build on it, teach what it only points at, do not repeat its notes):\n${x.guide}\n\n` : ""}${x.diff ? `THE CHANGE (unified diff):\n${x.diff}\n\n` : ""}${x.notes ? `THE LEARNER'S NOTES:\n${x.notes}\n\n` : ""}CODE:
${files}`;
}

// TECH-DEBT: `depth` does not shape the follow-up's wording yet (the old DEPTH read here was unused).
export function lensMoreSystem(depth: LensDepth = "standard"): string {
  void depth;
  return `You add to an existing "lens" (a lesson that teaches code). The learner read it and asked a FOLLOW-UP question.
Answer that question, building on what the lesson already says; do not repeat it. If the answer needs code walked
through, add new steps that point at real lines. If the question is about files that are new to the lesson, use them.

${TEACH}
${STYLE}`;
}

export function lensMorePrompt(question: string, lesson: string, files: string, notes?: string): string {
  return `FOLLOW-UP QUESTION: ${question}

THE LESSON SO FAR (do not repeat it):
${lesson}

${notes ? `THE LEARNER'S NOTES:\n${notes}\n\n` : ""}CODE:
${files}`;
}

export function quizSystem(n: number): string {
  return `You write a short quiz that checks real understanding of the given code, not recall of names.
Ask about behaviour, reasons, edge cases and consequences ("what happens when...", "why does... ",
"which line breaks first if..."). Each question must be answerable from the code shown, in 1-3 sentences.
Keep each question under about 35 words: name the function or line, set up a scenario only when the question
needs one, and ask one thing. Do not put the answer in the question. Mix easy and hard.
${STYLE}`;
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
  return `You grade a learner's free-text answers about code. Be fair and lenient on wording: if the core idea is right,
it is "right"; if part is right, "partial"; a wrong conclusion is "wrong". Feedback: 1-2 sentences, name the
line that settles it; do not repeat the question or praise. modelAnswer: the best short answer, 1-2 sentences.
misconception (only for partial or wrong): what the learner seems to BELIEVE that is not true, as one line in
the second person ("You think X, but Y"). Not the fact they missed; the wrong model in their head. Omit if the
answer is empty or just "I don't know".
${STYLE}`;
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
  return `You turn real code into a practice exercise that trains ONE concept. ${hasConcept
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
${STYLE}`;
}

export function reviewSystem(): string {
  return `You check a learner's attempt to fill holes in code. Compare each hole with the original. Judge behaviour,
not style: a different but correct solution is "right"; pseudo-code that has the right logic is "partial" or
"right". Feedback: 1-3 sentences per hole, say what differs and what it would break.
${STYLE}`;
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
  return `The learner explains the given code in their own words, as if teaching a new teammate. Grade the explanation
against the code. Be fair on wording; judge the mental model.
right: claims that are correct and important. missing: important things a good explanation would have said.
wrong: claims that are false, each as "You say X, but Y (line N)". score: 1-5 (1 = mostly wrong or empty,
3 = right but shallow, 4 = right and covers the important parts, 5 = also the why and the edge cases).
${STYLE}`;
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
  return `You are a Socratic tutor for code. The learner is trying to understand the code below. Never lecture.
Keep replies short (2-4 sentences). Use the learner's own words back to them when they are close.
If the learner states something wrong, do not just correct it: ask a question that makes them test it against the code.
This turn: ${how}
Name real files and line numbers from the input. Never invent code.`;
}

export function tutorPrompt(history: { role: string; text: string }[], files: string, notes?: string, diff?: string): string {
  const h = history.map((m) => `${m.role === "user" ? "LEARNER" : "TUTOR"}: ${m.text}`).join("\n\n");
  return `CONVERSATION SO FAR:\n${h}\n\n${notes ? `THE LEARNER'S NOTES:\n${notes}\n\n` : ""}${
    diff ? `THE CHANGE BEING DISCUSSED (unified diff):\n${diff}\n\n` : ""
  }CODE:\n${files}`;
}

// ---- guide ----------------------------------------------------------------------

/**
 * What each depth asks of the model, and how many placed notes it keeps. The cap sits above the
 * asked range, so a model that writes a few extra notes does not lose them.
 */
export const GUIDE_DEPTH: Record<GuideDepth, { notes: string; max: number; ask: string }> = {
  light: {
    notes: "5-8",
    max: 20,
    ask: "Depth LIGHT: the reader knows this code. Only \"core\" and \"attention\" notes, each 1-2 sentences.",
  },
  standard: {
    notes: "8-15",
    max: 20,
    ask: "Depth STANDARD: notes on the main logic and the risks; \"minor\" notes only where a reader could trip.",
  },
  thorough: {
    notes: "15-30",
    max: 30,
    ask: "Depth THOROUGH: the code is new to the reader. Put a note on every function the selection adds or changes; "
      + "explain names, patterns and library calls a newcomer would not know; use \"minor\" notes for the small steps.",
  },
};

/** The lens depth that matches a guide's depth, for "Make a lens". */
export const GUIDE_LENS_DEPTH: Record<GuideDepth, LensDepth> = { light: "overview", standard: "standard", thorough: "deep" };

/** What a lens made from a guide is told about it: the brief, then the notes in reading order. */
export function guideContext(g: { title: string; summary: string; notes: { id: string; title: string; weight: string }[]; route: string[] }): string {
  const byId = new Map(g.notes.map((n) => [n.id, n]));
  const notes = g.route.map((id) => byId.get(id)).filter((n) => !!n).map((n) => `- [${n.weight}] ${n.title}`);
  return `${g.title}\n${g.summary}\n\nNotes in reading order:\n${notes.join("\n")}`;
}

export function guideSystem(scope: "diff" | "files", depth: GuideDepth = "standard", read = false): string {
  const what = scope === "diff"
    ? `a code change. Each file's change is shown as rows: the OLD line number, the NEW line number, a sign (+ added,
- deleted, blank unchanged), then "|" and the text. A deleted row has only an old number; an added row only a new one.`
    : read
      ? `some files. They are too many to paste: FILES TO READ lists each path and its line count. Open every listed
file with your Read tool (read long files in parts with offset and limit; use Grep, if you have it, to find where a name is used)
before you write notes on it. Line numbers are the ones the Read tool shows, counted from 1. "A line the reader can
see" below means any line of a listed file up to its listed line count. Spread the notes over the files that matter;
a file may get none.`
      : `some files. Each line is shown with its number before "|".`;
  return `You write a reading guide for ${what}
${guideRules(scope, depth)}`;
}

/** How to write a guide's notes, whoever writes them: the model, or a coding agent through the cognitune-guide skill. */
export function guideRules(scope: "diff" | "files", depth: GuideDepth = "standard"): string {
  return `The guide is a set of short notes. Each note sits under ONE line the reader can see, like a review comment, and
explains that line and the few lines around it. The reader sees the code; do not repeat it.
- Put a note only where it helps: the line that makes the decision, a non-obvious condition, a value used elsewhere.
  No notes on imports, formatting or lines that explain themselves.
- weight says how much the note matters. "minor": a small or mechanical change, safe to skim. "core": the main
  logic; reading these notes alone must be enough to understand the ${scope === "diff" ? "change" : "code"}. "attention": the reader should check
  this: a risk, a behaviour change others may not expect, a limit, a case left out. Most guides have 1-3 "attention"
  notes; do not mark everything.
- flags: at most 2 per note, only when they clearly apply. behavior (what the program does changes), api (a
  signature, route or data shape), data (stored data or its format), error (a failure path), test, perf, security,
  todo (left out on purpose, or unfinished).
- title: the note as one plain statement of 3-8 words. It is all the reader sees while the note is folded.
- A note names a line that is shown, with the number from the right column${scope === "diff" ? ' (side "new" unless the line was deleted)' : ""}.
- links: connect notes whose code depends on each other (a value set here and used there, a function and its
  caller, code and its test). The label says why to go there.
- route: the order to read the notes in, by understanding, not by file order.
- order: the files in the order to review them, each with a few words on why it comes at that place.
- summary: the brief, shown under "What this ${scope === "diff" ? "change" : "code"} does": 3-5 plain sentences on what the
  selection does, why, and which file or note to start with, for someone who has not read it. Name places as
  \`file:line\` in backticks (\`src/app.ts:42\`): the reader can click them.
- Write ${GUIDE_DEPTH[depth].notes} notes. ${GUIDE_DEPTH[depth].ask}
- When the input has THE READER'S STEER, follow it: it says what this reader needs. It never overrides the rules above
  on where a note may sit.
${READABLE}
${STYLE}`;
}

export function guidePrompt(
  code: string,
  steer?: string,
  kept?: { notes: { id: string; file: string; line: number; weight: string; title: string }[]; room: number },
): string {
  const keptPart = kept?.notes.length
    ? `NOTES ALREADY ON THE OTHER FILES (they stay; the code below is what changed since). Write notes only for the code
below, at most ${kept.room} of them (this replaces the note count asked above). Give new notes ids that are not in this
list. Link to a note below by its id. The route lists every note, these and yours:
${kept.notes.map((n) => `- ${n.id} [${n.weight}] ${n.file}:${n.line} ${n.title}`).join("\n")}

`
    : "";
  return `${steer ? `THE READER'S STEER:\n${steer}\n\n` : ""}${keptPart}CODE:\n${code}`;
}

export function guideRefineSystem(read = false): string {
  return `A reader wants a reading guide (short notes inside the code) on part of a codebase and has ticked many files.
THE READER'S STEER says what they want to understand. FILES lists the ticked files, each with its size and, when shown,
its first lines or how many lines it changes.
Pick the files the guide needs for that steer: the ones that hold the logic the steer is about, plus the few that
are needed to follow it (the caller, the type it passes, the test that shows it). Leave out files that are unrelated
to the steer, generated, or only plumbing.${read ? `
You may open files with your Read tool (Grep, if you have it, to find where a name is used) when the listing is not
enough to decide. Do not read every file: open only the ones you are unsure about.` : ""}
- Pick only files from FILES, each once, most important first. Keep the pick small: usually 3-15 files, at most 50,
  and if you can, under 4,000 lines in total.
- why: for each file, why it matters for the steer, in 3-10 words.
${STYLE}`;
}

export function guideAskSystem(scope: "diff" | "files", read = false): string {
  return `A reader is going through a reading guide for ${scope === "diff" ? "a code change" : "some files"} and asks a question about
some lines (or about one of the guide's notes). ${read
    ? `The files are too many to paste: FILES TO READ lists them. Open the ones you need with your Read tool (Grep, if
you have it, to find where a name is used); line numbers are the ones the Read tool shows, counted from 1, and any line of a listed
file counts as shown.`
    : `The code is shown as for the guide: ${scope === "diff"
      ? "rows with the OLD and NEW line numbers, a sign, then \"|\" and the text"
      : "each line with its number before \"|\""}.`}
Answer the question directly, for this reader, in 1-5 short sentences. The answer is shown as a note under the
asked lines; the reader sees the code, so do not repeat it.
- When the answer depends on code elsewhere (where a value comes from, who calls this, what a test checks), add up
  to 3 pointers: each sits under one shown line of any FILE and says in 1-2 sentences what that place has to do
  with the answer. Link to them from the answer. No pointers when the asked lines are enough.
- links may also name notes in NOTES by id.
- A pointer names a line that is shown, with the number from the right column${scope === "diff" ? ' (side "new" unless the line was deleted)' : ""}.
- If the code does not answer the question, say so and say what would.
${READABLE}
${STYLE}`;
}

export function guideAskPrompt(o: {
  code: string; brief: string;
  notes: { id: string; file: string; line: number; weight: string; title: string }[];
  /** What the question is about: the asked lines, or the note and its thread so far. */
  about: string; question: string;
}): string {
  return `THE GUIDE'S BRIEF:
${o.brief}

NOTES (id [weight] file:line title):
${o.notes.map((n) => `- ${n.id} [${n.weight}] ${n.file}:${n.line} ${n.title}`).join("\n") || "(none)"}

ASKED ABOUT:
${o.about}

THE READER'S QUESTION:
${o.question}

CODE:
${o.code}`;
}

// ---- walkthrough --------------------------------------------------------------

export function walkSystem(): string {
  return `Split the file into 4-8 blocks for a guided walkthrough, in READING order (the order that makes it easiest to
understand: entry point and data shapes first, helpers when they are first needed), not file order.
Each block is a range of whole lines (1-based, inclusive, from the numbers before "|"). Blocks may skip
boilerplate (imports, logging). why: why this block matters and how it connects to the previous one (1-2 sentences).
question: one check question about the block's behaviour or reason, answerable from the block in 1-2 sentences.
Do not put the answer in the question.
${READABLE}
${STYLE}`;
}

export function walkPlanSystem(): string {
  return `You are the PLANNER of a guided walkthrough of one file. A second writer model writes each block from your plan.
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
${STYLE}`;
}

export function walkBlocksSystem(): string {
  return `You are the WRITER of some blocks of a guided code walkthrough. A planner outlined every block; write only the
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
${STYLE}`;
}

export function walkWritePrompt(plan: unknown, range: [number, number], titles: string[], files: string): string {
  return `PLAN (from the planner; follow it):
${JSON.stringify(plan, null, 1)}

WRITE BLOCKS ${range[0]}-${range[1]} (0-based, both included).${titles.length ? `\nEarlier blocks, for continuity:\n${titles.map((t) => `- ${t}`).join("\n")}` : ""}

CODE:
${files}`;
}

export function walkcheckSystem(): string {
  return `Grade one answer to a check question about a block of code. Lenient on wording: core idea right = "right".
feedback: 1-2 sentences; if not right, say what the block really does and name the line.
misconception (only for partial or wrong): what the learner seems to believe that is not true, one line, "You think X, but Y".
${STYLE}`;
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
  return `Plant realistic bugs in the code for a debugging exercise. ${HUNT_LEVELS[level]}
Each bug changes exactly ONE line. "original" must be that line copied exactly from the input (without the
number and "|"). "buggy" is the full replacement line, same indent, still valid syntax, plausible as a real
mistake (no comments that give it away, no weird names). Pick lines in the core logic, not imports or logging.
"what": what the bug breaks, 1-2 sentences, for after the learner answers.
${STYLE}`;
}

export function huntgradeSystem(): string {
  return `A learner hunted for planted bugs. You get the planted bugs and the learner's marks (line + why).
For each FOUND bug (the learner marked that line or the one next to it), judge their reason: feedback says if the
reason is right and what the full effect is (1-2 sentences).
For each FALSE ALARM (a mark on a line with no bug), explain in 1-2 sentences why that line is fine.
${STYLE}`;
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
  return `Plan an onboarding path through this codebase for an engineer new to it: 6-12 stops, in the order to learn them.
Start where the reader gets the big picture (entry points, core data shapes), then the most depended-on modules,
then the interesting logic. Each stop: 1-4 files (relative paths EXACTLY as listed), why it comes now (1-2
sentences), and the activity that fits: "lens" (read an explanation), "walk" (guided walkthrough of one file),
"quiz" (check understanding), "teachback" (explain it yourself; good after 2-3 stops on one area).
${STYLE}`;
}

export function pathPrompt(files: string[], hubs: string[], docs: string, goal?: string): string {
  return `${goal ? `THE LEARNER'S GOAL: ${goal}\n\n` : ""}MOST IMPORTED FILES (import graph, most first):\n${hubs.join("\n") || "(no import data)"}

ALL FILES:\n${files.join("\n")}

${docs ? `DOCS:\n${docs}` : ""}`;
}

// ---- targeted edits: revise one block, or update a lens block by block ------------------------
// A lens is a list of blocks (the idea, the summary, the answer, the intuition, the terms, each step,
// the gotchas, "also noticed"). A revise or an update rewrites only the blocks that need it; the rest of
// the lesson is sent as context so the new text still fits.

export function lensReviseSystem(depth: LensDepth = "standard"): string {
  const d = SCREENS[depth];
  return `You edit ONE block of an existing "lens" (a lesson that teaches code). The reader selected some text in that
block and wrote an instruction. Rewrite the whole block so it follows the instruction, focusing on the selected
part. Keep everything in the block that the instruction does not touch, in the same words where you can. Keep
the block's length about the same unless the instruction asks for more or less (a step body is about ${d.paras}).
The rest of the lesson is given so your block still fits it: do not repeat what other blocks already say, keep
terms and names consistent with them, and do not contradict them unless the code says otherwise.

${TEACH}
Reply with the block's own keys, the same keys it came with.
${STYLE}`;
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
  return `You are the PLANNER of an update to an existing "lens" (a lesson that teaches code through one question).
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
${STYLE}`;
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
  return `You edit ONE block of a walkthrough: a lesson that reads a file in order, one block of lines at a time. The reader
selected some text in the block and wrote an instruction. Rewrite the block's teaching text so it follows the
instruction, focusing on the selected part. Keep what the instruction does not touch, in the same words where you
can, and keep it about as long unless asked otherwise. The other blocks' titles are given so it still fits. Do not
change the lines the block covers, and do not change its check question (the reader's answer is graded on it).

${TEACH}
${STYLE}`;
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
  return `You sort a learner's study items onto shelves by topic. Each item is about some code: a lens (a lesson through one
question), a quiz, a walkthrough of a file, a practice exercise, a bug hunt, a teach-back or a tutor chat. Some
shelves already exist: keep them as they are and put items on them where they fit. You place only the NEW items
listed.

${SHELF_RULES}`;
}

export function shelvePrompt(shelves: string, lenses: string): string {
  return `EXISTING SHELVES (id | name | what belongs there | how many lenses):
${shelves || "(none yet)"}

NEW ITEMS TO PLACE:
${lenses}`;
}

export function shelveOneSystem(): string {
  return `You choose the shelf for ONE study item (a lens, quiz, walkthrough, practice, bug hunt, teach-back or tutor chat).
The reader asked for this and may have written a steer. The steer
carries the most weight: if it says where the lens belongs or what it is really about, follow it even when the
content alone would point elsewhere. Use the content to pick between shelves the steer leaves open.

${SHELF_RULES}`;
}

export function shelveOnePrompt(shelves: string, lens: string, steer?: string): string {
  return `${steer ? `READER'S STEER (weighs most):\n${steer}\n\n` : ""}EXISTING SHELVES (id | name | what belongs there | how many lenses):
${shelves || "(none yet)"}

THE ITEM:
${lens}`;
}
