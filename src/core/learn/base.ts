import type { z } from "zod/v4";
import type { Agent } from "../agent/index.js";
import { check, parseJson, run, systemPrompt, type Task } from "../model.js";
import * as T from "../tasks.js";
import { ReplyCache } from "../storage.js";
import { type Collection, type ItemOf, type Store } from "../store.js";
import type { DiffSpec, Project } from "../types.js";
import { Workspace } from "../workspace.js";
import { UserError } from "../errors.js";


/** What every area of Learn shares: the store, the agent and its cached, checked calls, and a few readers. */
export class LearnBase {
  protected readonly cache: ReplyCache;

  constructor(
    protected readonly store: Store,
    protected readonly agent: Agent,
  ) {
    this.cache = new ReplyCache(store);
  }

  protected settings() {
    return this.store.settings();
  }

  /**
   * One task, one checked value (see model.ts). `cache` reuses an earlier reply to the exact same
   * prompt (a lens on an unchanged file is free the second time); `plan` runs the outline planner
   * first when "Plan first" is on.
   */
  protected async ask<S extends z.ZodType>(
    ws: Workspace, t: Task<S>, prompt0: string, opts: { cache?: boolean; plan?: boolean; timeoutMs?: number } = {},
  ): Promise<z.output<S>> {
    // The cache first: a hit needs no planner call either.
    const key = opts.cache ? this.cache.key(this.agent.name, systemPrompt(t), prompt0) : "";
    const hit = key ? this.cache.get(key) : undefined;
    if (hit) {
      try {
        const c = check(t, parseJson(hit));
        if ("value" in c) return c.value;
      } catch {
        /* a bad entry: ask again */
      }
    }
    let prompt = prompt0;
    if (opts.plan && this.settings()["generate.plan"]) {
      // Plan first, then write: the planner (a stronger model when one is set) outlines, the writer follows.
      const o = await this.ask(ws, T.plan(t), prompt0);
      prompt = `${prompt0}\n\nPLAN (from the planner; follow it):\n${o.outline}`;
    }
    const { value, text } = await run(this.agent, t, prompt, { cwd: ws.project.root, native: this.settings()["agent.structured"], timeoutMs: opts.timeoutMs });
    if (key) this.cache.set(key, text);
    return value;
  }

  protected bundle(ws: Workspace, files: string[]): string {
    return ws.bundle(files, this.settings()["context.maxBytes"]);
  }

  /**
   * Save what a model reply changed onto the item as it is saved now, not as it was read before the call:
   * while the model answered, the reader may have moved it to another shelf or another job may have saved it.
   */
  protected saveOver<C extends Collection>(pid: string, c: C, id: string, change: (fresh: ItemOf<C>) => ItemOf<C>): ItemOf<C> {
    const fresh = this.store.get(pid, c, id);
    if (!fresh) throw new UserError("it was deleted while the model was answering", 409);
    return this.store.put(pid, c, change(fresh));
  }

  /** The learner's margin notes on these files, when the setting is on. */
  protected notes(ws: Workspace, files: string[]): string | undefined {
    if (!this.settings()["notes.inPrompts"]) return undefined;
    const want = new Set(files);
    const lines = this.store
      .list(ws.project.id, "notes")
      .filter((n) => n.file && want.has(n.file))
      .map((n) => `${ws.rel(n.file!)}${n.line ? `:${n.line}` : ""}: ${n.text}`);
    return lines.length ? lines.join("\n").slice(0, 8000) : undefined;
  }

  protected diffText(ws: Workspace, diff: DiffSpec | undefined, files: string[]): string | undefined {
    if (!diff) return undefined;
    const want = new Set(files);
    const patches = ws.diff(diff).filter((f) => want.size === 0 || want.has(f.path)).map((f) => f.patch);
    return patches.join("\n").slice(0, this.settings()["context.maxBytes"] / 2);
  }

  protected hashes(ws: Workspace, files: string[]): Record<string, string> {
    return Object.fromEntries(files.map((f) => [f, ws.hash(f) ?? ""]));
  }

  /** Rough size of a prompt for these files, for the "~N tokens" line before a job. */
  estimate(project: Project, files: string[]): { bytes: number; tokens: number; cut: boolean } {
    const ws = new Workspace(project);
    const max = this.settings()["context.maxBytes"];
    const text = ws.bundle(files.map((f) => ws.guard(f)), max);
    return { bytes: text.length, tokens: Math.round(text.length / 3.5), cut: text.includes("(Not included, too large") };
  }
}
