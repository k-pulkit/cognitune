import { z } from "zod/v4";
import type { Task } from "./model.js";
import * as P from "./prompts.js";

import { GUIDE_FLAGS, GUIDE_WEIGHTS, type GuideDepth } from "./types.js";
/**
 * Every model task: its prose (from prompts.ts) and the schema of its reply. A field is required
 * only when the services cannot do without it; the rest may be left out. Each `.describe()` text is
 * what the prompt shows for that field, so write it for the model.
 */

const s = (d: string) => z.string().describe(d);
const opt = (d: string) => z.string().describe(d).optional();
const line = (d = "line number, 1-based, from the numbers before |") => z.int().positive().describe(d);
const list = (item: string, d: string) => z.array(z.string().describe(item)).describe(d);
const verdict = z.enum(["right", "partial", "wrong"]);
const task = <S extends z.ZodType>(name: string, instructions: string, output: S, role?: "plan"): Task<S> =>
  ({ name, instructions, output, role });

const concept = (example: string) => z.object({
  term: s("name"),
  explain: s("1-2 plain sentences"),
  example: opt(example),
  file: opt("relative/path"),
  line: line("the line where it shows up").optional(),
});
const nextStep = z.object({ file: s("relative/path"), why: opt("what reading it next will teach") });
const check = z.object({ q: s("a short question that needs reasoning"), a: s("the answer, 1-2 sentences") });
const range = {
  file: s("relative/path"),
  startLine: line("first line of a SHORT range (3-25 lines) that shows the idea"),
  endLine: line("last line of the range"),
  line: line("the single key line").optional(),
};
/** The same range where the writer may leave it out (the service keeps a step without lines). */
const rangeOpt = {
  file: range.file.optional(),
  startLine: range.startLine.optional(),
  endLine: range.endLine.optional(),
  line: range.line,
};
const differences = z.array(s(
  "where the learner's take (SKETCH) is wrong, missing something, or right for the wrong reason; 1-2 sentences, name the line",
)).min(1).describe("1-6 items; if the sketch is fully right, say so in one item");
const trace = z.object({
  input: s("the toy input used, one line"),
  steps: z.array(z.object({
    file: opt("relative/path"),
    line: line().optional(),
    state: z.record(z.string(), z.string().describe("value as short text")).describe("only the variables in scope that matter").optional(),
    note: s("what happens, 1 sentence"),
  })).min(1).describe("5-40 steps in run order"),
});
const extras = (x: { sketch?: boolean; trace?: boolean }) => ({
  ...(x.sketch ? { differences } : {}),
  ...(x.trace ? { trace } : {}),
});

// ---- lens ----------------------------------------------------------------------------------

/** A whole lens in one call (when "Plan first" is off). */
export const lens = (x: { depth?: P.LensDepth; sketch?: boolean; trace?: boolean } = {}) => {
  const d = P.DEPTH[x.depth ?? "standard"];
  return task("lens", P.lensSystem(x.depth), z.object({
    title: s("short title, max 8 words"),
    tldr: z.string().min(10).describe("ONE sentence, at most 30 words: the mental model that answers the question"),
    whyItMatters: opt("1-2 sentences: what goes wrong for someone who does not know this"),
    summary: s("markdown, at most 2 short sentences that ADD to the tldr (never restate it), no table; empty when the verdict already answers"),
    verdict: opt("markdown or empty: the decision table, only for a decide/compare question (see Shape)"),
    concepts: z.array(concept("a tiny concrete example or analogy")).describe(`${d.concepts} items, only terms the reader needs first`).optional(),
    intuition: opt("markdown, 60-150 words: ONE of a small worked example with toy data as numbered stages, OR one mermaid diagram (```mermaid fenced, max 12 nodes, flowchart or sequenceDiagram, short sentence-case labels, never ALL CAPS; flowchart TD when more than 5 nodes). Do not walk through lines a step covers"),
    deepDives: z.array(z.object({
      title: s("the idea of this step as a claim"),
      ...rangeOpt,
      body: s(`markdown, up to ${d.words} words, in short paragraphs: why this part exists and how it works; connect to the previous step`),
      pitfall: opt("only when there is a real mistake or breaking change here, 1-2 sentences"),
      check: check.describe("on at most half the steps").optional(),
      part: opt("the part of the answer this step belongs to (same text for every step in the part), or empty"),
    })).min(1).describe(`${d.steps} items, in the order of the parts`),
    gotchas: list("surprising behaviour, an edge case or a trap, 1 sentence, with the citation", `${d.gotchas} items`).optional(),
    alsoNoticed: list("a useful fact that does not answer the question, 1 sentence with its citation", "0-5 items").optional(),
    nextSteps: z.array(nextStep).describe("1-3 items, files that exist").optional(),
    ...extras(x),
  }));
};

