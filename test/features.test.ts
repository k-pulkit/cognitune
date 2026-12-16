import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURES, migrateFeatures } from "../src/core/features.js";
import { DEFAULT_SETTINGS, Store } from "../src/core/store.js";
import type { Quiz } from "../src/core/types.js";

const home = () => new Store(mkdtempSync(join(tmpdir(), "cognitune-features-")));

describe("feature switches", () => {
  it("are all off by default, one key per feature", () => {
    for (const f of FEATURES) expect(DEFAULT_SETTINGS[`features.${f.id}`]).toBe(false);
  });

  it("a new install gets the defaults, written once", () => {
    const store = home();
    expect(migrateFeatures(store)).toEqual([]);
    expect(Object.keys(store.rawSettings()).filter((k) => k.startsWith("features."))).toHaveLength(FEATURES.length);
    expect(FEATURES.every((f) => store.settings()[`features.${f.id}`] === false)).toBe(true);
  });

  it("an existing user keeps on the features that hold their data, once", () => {
    const store = home();
    const root = mkdtempSync(join(tmpdir(), "cognitune-features-root-"));
    writeFileSync(join(root, "a.ts"), "x\n");
    const p = store.openProject(root);
    store.saveSettings({ "quiz.questions": 5 }); // settings from an older version: no feature keys
    // Strip the feature keys saveSettings filled in, as an older version would have written the file.
    const raw = store.rawSettings() as Record<string, unknown>;
    for (const k of Object.keys(raw)) if (k.startsWith("features.")) delete raw[k];
    store.write(join(store.home, "settings.json"), raw);
    store.put(p.id, "quizzes", { id: "q1", createdAt: new Date().toISOString() } as unknown as Quiz);

    expect(migrateFeatures(store)).toEqual(["quiz", "today", "progress"]);
    const s = store.settings();
    expect(s["features.quiz"]).toBe(true);
    expect(s["features.review"]).toBe(false);
    expect(s["features.today"]).toBe(true);
    expect(s["quiz.questions"]).toBe(5);
    // A later start leaves the user's choice alone.
    store.saveSettings({ "features.quiz": false });
    expect(migrateFeatures(store)).toEqual([]);
    expect(store.settings()["features.quiz"]).toBe(false);
  });
});
