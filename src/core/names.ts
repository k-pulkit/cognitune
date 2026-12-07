/**
 * Names in code, for completions in the practice editor and the teach-back and bug-hunt boxes.
 *
 * This is word matching, not a parser: it knows which names appear in a file and which attributes
 * follow which names (`state.start_at`), not what type anything has. It is shared by the server
 * (the repo-wide index) and the web app (names in the text you are editing), so it imports nothing.
 */

/** Names and `object.attribute` pairs found in some code, with how often each name appears. */
export interface Names {
  /** Identifiers, most frequent first. */
  words: string[];
  /** For a name, the attributes seen after it: `state` -> [`start_at`, `status`]. */
  attrs: Record<string, string[]>;
  /** Every attribute seen after any name, most frequent first. */
  members: string[];
}

export interface NameCounts {
  words: Map<string, number>;
  attrs: Map<string, Map<string, number>>;
  members: Map<string, number>;
}

const IDENT = /[A-Za-z_$][\w$]*/g;
const PAIR = /([A-Za-z_$][\w$]*)\s*(?:\.|->|::)\s*([A-Za-z_$][\w$]*)/g;
/** Shorter names are not worth completing. */
const MIN_LEN = 3;
const MAX_WORDS = 6000;
const MAX_MEMBERS = 4000;
const MAX_ATTRS_PER_NAME = 60;

export function emptyCounts(): NameCounts {
  return { words: new Map(), attrs: new Map(), members: new Map() };
}

const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);

/** Count the names in one text into `into` (or a new set of counts). */
export function countNames(text: string, into: NameCounts = emptyCounts()): NameCounts {
  for (const m of text.matchAll(IDENT)) if (m[0].length >= MIN_LEN) bump(into.words, m[0]);
  for (const m of text.matchAll(PAIR)) {
    const [, obj, attr] = m;
    if (attr.length < 2) continue;
    let a = into.attrs.get(obj);
    if (!a) into.attrs.set(obj, (a = new Map()));
    bump(a, attr);
    bump(into.members, attr);
  }
  return into;
}

/** Add `b` into `a` (a file's counts into the project's). */
export function addCounts(a: NameCounts, b: NameCounts): NameCounts {
  for (const [k, n] of b.words) bump(a.words, k, n);
  for (const [k, n] of b.members) bump(a.members, k, n);
  for (const [obj, m] of b.attrs) {
    let t = a.attrs.get(obj);
    if (!t) a.attrs.set(obj, (t = new Map()));
    for (const [k, n] of m) bump(t, k, n);
  }
  return a;
}

/** Take `b` out of `a` (a file left out of the project's counts). */
export function subCounts(a: NameCounts, b: NameCounts): NameCounts {
  const drop = (m: Map<string, number>, k: string, n: number) => {
    const left = (m.get(k) ?? 0) - n;
    if (left > 0) m.set(k, left);
    else m.delete(k);
  };
  for (const [k, n] of b.words) drop(a.words, k, n);
  for (const [k, n] of b.members) drop(a.members, k, n);
  for (const [obj, m] of b.attrs) {
    const t = a.attrs.get(obj);
    if (!t) continue;
    for (const [k, n] of m) drop(t, k, n);
    if (!t.size) a.attrs.delete(obj);
  }
  return a;
}

/** A copy, so the cached project counts are never changed by a request. */
export function cloneCounts(c: NameCounts): NameCounts {
  return addCounts(emptyCounts(), c);
}

const top = (m: Map<string, number>, n: number) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k]) => k);

/** Counts to the compact form sent to the browser, capped so a big repo stays small. */
export function toNames(c: NameCounts): Names {
  const words = top(c.words, MAX_WORDS);
  const keep = new Set(words);
  const attrs: Record<string, string[]> = {};
  for (const [obj, m] of c.attrs) if (keep.has(obj)) attrs[obj] = top(m, MAX_ATTRS_PER_NAME);
  return { words, attrs, members: top(c.members, MAX_MEMBERS) };
}

/** Names in one text, ready to use. */
export function namesIn(text: string): Names {
  return toNames(countNames(text));
}