/** One planned step: what the writer gets for it. Shared by the planner and the update planner's new steps. */
const plannedStep = {
  title: s("the idea as a claim"),
  ...rangeOpt,
  covers: list("a concrete fact, branch or rule this step must explain", "in order").optional(),
  example: opt("concrete values to use in this step, or empty"),
  edge: opt("the edge case, ordering rule or failure path that touches this part, or empty"),
  why: opt("why it is built this way and what a change would break"),
  pitfall: opt("a real mistake or breaking change to warn about, or empty (see the budget for how many)"),
  check: opt("an idea for a question that needs reasoning, not recall, or empty (see the budget for how many)"),
  part: opt("the part of the answer this step belongs to (same text for every step in it), or empty if under 5 steps"),
};

export const lensPlan = (x: { depth?: P.LensDepth } = {}) => {
  const d = P.SCREENS[x.depth ?? "standard"];
  return task("lensPlan", P.lensPlanSystem(x), z.object({
    title: s("short title, max 8 words"),
    tldr: z.string().min(10).describe("ONE sentence, at most 30 words: the mental model that answers the question"),
    whyItMatters: opt("1-2 sentences: what goes wrong for someone who does not know this"),
    reader: opt("who this is for and what they can do after reading, 1 sentence"),
    verdict: opt("markdown or empty: the decision table, only for a decide/compare question (see Shape)"),
    concepts: z.array(z.object({
      term: s("name"),
      note: opt("what to explain and the line it shows up at"),
      file: opt("relative/path"),
      line: line().optional(),
    })).describe(`${d.concepts} terms the reader needs first`).optional(),
    intuition: z.object({
      example: opt("a toy input with real values and the numbered stages it goes through, or empty"),
      diagram: opt("what a mermaid diagram should show (max 12 nodes), or empty"),
    }).describe("ONE of the two, not both").optional(),
    steps: z.array(z.object(plannedStep)).min(1).describe(`${d.steps} steps`),
    gotchas: list("a trap no step already explains, 1 sentence, with the citation", d.gotchas).optional(),
    alsoNoticed: list("a useful fact that does not answer the question, 1 sentence with its citation", "0-5 items").optional(),
    nextSteps: z.array(nextStep).describe("2-3 real files").optional(),
  }), "plan");
};

export const lensIntro = (x: { depth?: P.LensDepth; sketch?: boolean; trace?: boolean } = {}) => {
  const d = P.SCREENS[x.depth ?? "standard"];
  return task("lensIntro", P.lensIntroSystem(x), z.object({
    ...extras(x),
    summary: s("markdown, at most 2 short sentences that ADD to the plan's tldr (it is shown right above; never restate it). No table. Empty when the verdict already answers"),
    concepts: z.array(concept("a short example, only when it helps")).describe(`the planner's terms, ${d.concepts} items`).optional(),
    intuition: opt("markdown, 60-150 words: the planner's toy input as numbered stages, OR the planner's mermaid diagram (```mermaid fenced, max 12 nodes, short sentence-case labels, flowchart TD when more than 5 nodes), whichever the plan gives; not both"),
    gotchas: list("surprising behaviour or a trap that no step explains, 1 sentence, with the line", `${d.gotchas} items, from the plan`).optional(),
    nextSteps: z.array(nextStep).describe("the planner's files that exist").optional(),
  }));
};

export const lensSteps = (x: { depth?: P.LensDepth } = {}) =>
  task("lensSteps", P.lensStepsSystem(x), z.object({
    steps: z.array(z.object({
      index: z.int().min(0).describe("the step's index in the plan, 0-based").optional(),
      body: s("markdown"),
      pitfall: opt("only if the plan gives one for this step"),
      check: check.describe("only if the plan gives one for this step").optional(),
    })).min(1).describe("one item per requested step"),
  }));

