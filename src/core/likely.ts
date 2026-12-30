import { readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, relative, sep } from "node:path";

/**
 * The files of a project that probably matter for a question, best first: found in a moment by plain signals, so
 * that the agent starts from a short list and not from thousands of paths. It decides itself which to open.
 */

export interface LikelyFile { rel: string; why: string }

export interface LikelyFor {
  root: string;
  /** Absolute paths. */
  files: string[];
  /** The repository the reader is in, when the project holds several: its files are read first and count more. */
  repo?: string;
  /** The file on screen, and its text there. */
  open?: { path: string; text: string };
  /** The name asked about: looked for as a whole word. */
  name?: string;
  /** Words in the reader's own language: a question. */
  question?: string;
  /** The answer a follow-up is about: the names in it say what a short "and why?" means. */
  said?: string;
  /** Paths, from the root, that are part of the change on screen. */
  changed?: string[];
}

/** Files read at most, the nearest first, and for how long: a huge project gets a rougher list, not a slow one. */
const MAX_READ = 6000;
const BUDGET_MS = 1200;
const MAX_BYTES = 300_000;
const TOP = 40;
/** Taken off in another repository: a name that is common says less there. */
const OTHER_REPO = 3;
/** Never the place that explains something. */
const NOISE = /(^|\/)(node_modules|dist|build|out|vendor|third_party|\.git|__snapshots__|coverage)\/|\.(min\.\w+|map|lock|snap|svg|png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp[34]|wav|bin|exe|dylib|so|csv|parquet|ipynb)$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;
const TEST = /(^|\/)(tests?|__tests__|spec|e2e|fixtures?)\/|[._-](test|spec)\.\w+$|Tests?\.\w+$/;
const STOP = new Set("the and for are was were has have had does did done what when where which who why how that this these those with from into than then them they their there here can could should would will may might must not but its our your you all any some each every about after before while because work works working happen happens happening code file files function functions class method line lines project change changes changed explain show tell mean means used use uses using get gets make makes".split(" "));

/** The words of a question worth looking for, without the endings that code leaves out ("failing" finds `fail`). */
export function wordsOf(question: string): string[] {
  const all = question.match(/[\p{L}\p{N}_$]+/gu) ?? [];
  const stem = (w: string) => (/_|[a-z][A-Z]/.test(w) ? w : w.toLowerCase().replace(/(?<=.{3})(?:ing|ed|es|s)$/, "").replace(/([bdgmnpt])\1$/, "$1")).toLowerCase();
  return [...new Set(all.filter((w) => w.length > 2 && !STOP.has(w.toLowerCase())).map(stem))].slice(0, 8);
}

