/**
 * How big a lens is at each depth: the one table the prompt wording (prompts.ts: DEPTH, SCREENS) and the server's
 * caps on what the model sends back (lens-blocks.ts: CAPS) are read from, so they cannot drift apart.
 */
export type LensDepth = "overview" | "standard" | "deep";

/** [fewest, most]; the prompt asks for the range, the server keeps at most the top. */
type Range = readonly [number, number];

export const LENS_LIMITS: Record<LensDepth, {
  /** Steps asked for, and the most a plan may keep. */
  steps: Range; maxSteps: number;
  concepts: Range; gotchas: Range;
  /** "Also noticed" items kept. */
  noticed: number;
  /** Pitfalls and check questions on steps. */
  checks: boolean;
  /** Words per step body, and in the whole lens. */
  words: number; total: number;
}> = {
  overview: { steps: [3, 3], maxSteps: 4, concepts: [3, 3], gotchas: [0, 2], noticed: 3, checks: false, words: 50, total: 500 },
  standard: { steps: [4, 6], maxSteps: 7, concepts: [3, 5], gotchas: [1, 3], noticed: 4, checks: true, words: 100, total: 1200 },
  deep: { steps: [6, 8], maxSteps: 9, concepts: [4, 6], gotchas: [2, 5], noticed: 5, checks: true, words: 180, total: 2500 },
};

/** A range as the prompt writes it: "3", "4-6". */
export const rangeText = ([a, b]: Range) => (a === b ? `${a}` : `${a}-${b}`);

/** "about 1,200 words in all". */
export const totalText = (d: LensDepth) => `about ${LENS_LIMITS[d].total.toLocaleString("en-US")} words in all`;
