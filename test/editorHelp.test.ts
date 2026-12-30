import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { helpText } from "../extension/src/helpText";
import { Taps } from "../extension/src/taps";
import { patchOf } from "../src/core/workspace.js";

describe("Alt+A: one press, two, or held", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  /** What happens for presses this far apart. */
  const press = (...gaps: number[]) => {
    const did: string[] = [];
    const t = new Taps({ first: () => did.push("first"), alone: () => did.push("alone"), twice: () => did.push("twice") });
    for (const g of gaps) {
      vi.advanceTimersByTime(g);
      t.press();
    }
    vi.advanceTimersByTime(2000);
    return did;
  };
  it("asks once for one press, and only after it is clear that no second one follows", () => expect(press(0)).toEqual(["first", "alone"]));
  it("asks nothing for the first of two quick presses", () => {
    expect(press(0, 120)).toEqual(["first", "twice"]);
    expect(press(0, 280)).toEqual(["first", "twice"]);
  });
  it("still takes a slower second press, after the first was asked", () => expect(press(0, 390)).toEqual(["first", "alone", "twice"]));
  it("takes a held key as one press, at a fast and a slow repeat rate", () => {
    expect(press(0, 225, 30, 30, 30, 30)).toEqual(["first", "alone"]);
    expect(press(0, 380, 90, 90, 90)).toEqual(["first", "alone"]);
  });
  it("takes two far presses as two", () => expect(press(0, 900)).toEqual(["first", "alone", "first", "alone"]));
});

describe("an answer as text for the editor", () => {
  const files = ["/p/src/queue.ts", "/p/src/worker.ts"];
  const text = (md: string, more = {}) => decodeURIComponent(helpText(md, { files, root: "/p", file: files[0], ...more }));
  it("turns places in the code into links that open them", () => {
    expect(text("see `worker.ts:15` and line 3")).toBe('see [`worker.ts:15`](command:cognitune.help.go?[{"file":"/p/src/worker.ts","line":15}]) and line [3](command:cognitune.help.go?[{"file":"/p/src/queue.ts","line":3}])');
    expect(text("see `other.ts:15`")).toBe("see `other.ts:15`");
  });
  it("links [2] to its card's box, and leaves a card without one as text", () => {
    const o = { cards: 2, cardKey: (n: number) => (n === 2 ? "0.2" : undefined) };
    expect(text("as in [2], not [1] or [9]", o)).toBe('as in [card 2](command:cognitune.help.go?[{"box":"0.2"}]), not [card 1] or [9]');
  });
  it("keeps a bracket in a path from ending the link", () => {
    const f = "/p/app/(shop)/page.ts";
    expect(helpText("`page.ts:2`", { files: [f], root: "/p" })).toMatch(/\]\([^()]*\)$/);
  });
  it("loads no pictures, and leaves code as it is", () => expect(text("![x](https://e.x/p.png) `a![0]`")).toBe("!\\[x](https://e.x/p.png) `a![0]`"));
});

describe("a diff git does not know", () => {
  it("becomes a patch with the file's name, or nothing when the texts are equal", () => {
    expect(patchOf("src/a.ts", "one\ntwo\n", "one\n2\n")).toBe("--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n one\n-two\n+2\n");
    expect(patchOf("a.ts", "x\n", "x\n")).toBe("");
  });
});
