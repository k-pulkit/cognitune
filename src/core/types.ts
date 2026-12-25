/** Shared shapes between the server and the web app. Plain data only, no functions. */

export interface Project {
  id: string;
  name: string;
  /** Absolute path of the main folder. */
  root: string;
  /** Extra folders read as context (docs, notes, a session folder). Read-only, like the root. */
  contexts: string[];
  addedAt: string;
  openedAt: string;
  /** JSON schemas for YAML files, for the YAML language server (on top of SchemaStore's well-known files). */
  yamlSchemas?: YamlSchema[];
}

/** A JSON schema (a URL, or a path relative to the project) and the files it describes (a glob). */
export interface YamlSchema {
  schema: string;
  files: string;
}

export interface TreeNode {
  name: string;
  /** Absolute path. */
  path: string;
  kind: "file" | "dir";
  children?: TreeNode[];
  /** On a root only: the folder held more files than the tree lists (the cap), so some are not shown. */
  cut?: boolean;
}

export interface FileContent {
  path: string;
  rel: string;
  lang: string;
  text: string;
  hash: string;
  truncated: boolean;
}

export interface DiffFile {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  additions: number;
  deletions: number;
  patch: string;
}

export interface GitRepo {
  /** Absolute path of the repo folder. */
  path: string;
  /** Path shown to the user (relative to the project). */
  name: string;
  branch: string;
}

export interface DiffSpec {
  /** Repo folder; empty or missing means the project root. */
  repo?: string;
  base: string;
  /** Empty string means the working tree; "STAGED" means the index (staged changes only). */
  head: string;
}

export interface LensKind {
  id: string;
  label: string;
  question: string;
  blurb: string;
}

export interface Concept {
  term: string;
  explain: string;
  /** A tiny concrete example or analogy. */
  example?: string;
  file?: string;
  line?: number;
}

export interface DeepDive {
  /** The idea of the step, as a claim. */
  title: string;
  file?: string;
  /** The key line. */
  line?: number;
  /** The lines shown next to the text. */
  startLine?: number;
  endLine?: number;
  body: string;
  pitfall?: string;
  check?: { q: string; a: string };
  /** The part of the answer this step belongs to; consecutive steps with one part sit under one heading. */
  part?: string;
}

export interface Lens {
  id: string;
  projectId: string;
  createdAt: string;
  kind: string;
  question: string;
  files: string[];
  diff?: DiffSpec;
  title: string;
  summary: string;
  concepts: Concept[];
  /** Markdown; may hold one mermaid block. */
  intuition: string;
  deepDives: DeepDive[];
  /** One sentence: the mental model. Missing on lenses made before 0.2. */
  tldr?: string;
  whyItMatters?: string;
  gotchas?: string[];
  nextSteps?: { file: string; why: string }[];
  depth?: "overview" | "standard" | "deep";
  /** File hash when the lens was made; a later change shows a "refresh" banner. */
  fileHashes?: Record<string, string>;
  /** The learner's own take before the lens (sketch first, or a prediction on a change). */
  sketch?: string;
  /** Where the lens disagrees with or adds to the sketch. */
  differences?: string[];
  /** Trace lens only: a step-by-step run on a toy input. */
  trace?: Trace;
  /** Questions asked after reading, each answered on top of the lens (oldest first). */
  followUps?: LensFollowUp[];
  /** "agent": written by a coding agent and saved with `cognitune lens import`, not made by cognitune's model. */
  by?: "agent";
  /** Markdown: the decision, for a "can we / should we / which" question; often a small When | Do table. */
  verdict?: string;
  /** True and useful facts that do not answer the question; shown folded at the end. */
  alsoNoticed?: string[];
  /** The reader's extra instruction for how to write it ("focus on X", "shorter"); kept on refresh. */
  steer?: string;
  /** Blocks the reader revised in place, newest last; each can be undone. */
  edits?: LensEdit[];
  /** The shelf this lens sits on; missing (or a shelf that is gone) = Unshelved. */
  shelf?: string;
  /** Placed by the reader (moved by hand, or re-shelved with a steer): Organize and shelf rework leave it alone. */
  shelfPinned?: boolean;
  /** The last targeted update (a refresh or rework that rewrote only some blocks): what changed. */
  update?: { at: string; kind: "refresh" | "rework"; note: string; changed: string[] };
  /** The guide this lens was made from ("Make a lens" on the Guide tab). The only stored side of the link. */
  guideId?: string;
}