/** The keys one lens block is sent and returned with (see blockForModel in services.ts). */
function lensBlock(id: string) {
  if (id.startsWith("step:")) {
    return z.object({
      title: opt("the idea as a claim"),
      file: opt("relative/path"),
      startLine: line().optional(),
      endLine: line().optional(),
      line: line().optional(),
      body: opt("markdown"),
      pitfall: opt("or empty"),
      check: z.object({ q: s("question"), a: s("answer") }).optional(),
      part: opt("same part name as before unless asked"),
    });
  }
  switch (id) {
    case "tldr": return z.object({ tldr: opt("one sentence"), whyItMatters: opt("1-2 sentences") });
    case "concepts": return z.object({ concepts: z.array(concept("tiny example")).optional() });
    case "summary": return z.object({ summary: opt("markdown, at most 3 short sentences, no table") });
    case "verdict": return z.object({ verdict: opt("markdown: the decision, often a small When | Do table") });
    case "intuition": return z.object({ intuition: opt("markdown: toy data as numbered stages, and/or one mermaid diagram") });
    case "gotchas": return z.object({ gotchas: list("one sentence with its citation", "").optional() });
    case "alsoNoticed": return z.object({ alsoNoticed: list("one sentence with its citation", "").optional() });
    default: throw new Error(`unknown block: ${id}`);
  }
}

export const lensRevise = (x: { depth?: P.LensDepth; block: string }) =>
  task("lensRevise", P.lensReviseSystem(x.depth), z.object({ block: lensBlock(x.block) }));

export const lensUpdate = (x: { depth?: P.LensDepth } = {}) =>
  task("lensUpdate", P.lensUpdateSystem(x.depth), z.object({
    note: opt("one sentence for the reader: what changed in the lesson and why (or that nothing needed to change)"),
    title: opt("only if it must change"),
    tldr: opt("only if it must change"),
    whyItMatters: opt("only if it must change"),
    blocks: z.array(z.object({
      id: z.enum(["summary", "verdict", "intuition", "concepts", "gotchas", "alsoNoticed"]),
      change: s("the instruction"),
    })).optional(),
    steps: z.array(z.object({
      keep: z.int().min(0).describe("keep old step N with its text; give line numbers only if they moved").optional(),
      from: z.int().min(0).describe("rewrite old step N with the instruction in change").optional(),
      new: z.boolean().describe("a new step: give the planned fields").optional(),
      change: opt("the instruction, for a rewrite"),
      ...Object.fromEntries(Object.entries(plannedStep).map(([k, v]) => [k, v.optional()])) as {
        [K in keyof typeof plannedStep]: z.ZodOptional<(typeof plannedStep)[K]>;
      },
    })).min(1).describe("the full list of steps in the new order; a step left out is dropped"),
  }), "plan");

export const lensMore = (x: { depth?: P.LensDepth } = {}) => {
  const d = P.DEPTH[x.depth ?? "standard"];
  return task("lensMore", P.lensMoreSystem(x.depth), z.object({
    answer: z.string().min(1).describe("markdown: the direct answer to the follow-up, first sentence first; 1-2 short paragraphs or a short list, about 120 words"),
    deepDives: z.array(z.object({
      title: s("the idea of this step as a claim"),
      ...rangeOpt,
      body: s(`markdown, up to ${d.words} words, in short paragraphs`),
      pitfall: opt("a mistake people make here"),
      check: check.optional(),
    })).describe("0-2 items; usually empty: add steps only when the answer needs code walked through").optional(),
    concepts: z.array(concept("tiny example")).describe("0-3 terms the lesson does NOT already define").optional(),
    gotchas: list("a NEW trap, 1 sentence, with the line", "0-3 items, not already in the lesson").optional(),
  }));
};

/** The outline planner run before a writer when "Plan first" is on (quiz, practice, bug hunt, path). */
export const plan = (writer: Task) =>
  task("plan", P.planSystem(writer.instructions), z.object({
    outline: z.string().min(10).describe("markdown, 6-20 lines: the plan, with real files and line numbers"),
  }), "plan");

// ---- quiz, practice, teach-back, tutor ----------------------------------------------------------

export const quiz = (n: number) =>
  task("quiz", P.quizSystem(n), z.object({
    title: opt("short title"),
    questions: z.array(z.object({
      prompt: s("the question"),
      file: opt("relative/path"),
      line: line().optional(),
      focus: opt("what it tests, 3-6 words"),
      targets: opt("weak spot id, only if WEAK SPOTS are given"),
    })).min(1).describe(`exactly ${n} items`),
  }));

