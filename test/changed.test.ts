import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changedItems } from "../src/core/changed.js";
import { Store } from "../src/core/store.js";
import type { Lens, Walk } from "../src/core/types.js";
import { Workspace } from "../src/core/workspace.js";

describe("Library items whose code changed", () => {
  it("lists an item once its file changes or goes, and only then", () => {
    const root = mkdtempSync(join(tmpdir(), "cognitune-changed-"));
    const a = join(root, "a.ts");
    const b = join(root, "b.ts");
    writeFileSync(a, "one\n");
    writeFileSync(b, "two\n");
    const store = new Store(mkdtempSync(join(tmpdir(), "cognitune-home-")));
    const p = store.openProject(root);
    const ws = new Workspace(p);
    const at = new Date().toISOString();
    store.put(p.id, "lenses", { id: "l1", projectId: p.id, createdAt: at, files: [a, b], fileHashes: { [a]: ws.hash(a)!, [b]: ws.hash(b)! } } as unknown as Lens);
    store.put(p.id, "walks", { id: "w1", projectId: p.id, createdAt: at, file: b, fileHash: ws.hash(b)!, blocks: [] } as unknown as Walk);
    expect(changedItems(store, p)).toEqual({});
    writeFileSync(a, "ONE\n");
    expect(changedItems(store, p)).toEqual({ l1: [a] });
    writeFileSync(b, "TWO\n");
    expect(changedItems(store, p)).toEqual({ l1: [a, b], w1: [b] });
  });

  it("a snapshot hashes a file once; a plain workspace reads it fresh", () => {
    const root = mkdtempSync(join(tmpdir(), "cognitune-snap-"));
    const a = join(root, "a.ts");
    writeFileSync(a, "one\n");
    const ws = new Workspace(new Store(mkdtempSync(join(tmpdir(), "cognitune-home-"))).openProject(root));
    const snap = ws.snapshot();
    const first = snap.hash(a);
    writeFileSync(a, "two\n");
    expect(snap.hash(a)).toBe(first);
    expect(ws.hash(a)).not.toBe(first);
  });
});