/** Something made for a file (a lens, quiz, walk...), for the "Related" list beside an open file. */
export interface RelatedItem {
  kind: "guide" | "lens" | "quiz" | "walk" | "practice" | "hunt" | "teachback" | "tutor" | "card" | "note";
  id: string;
  title: string;
  createdAt: string;
  /** A short status: "best 75%", "3/5 checked", "not taken". */
  note?: string;
}

/** Anything that can sit on a Library shelf (lenses carry the same two fields). */
export interface Shelved {
  /** The shelf it sits on; missing (or a shelf that is gone) = Unshelved. */
  shelf?: string;
  /** Placed by the reader: Organize and shelf rework leave it alone. */
  shelfPinned?: boolean;
}

/** The Library collections that use shelves; all share one set of topic shelves. */
/** Every kind of item that sits on the shared topic shelves (each is also a store collection). */
export const SHELF_KINDS = ["lenses", "guides", "quizzes", "teachbacks", "walks", "practice", "hunts", "threads"] as const;
export type ShelfKind = (typeof SHELF_KINDS)[number];

/** A topic group of lenses in the Library, named by the agent (Organize) or the reader. */
export interface Shelf {
  id: string;
  projectId: string;
  createdAt: string;
  name: string;
  /** One line: what belongs here. Sent to the agent so it places new lenses the same way each time. */
  about: string;
}

/**
 * A part of a lens that can be rewritten on its own: "tldr" (with why it matters), "summary", "verdict",
 * "intuition", "concepts", "gotchas", "alsoNoticed", or "step:N" (0-based walkthrough step).
 */
export type LensBlockId = string;

export interface LensEdit {
  at: string;
  block: LensBlockId;
  instruction: string;
  selection?: string;
  /** The block's fields before the edit, to undo it. */
  before: Partial<Lens> | { step: number; dive: DeepDive };
}

export interface LensFollowUp {
  at: string;
  question: string;
  /** Files added as context for this question, beyond the lens's own. */
  files: string[];
  /** Markdown. */
  answer: string;
  deepDives: DeepDive[];
}

export interface TraceStep {
  file?: string;
  line?: number;
  /** Variable name -> value as text, after this step. */
  state: Record<string, string>;
  note: string;
}

export interface Trace {
  input: string;
  steps: TraceStep[];
}

export interface Question {
  id: string;
  prompt: string;
  file?: string;
  line?: number;
  /** What the question tests, shown after grading. */
  focus: string;
  /** Weak-spot quizzes: the misconception this question probes. */
  misconceptionId?: string;
}

export interface Answer {
  qid: string;
  answer: string;
  sure: boolean;
}

export type Verdict = "right" | "partial" | "wrong";

export interface Grade {
  qid: string;
  verdict: Verdict;
  feedback: string;
  modelAnswer: string;
  /** Wrong / partial only: what the learner believes that is not so, in one line. */
  misconception?: string;
}

export interface Attempt {
  at: string;
  answers: Answer[];
  grades: Grade[];
  /** 0..1, partial counts half. */
  score: number;
}

export interface Quiz extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  title: string;
  files: string[];
  /** File hash when the quiz was made; a later change makes a pass stale. */
  fileHashes: Record<string, string>;
  diff?: DiffSpec;
  lensId?: string;
  questions: Question[];
  attempts: Attempt[];
}

export interface Hole {
  id: number;
  /** 1-based, inclusive, lines of the original file. */
  startLine: number;
  endLine: number;
  intent: string;
  hints: string[];
  /** The file (absolute path) the hole is cut from. Old single-file practices leave it empty; see Practice.files. */
  file?: string;
}

export interface HoleReview {
  id: number;
  verdict: Verdict;
  feedback: string;
}