export const grade = () =>
  task("grade", P.gradeSystem(), z.object({
    grades: z.array(z.object({
      qid: s("the question id, like q1"),
      verdict,
      feedback: opt("1-2 sentences"),
      modelAnswer: opt("the best short answer, 1-2 sentences"),
      misconception: opt("only for partial or wrong: You think X, but Y"),
    })).min(1),
  }));

export const practice = (level: number, hasConcept = false, multi = false) =>
  task("practice", P.practiceSystem(level, hasConcept, multi), z.object({
    concept: opt("one sentence naming what this practice trains"),
    holes: z.array(z.object({
      file: opt("the path in that file's === FILE header"),
      startLine: line("first line of the hole"),
      endLine: line("last line of the hole"),
      intent: s("what the hole must do and what part of the concept it tests, 2-4 sentences, without the code"),
      hints: list("a hint", "2-3, from gentle to nearly the answer").optional(),
    })).min(1),
  }));

export const review = () =>
  task("review", P.reviewSystem(), z.object({
    summary: opt("1-2 sentences"),
    holes: z.array(z.object({ id: z.int().describe("the hole number"), verdict, feedback: opt("1-3 sentences") })),
  }));

export const teachback = () =>
  task("teachback", P.teachbackSystem(), z.object({
    score: z.number().min(1).max(5).describe("1-5"),
    summary: opt("1-2 sentences"),
    right: list("one sentence", "at most 4, the most important first"),
    missing: list("one sentence", "at most 4, the most important first"),
    wrong: list("one sentence", "at most 4, the most important first"),
  }));

export const tutor = (level: number, tell: boolean) =>
  task("tutor", P.tutorSystem(level, tell), z.object({ reply: z.string().min(1).describe("markdown") }));

// ---- guide ----------------------------------------------------------------------------------

export const guide = (scope: "diff" | "files", depth: GuideDepth = "standard", read = false) =>
  task("guide", P.guideSystem(scope, depth, read), z.object({
    title: s("what the selection is about, 3-8 words, no trailing period"),
    summary: s("the brief: 3-5 plain sentences on what the selection does, why, and where to start"),
    notes: z.array(z.object({
      id: s("n1, n2, ... in the order written"),
      file: s("relative/path, exactly as in the FILE header"),
      side: z.enum(["old", "new"]).describe("which number column the line is in; \"old\" only for a deleted line").optional(),
      line: line("the line the note sits under, from that side's number column"),
      title: opt("the note in 3-8 words, as a plain statement; shown when the note is folded"),
      weight: z.enum(GUIDE_WEIGHTS).describe("minor: small or mechanical, safe to skim / core: the main logic / attention: a risk, a behaviour change or a thing left out").optional(),
      // Any string passes here: one unknown flag must not cost the note its known ones (flagsOf filters).
      flags: z.array(z.string()).describe(`0-2 items, only the ones that clearly apply, from: ${GUIDE_FLAGS.join(", ")}`).optional(),
      text: s("markdown, 1-3 short sentences, about this line and the few lines around it"),
      links: z.array(z.object({
        to: s("the id of another note"),
        label: s("why to go there next, 3-8 words"),
      })).describe("0-2 items: notes whose code this code depends on or is used by").optional(),
    })).min(3).describe(`${P.GUIDE_DEPTH[depth].notes} notes`),
    route: list("a note id", "every note id once, in the order that is easiest to understand").optional(),
    order: z.array(z.object({
      file: s("relative/path, exactly as in the FILE header"),
      why: opt("why to review it at this place, 3-8 words: \"start here: the entry point\", \"then its only caller\", \"tests last\""),
    })).describe("every file once, in the order to review them").optional(),
  }));

/** Before a guide: which of the ticked files matter for the reader's steer. */
export const guideRefine = (read = false) =>
  task("guideRefine", P.guideRefineSystem(read), z.object({
    files: z.array(z.object({
      file: s("relative/path, exactly as listed"),
      why: s("why it matters for the steer, 3-10 words"),
    })).describe("the files to keep, most important first"),
  }));