/** Names written in backticks in an answer: not file places like `a.ts:12`. */
const namesIn = (said = "") => [...said.matchAll(/`([\p{L}_$][\p{L}\p{N}_$]*)(?:\(\))?`/gu)].map((m) => m[1]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}_$])${escape(s)}(?![\\p{L}\\p{N}_$])`, "u");
/** "src/retry-queue.test.ts" → "retry-queue": what an import, or a type named after its file, calls it. */
const stemOf = (path: string) => basename(path).replace(/\..*$/, "");
/** Names many files share say nothing about which one is meant. */
const COMMON = new Set(["index", "main", "mod", "utils", "util", "types", "type", "init", "__init__", "test", "tests", "app", "config", "readme", "package"]);

export async function likelyFiles(x: LikelyFor, now: () => number = Date.now): Promise<LikelyFile[]> {
  const open = x.open?.path, here = open ? dirname(open) : x.root;
  const rel = (f: string) => relative(x.root, f).split(sep).join("/");
  const apart = (f: string) => relative(here, dirname(f)).split(sep).filter(Boolean).length;
  const away = (f: string) => (x.repo && !f.startsWith(x.repo + sep) ? 1 : 0);
  const words = x.question ? wordsOf([x.question, ...namesIn(x.said).slice(0, 4)].join(" ")) : [];
  const name = x.name ? word(x.name) : undefined;
  const names = open && !COMMON.has(stemOf(open).toLowerCase()) && stemOf(open).length > 2 ? word(stemOf(open)) : undefined;
  const changed = new Set(x.changed);
  // What the open file may call another file by: a part of a path or import, or a type. Not each word of its comments.
  const said = new Set(x.open?.text.match(/(?<=[/"'`.]|\b(?:import|from|require|include|use)\s)[\p{L}\p{N}_$-]+|(?<![\p{L}\p{N}_$])\p{Lu}[\p{L}\p{N}_$]+/gu) ?? []);

  const files = x.files.filter((f) => f !== open && !NOISE.test(rel(f))).map((f) => ({ f, far: apart(f), away: away(f) })).sort((a, b) => a.away - b.away || a.far - b.far).slice(0, MAX_READ);
  const found: { rel: string; far: number; away: number; path: string; uses: boolean; named: boolean; naming: boolean; words: string[] }[] = [];
  const until = now() + BUDGET_MS;
  for (let i = 0; i < files.length; i += 64) {
    const read = now() < until;
    found.push(...await Promise.all(files.slice(i, i + 64).map(async ({ f, far, away }) => {
      const text = read ? await stat(f).then((s) => (s.isFile() && s.size <= MAX_BYTES ? readFile(f, "utf8") : ""), () => "").catch(() => "") : "";
      const low = words.length ? text.toLowerCase() : "", stem = stemOf(f);
      return {
        rel: rel(f), far, away, path: rel(f).toLowerCase(), uses: !!name?.test(text), named: !COMMON.has(stem.toLowerCase()) && stem.length > 2 && said.has(stem),
        naming: !!names?.test(text), words: words.filter((w) => low.includes(w)),
      };
    })));
  }
  // A word that few files have says more than one that is everywhere.
  const rare = new Map(words.map((w) => [w, Math.log2(1 + found.length / Math.max(1, found.filter((f) => f.words.includes(w)).length))]));
  const top = Math.max(1, Math.log2(1 + found.length));
  const users = found.filter((f) => f.uses).length;
  return found.map((f) => {
    const why: string[] = [];
    let score = Math.max(0, 1.5 - f.far * 0.5) - f.away * OTHER_REPO + (/\.(md|mdx|txt|rst|json|ya?ml|toml)$/i.test(f.rel) ? -1 : 0) + (TEST.test(f.rel) ? -1.5 : 0);
    const add = (n: number, say: string) => { score += n; why.push(say); };
    if (changed.has(f.rel)) add(6, "in this change");
    if (f.uses) add(2 + 5 * Math.log2(1 + found.length / users) / top, `has ${x.name}`);
    if (f.named) add(4, `named in ${basename(open!)}`);
    if (f.naming) add(3, `names ${stemOf(open!)}`);
    const inPath = words.filter((w) => f.path.includes(w));
    if (inPath.length) add(3 * inPath.length, `path: ${inPath.join(", ")}`);
    if (f.words.length) add(f.words.reduce((n, w) => n + 4 * rare.get(w)! / top, 0), `has: ${f.words.join(", ")}`);
    return { rel: f.rel, why: why.join("; "), score };
  }).filter((f) => f.why).sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel)).slice(0, TOP).map(({ rel: r, why }) => ({ rel: r, why }));
}

/** The folders of a large project with how many files each holds: where to look, in few lines. */
export function foldersOf(rels: string[], max = 60): string[] {
  const count = new Map<string, number>();
  for (const r of rels) {
    const dir = r.split("/").slice(0, -1).slice(0, 3).join("/") || ".";
    count.set(dir, (count.get(dir) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, max).sort((a, b) => a[0].localeCompare(b[0])).map(([d, n]) => `${d}/ (${n})`);
}