/** One file of a practice: its real text, the copy with holes, and the learner's current version. */
export interface PracticeFile {
  path: string;
  original: string;
  holed: string;
  attempt: string;
}

export interface Practice extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  /** What the exercise trains, in a sentence: "retry with backoff", "how a job is scheduled". */
  concept?: string;
  /** All files involved. Files with no hole are read-only context. Old practices lack this; the server fills it in. */
  files?: PracticeFile[];
  /** The first file, kept so old data and old readers still work. */
  file: string;
  level: 1 | 2 | 3 | 4;
  original: string;
  holed: string;
  holes: Hole[];
  attempt: string;
  review?: { at: string; holes: HoleReview[]; summary: string };
}

export type JobKind =
  | "lens" | "quiz" | "grade" | "practice" | "review"
  | "teachback" | "tutor" | "walk" | "walkcheck" | "hunt" | "huntgrade" | "path" | "shelve" | "lspinstall" | "guide";

export interface Job {
  id: string;
  kind: JobKind;
  projectId: string;
  status: "running" | "done" | "failed";
  error?: string;
  /** Id of the lens / quiz / practice the job made or updated. */
  resultId?: string;
  startedAt: string;
  endedAt?: string;
  /** What it is about, for people: "Rework · Watermarks vs fixed windows", "Quiz · queue.ts +2". */
  label?: string;
  /** The id of the thing it works on (a lens being reworked, a quiz being graded), so its page can pick the job up again. */
  target?: string;
  /** For jobs that work on any kind of item (re-shelving): the collection `target` belongs to, so links open the right page. */
  targetKind?: ShelfKind;
}

/**
 * understood: passed a check and the file has not changed since; fading: understood, but no
 * retrieval for a while; stale: passed, then the file changed; seen: touched, never passed.
 */
export type FileLevel = "new" | "seen" | "understood" | "fading" | "stale";

export interface FileProgress {
  path: string;
  level: FileLevel;
  lenses: number;
  quizzes: number;
  bestScore: number | null;
  practices: number;
  /** Teach-backs, walkthroughs and bug hunts on the file. */
  other: number;
  /** Last time you recalled something about the file (quiz, card, teach-back, walk, hunt). */
  lastRetrieval: string | null;
}

export interface Settings {
  "agent.mode": "auto" | ModelProvider | "fake";
  /** The order Auto tries the providers in, first found wins: ids joined with commas. */
  "agent.order": string;
  /** The same for the reading helper (Alt on a name); empty = whatever everything else uses. */
  "helper.order": string;
  /** Minutes the helper's agent stays running after its last answer. */
  "helper.idleMin": number;
  "agent.model": string;
  /** Model that plans content before "agent.model" writes it (Claude CLI and API key). Empty = same as the writer. */
  "agent.planModel": string;
  /** Plan first, then write in parts, instead of one model call. */
  "generate.plan": boolean;
  "agent.claudeCommand": string;
  "agent.codexCommand": string;
  /** Empty = the CLI's own default model. */
  "agent.codexModel": string;
  /** Plan calls on Codex; empty = the writer model plans too. */
  "agent.codexPlanModel": string;
  "agent.copilotCommand": string;
  "agent.copilotModel": string;
  /** Plan calls on Copilot; empty = the writer model plans too. */
  "agent.copilotPlanModel": string;
  "agent.timeoutSec": number;
  /** Use a backend's own structured output where it has one and the task allows it (.claude/sessions/cognitune/design/structured-output.md). */
  "agent.structured": boolean;
  "quiz.questions": number;
  "quiz.passMark": number;
  "context.maxBytes": number;
  /** Turn each wrong or partial quiz answer into a review card. */
  "cards.fromMisses": boolean;
  /** Days without recall before "understood" becomes "fading". */
  "progress.fadeDays": number;
  /** Send your margin notes with the code in prompts. */
  "notes.inPrompts": boolean;
  /** Days an archived item is kept before it is removed for good. 0 = keep forever. */
  "storage.archiveDays": number;
  /** Most megabytes for the model reply cache; oldest entries go first. */
  "storage.cacheMB": number;
  /** Most graded attempts kept per quiz (the best one is always kept). */
  "storage.maxAttempts": number;
  /** Language servers in code editors (argument hints, docs, completions). The command overrides where the server is found. */
  "lsp.python": boolean;
  "lsp.pythonCommand": string;
  "lsp.typescript": boolean;
  "lsp.typescriptCommand": string;
  "lsp.yaml": boolean;
  "lsp.yamlCommand": string;
  /** Feature switches (src/core/features.ts): presentation only, off by default. */
  "features.review": boolean;
  "features.quiz": boolean;
  "features.practice": boolean;
  "features.teach": boolean;
  "features.tutor": boolean;
  "features.walk": boolean;
  "features.hunt": boolean;
  "features.paths": boolean;
  "features.map": boolean;
  "features.today": boolean;
  "features.progress": boolean;
  "features.notes": boolean;
}

