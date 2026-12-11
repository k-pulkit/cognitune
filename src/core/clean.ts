/** Reading a model reply safely: every field is checked and cut to size before it is saved. */
import type { Grade, Verdict } from "./types.js";

export const VERDICTS: Verdict[] = ["right", "partial", "wrong"];
export const str = (v: unknown, max = 4000): string => (typeof v === "string" ? v.slice(0, max) : "");
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n) : undefined;
};
export const verdict = (v: unknown): Verdict => (VERDICTS.includes(v as Verdict) ? (v as Verdict) : "wrong");
export const strs = (v: unknown, max = 600, n = 12): string[] => arr(v).map((x) => str(x, max)).filter(Boolean).slice(0, n);
export const now = () => new Date().toISOString();

export function scoreOf(grades: Grade[]): number {
  if (!grades.length) return 0;
  const pts = grades.reduce((s, g) => s + (g.verdict === "right" ? 1 : g.verdict === "partial" ? 0.5 : 0), 0);
  return Math.round((pts / grades.length) * 100) / 100;
}

/** Run the jobs with at most `limit` in flight; results keep the jobs' order. */
export async function inParallel<T>(jobs: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return out;
}
