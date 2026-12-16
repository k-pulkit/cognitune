import type { Collection, Store } from "./store.js";
import type { FeatureId, Settings } from "./types.js";

/**
 * The parts of cognitune a person can switch on. Lenses, guides, Explore, Changes and Library are always on;
 * these start off, so a new install shows only that core. A switch changes what the web app and the VS Code
 * extension show: data is kept and the API answers either way (.claude/sessions/cognitune/design/features.md).
 */
export interface Feature {
  id: FeatureId;
  label: string;
  about: string;
  /** Where its data lives: a project with an item here keeps the feature on after an update. */
  data: Collection[];
}

export const FEATURES: Feature[] = [
  { id: "review", label: "Review", about: "Spaced review of cards, the cards agent skill, and cards made from quiz misses.", data: ["cards"] },
  { id: "quiz", label: "Quizzes", about: "Quiz yourself on files, changes or a lens; your weak spots are kept.", data: ["quizzes", "misconceptions"] },
  { id: "practice", label: "Practice", about: "Fill in holes cut from real code, with hints and a review.", data: ["practice"] },
  { id: "teach", label: "Teach-back", about: "Explain code in your own words and get feedback.", data: ["teachbacks"] },
  { id: "tutor", label: "Tutor", about: "Ask follow-up questions in a thread about the code.", data: ["threads"] },
  { id: "walk", label: "Walk-throughs", about: "Step through one file or function, a stop at a time.", data: ["walks"] },
  { id: "hunt", label: "Bug hunts", about: "Find the bug planted in a copy of the code.", data: ["hunts"] },
  { id: "paths", label: "Paths", about: "Learning paths that order lenses, quizzes and practice.", data: ["paths"] },
  { id: "map", label: "Map", about: "A map of the project's files and how they connect.", data: [] },
  { id: "today", label: "Today", about: "A daily start page: what is due and what to do next.", data: [] },
  { id: "progress", label: "Progress", about: "How well you know each file, from what you have done.", data: [] },
  { id: "notes", label: "Notes", about: "Your own margin notes on lines in Explore.", data: ["notes"] },
];

export const featureKey = (id: FeatureId) => `features.${id}` as const;

/**
 * Once, on the first start of a version with switches: someone who already has quizzes or cards keeps those
 * features on; everything else takes its default. Writes the keys, so it never runs again.
 */
export function migrateFeatures(store: Store): FeatureId[] {
  const raw = store.rawSettings();
  if (Object.keys(raw).some((k) => k.startsWith("features."))) return [];
  const projects = store.projects();
  const has = (c: Collection) => projects.some((p) => {
    try {
      return store.list(p.id, c).length > 0;
    } catch {
      return false; // an unreadable item must not stop the server from starting
    }
  });
  const kept = FEATURES.filter((f) => f.data.some(has)).map((f) => f.id);
  // Someone who used any of those also had Today as the start page and Progress counting it: keep both.
  if (kept.length) kept.push("today", "progress");
  const patch: Partial<Settings> = {};
  for (const f of FEATURES) (patch as Record<string, boolean>)[featureKey(f.id)] = kept.includes(f.id);
  store.saveSettings(patch);
  return kept;
}