/** An answer to the reader's question while reading a guide, with up to 3 pointer notes elsewhere. */
export const guideAsk = (scope: "diff" | "files", read = false) =>
  task("guideAsk", P.guideAskSystem(scope, read), z.object({
    title: s("the answer in 3-8 words, as a plain statement"),
    weight: z.enum(GUIDE_WEIGHTS).describe("as for a guide note").optional(),
    flags: z.array(z.string()).describe(`0-2 items from: ${GUIDE_FLAGS.join(", ")}`).optional(),
    text: s("markdown, the answer: 1-5 short sentences"),
    links: z.array(z.object({ to: s("the id of a note in NOTES or of one of your pointers"), label: s("why to go there, 3-8 words") }))
      .describe("0-3 items").optional(),
    pointers: z.array(z.object({
      id: s("p1, p2, p3"),
      file: s("relative/path, exactly as in the FILE header"),
      side: z.enum(["old", "new"]).describe("as for a guide note").optional(),
      line: line("the line the pointer sits under"),
      title: opt("3-8 words"),
      text: s("markdown, 1-2 sentences: what this place has to do with the answer"),
    })).describe("0-3 other places the answer needs the reader to see; none when the asked lines are enough").optional(),
  }));

// ---- walkthrough ----------------------------------------------------------------------------

export const walk = () =>
  task("walk", P.walkSystem(), z.object({
    blocks: z.array(z.object({
      startLine: line("first line of the block"),
      endLine: line("last line, inclusive"),
      title: opt("short"),
      why: opt("why this block matters and how it connects to the previous one, 1-2 sentences"),
      question: s("one check question about the block's behaviour or reason"),
    })).min(2),
  }));

export const walkPlan = () =>
  task("walkPlan", P.walkPlanSystem(), z.object({
    blocks: z.array(z.object({
      startLine: line("first line of the block"),
      endLine: line("last line, inclusive"),
      title: s("the idea as a short claim"),
      covers: list("a fact, branch or rule the block must explain", "in order").optional(),
      example: opt("the concrete input and the result to walk through, or a small usage snippet to show"),
      question: opt("the question idea, about a concrete case"),
    })).min(2),
  }), "plan");

export const walkBlocks = () =>
  task("walkBlocks", P.walkBlocksSystem(), z.object({
    blocks: z.array(z.object({
      index: z.int().min(0).describe("the block's index in the plan, 0-based").optional(),
      why: opt("one sentence"),
      explain: opt("markdown"),
      example: opt("markdown, or empty"),
      question: s("the check question"),
    })).min(1).describe("one item per requested block"),
  }));

export const walkRevise = () =>
  task("walkRevise", P.walkReviseSystem(), z.object({
    block: z.object({
      title: opt("the idea of the block as a claim"),
      why: opt("1-2 sentences: why it matters, how it connects to the block before"),
      explain: opt("markdown"),
      example: opt("markdown: real values and a small code sample, or empty"),
    }),
  }));

export const walkcheck = () =>
  task("walkcheck", P.walkcheckSystem(), z.object({
    verdict,
    feedback: s("1-2 sentences"),
    misconception: opt("only for partial or wrong: You think X, but Y"),
  }));

// ---- bug hunt, path, shelves --------------------------------------------------------------------

export const hunt = (level: number) =>
  task("hunt", P.huntSystem(level), z.object({
    bugs: z.array(z.object({
      line: line("the changed line"),
      original: s("that line copied exactly"),
      buggy: s("the full replacement line"),
      what: s("what the bug breaks, 1-2 sentences"),
    })).min(1),
  }));

export const huntgrade = () =>
  task("huntgrade", P.huntgradeSystem(), z.object({
    found: z.array(z.object({ line: line("the bug line"), feedback: opt("1-2 sentences") })),
    falseAlarms: z.array(z.object({ line: line("the marked line"), feedback: opt("1-2 sentences") })),
  }));

export const path = () =>
  task("path", P.pathSystem(), z.object({
    title: s("short"),
    stops: z.array(z.object({
      title: s("short"),
      files: z.array(s("relative/path")).min(1),
      why: s("why it comes now, 1-2 sentences"),
      activity: z.enum(["lens", "walk", "quiz", "teachback"]).optional(),
    })).min(2),
  }));

export const shelve = () =>
  task("shelve", P.shelveSystem(), z.object({
    newShelves: z.array(z.object({ key: s("n1, n2, ..."), name: s("short topic"), about: opt("one sentence") }))
      .describe("only shelves you need to add").optional(),
    place: z.array(z.object({ item: s("the item id"), shelf: s("an existing shelf id, or a new shelf's key") }))
      .describe("every listed item, once"),
  }));

export const shelveOne = () =>
  task("shelveOne", P.shelveOneSystem(), z.object({
    shelf: s('an existing shelf id, or "new"'),
    name: opt("only for a new shelf"),
    about: opt("only for a new shelf"),
    why: opt("one sentence"),
  }));