/** One place a name is written. `line` from 1, `col` from 0. */
export interface NameUse {
  path: string;
  line: number;
  col: number;
  text: string;
}

export type FeatureId = "review" | "quiz" | "practice" | "teach" | "tutor" | "walk" | "hunt" | "paths" | "map" | "today" | "progress" | "notes";

export interface AgentInfo {
  mode: string;
  name: string;
  ready: boolean;
  detail: string;
  /** Which providers were found on this machine. */
  available: Record<string, boolean>;
}

// ---- review cards ------------------------------------------------------

export type Rating = "again" | "hard" | "good" | "easy";

/** FSRS scheduler state, dates as ISO strings. */
export interface CardState {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export interface Card {
  id: string;
  projectId: string;
  createdAt: string;
  kind: "miss" | "concept" | "own";
  front: string;
  back: string;
  file?: string;
  line?: number;
  source?: { quizId?: string; lensId?: string; qid?: string };
  /** "agent": written by a coding agent and saved with `cognitune cards import`. */
  by?: "agent";
  fsrs: CardState;
  /** Last reviews, newest last (capped). */
  reviews: { at: string; rating: Rating }[];
  suspended?: boolean;
}

export interface Misconception {
  id: string;
  projectId: string;
  createdAt: string;
  text: string;
  file?: string;
  line?: number;
  /** Where it came from: "quiz", "teachback", "walk", "hunt". */
  from: string;
  sourceId: string;
  /** How many times it showed up again. */
  seen: number;
  resolvedAt?: string;
}

// ---- produce-first activities ------------------------------------------

export interface Teachback extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  files: string[];
  fileHashes: Record<string, string>;
  text: string;
  /** Set when explaining a change (from the Changes page). */
  diff?: DiffSpec;
  grade?: { score: number; right: string[]; missing: string[]; wrong: string[]; summary: string };
}

export interface ChatMessage {
  role: "user" | "tutor";
  text: string;
  at: string;
  /** Tutor turns: 1 nudge, 2 hint, 3 worked answer. */
  hintLevel?: number;
}

export interface Thread extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  title: string;
  files: string[];
  /** Set when the chat is about a change (from the Changes page); every turn sees the diff. */
  diff?: DiffSpec;
  messages: ChatMessage[];
}

export interface WalkBlock {
  startLine: number;
  endLine: number;
  title: string;
  why: string;
  /** Markdown teaching text for this block (walks made before 0.3 only have "why"). */
  explain?: string;
  /** Markdown: a worked example with real values and a small code sample. */
  example?: string;
  question: string;
  answer?: string;
  verdict?: Verdict;
  feedback?: string;
}

export interface Walk extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  file: string;
  fileHash: string;
  blocks: WalkBlock[];
  /** Blocks the reader revised in place, newest last; each can be undone. */
  edits?: { at: string; block: number; instruction: string; before: WalkBlock }[];
}

/** What a guide note is about, shown as a small chip. */
export const GUIDE_FLAGS = ["behavior", "api", "data", "error", "test", "perf", "security", "todo"] as const;
export type GuideFlag = (typeof GUIDE_FLAGS)[number];
/** How important a note is; sets its colour. minor: safe to skim. core: the main logic. attention: check this. */
export const GUIDE_WEIGHTS = ["minor", "core", "attention"] as const;
export type GuideWeight = (typeof GUIDE_WEIGHTS)[number];
/** How many notes the reader wants: light for code they know, thorough for code new to them. */
export const GUIDE_DEPTHS = ["light", "standard", "thorough"] as const;
export type GuideDepth = (typeof GUIDE_DEPTHS)[number];

/** One agent note under one line of a guide's code. */
export interface GuideNote {
  id: string;
  file: string;
  line: number;
  /** Which side of a diff the line is on; always "new" for a guide of plain files. */
  side: "old" | "new";
  /** The line's text when the guide was made, trimmed: finds the line again after an edit. */
  anchor: string;
  /** What the folded note shows, 3-8 words. */
  title: string;
  weight: GuideWeight;
  /** Up to 2. */
  flags: GuideFlag[];
  /** Markdown, a few sentences. */
  text: string;
  /** Other notes this one leads to, by id. */
  links: { to: string; label: string }[];
  /**
   * Set on a note the reader asked for: the answer to a question on selected lines (or a pointer the
   * answer added elsewhere). `lines` is the selected range; the note sits under its last line.
   */
  asked?: { question: string; lines?: [number, number] };
  /** Questions the reader asked on this note, oldest first, with their answers. */
  thread?: GuideReply[];
}

/** One question on a note and its answer. */
/** At most this many questions on one note. */
export const GUIDE_THREAD_MAX = 10;

export interface GuideReply {
  question: string;
  answer: string;
  at: string;
  /** Notes the answer points to (existing notes or pointer notes it added). */
  links?: { to: string; label: string }[];
}

/**
 * Short agent notes shown inside the code being read: under lines of a diff (Changes) or of
 * files (Explore). `route` is the reading order; with the links it forms the guide's map.
 */
export interface Guide extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  title: string;
  /** The brief: a few sentences on what the whole selection does, why, and where to start. */
  summary: string;
  /** The reader's extra instruction, kept for "Make again". */
  steer?: string;
  /** Missing on guides made before depth existed: those were "standard". */
  depth?: GuideDepth;
  /** What the guide is about. `key` tells whether the code on screen is still the code it was made for. */
  scope: ({ kind: "diff"; diff: DiffSpec } | { kind: "files" }) & {
    files: string[];
    /**
     * The files the reader ticked, when some had no notes to take (binary, rename-only, unchanged).
     * The key is taken over these, so the Library's "changed" mark and the guide's link use them.
     */
    picked?: string[];
    key: string;
    /** Per file, a hash of the code the model saw for it; an update sends back only files whose hash differs. */
    fileHashes?: Record<string, string>;
  };
  notes: GuideNote[];
  /** Note ids in reading order. */
  route: string[];
  /** The files in the order to review them, each with a few words on why it comes there. */
  order: { file: string; why: string }[];
}

/** A guide as the routes send it: with its linked lens, found by `Lens.guideId`, not stored on the guide. */
export type GuideRead = Guide & {
  lensId?: string;
  /** The guides list only: the code is no longer what the guide was made for. */
  changed?: boolean;
};

export interface PlantedBug {
  line: number;
  original: string;
  buggy: string;
  what: string;
}

export interface HuntMark {
  line: number;
  why: string;
}

export interface Hunt extends Shelved {
  id: string;
  projectId: string;
  createdAt: string;
  file: string;
  fileHash: string;
  level: 1 | 2 | 3;
  /** The file with the bugs in it (a copy; your folder is never touched). */
  text: string;
  /** Hidden from the page until graded. */
  planted: PlantedBug[];
  marks: HuntMark[];
  grade?: {
    at: string;
    found: { line: number; what: string; feedback: string }[];
    missed: { line: number; what: string }[];
    falseAlarms: { line: number; feedback: string }[];
    score: number;
  };
}

// ---- orientation ---------------------------------------------------------

export interface GraphNode {
  path: string;
  /** How many files import this one. */
  fanIn: number;
  fanOut: number;
}

export interface Graph {
  nodes: GraphNode[];
  edges: { from: string; to: string }[];
  /** When the server built it (it keeps one until asked to refresh). */
  builtAt?: string;
}

export type StopActivity = "lens" | "walk" | "quiz" | "teachback";

export interface PathStop {
  title: string;
  files: string[];
  why: string;
  activity: StopActivity;
}

export interface LearningPath {
  id: string;
  projectId: string;
  createdAt: string;
  title: string;
  stops: PathStop[];
}

export interface GlossaryTerm {
  term: string;
  explains: { text: string; lensId: string; lensTitle: string }[];
  files: string[];
}

export interface Note {
  id: string;
  projectId: string;
  createdAt: string;
  file?: string;
  line?: number;
  lensId?: string;
  text: string;
}

export interface Today {
  due: number;
  newCards: number;
  weak: Misconception[];
  attention: FileProgress[];
  nextStop: { pathId: string; title: string; index: number; stop: PathStop } | null;
  streak: number;
  suggestion: { text: string; files: string[]; activity: string } | null;
}

export interface StorageItem {
  id: string;
  group: string;
  project?: string;
  label: string;
  bytes: number;
  at: string;
}

export interface StorageUsage {
  home: string;
  totalBytes: number;
  parts: { name: string; bytes: number; files: number }[];
  lastPrune: { at: string; removed: number; freedBytes: number } | null;
}

/** The cognitune-guide skill for coding agents (see core/skills.ts), for the user or one project. */
export type SkillScope = "user" | "project";
export interface SkillStatus { name: string; what: string; scope: SkillScope; path: string; paths: string[]; installed: boolean; version?: string; current: boolean }
/** Whether a plain `cognitune` runs the agent launcher: its folder on PATH, through the shell's startup files. */
export interface PathStatus {
  supported: boolean;
  /** `<cognitune home>/bin`. */
  bin: string;
  /** In this server's own PATH (a terminal opened after the change has it too). */
  inPath: boolean;
  files: { file: string; added: boolean }[];
}
export interface SkillsRead { version: string; skills: SkillStatus[]; path?: PathStatus }

/** A backend whose models Settings can list. */
export const MODEL_PROVIDERS = ["claude", "codex", "copilot", "sdk"] as const;
/** A preference order from settings: the ids it names, then any it leaves out, so a new provider is never lost. */
export function providerOrder(text: string): ModelProvider[] {
  const named = text.split(",").map((x) => x.trim()).filter((x): x is ModelProvider => (MODEL_PROVIDERS as readonly string[]).includes(x));
  return [...new Set([...named, ...MODEL_PROVIDERS])];
}
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

/** Settings keys whose value is text. */
export type TextSetting = { [K in keyof Settings]: Settings[K] extends string ? K : never }[keyof Settings];

/**
 * Each backend's own settings: the command it runs (none for the API key), the model that writes and the model that
 * plans. The one place a backend's keys are named: the adapters, the status line and Settings read it.
 */
export const BACKEND_SETTINGS: Record<ModelProvider, { command?: TextSetting; model: TextSetting; plan: TextSetting }> = {
  claude: { command: "agent.claudeCommand", model: "agent.model", plan: "agent.planModel" },
  codex: { command: "agent.codexCommand", model: "agent.codexModel", plan: "agent.codexPlanModel" },
  copilot: { command: "agent.copilotCommand", model: "agent.copilotModel", plan: "agent.copilotPlanModel" },
  sdk: { model: "agent.model", plan: "agent.planModel" },
};

export interface ModelOption {
  id: string;
  label?: string;
  /** Who makes the model (Copilot's list), for headings in the picker. */
  group?: string;
}

/** What a backend accepts, and where the list came from. `error` set = the fetch failed; type a name instead. */
export interface ModelList {
  provider: ModelProvider;
  /** asked: Copilot named its models when asked (it has no list command). */
  source: "cli" | "api" | "aliases" | "suggested" | "asked";
  models: ModelOption[];
  error?: string;
  /** When it was fetched; a fetched list is kept until Refresh. */
  fetchedAt?: string;
}
