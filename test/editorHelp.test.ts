import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { helpText, noPictures } from "../extension/src/helpText";
import { moved } from "../extension/src/moved";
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
  it("puts a comma between cards named one after the other", () => {
    const o = { cards: 3, cardKey: (n: number) => `0.${n}` };
    for (const md of ["retries [2][3].", "retries [2] [3].", "retries [2], [3]."]) expect(text(md, o).replace(/\]\(command[^)]*\)/g, "]")).toBe("retries [card 2], [card 3].");
  });
  it("keeps a bracket in a path from ending the link", () => {
    const f = "/p/app/(shop)/page.ts";
    expect(helpText("`page.ts:2`", { files: [f], root: "/p" })).toMatch(/\]\([^()]*\)$/);
  });
  it("loads no pictures, however they are written", () => {
    for (const md of ["![x](https://e.x/p.png)", "a \\` ![x](https://e.x/p.png) `", "**![x](https://e.x/p.png)**", "![x][r]"]) expect(noPictures(md)).not.toContain("![");
  });
});

describe("the code asked about, after edits", () => {
  const was = "one\ntwo\nthree\n", two: [number, number] = [4, 7];
  /** The piece after changes given as [from, to, text], in the text before them. */
  const after = (...edits: [number, number, string][]) => {
    let s = was;
    for (const [a, b, t] of [...edits].sort((x, y) => y[0] - x[0])) s = s.slice(0, a) + t + s.slice(b);
    const [a, b] = moved(two, edits.map(([from, to, text]) => ({ rangeOffset: from, rangeLength: to - from, text })));
    return s.slice(a, b);
  };
  it("is still that code, whatever changed around it", () => {
    expect(after([0, 0, "zero\nzero\n"])).toBe("two");
    expect(after([0, 4, ""])).toBe("two");
    expect(after([8, 13, "3"])).toBe("two");
    expect(after([0, 0, "0\n"], [8, 8, "2.5\n"])).toBe("two");
  });
  it("grows and shrinks with edits inside it", () => {
    expect(after([5, 6, "WWW"])).toBe("tWWWo");
    expect(after([5, 7, ""])).toBe("t");
    expect(after([0, 5, "x"])).toBe("wo");
    expect(after([0, 14, ""])).toBe("");
  });
});

describe("a diff git does not know", () => {
  it("becomes a patch with the file's name, or nothing when the texts are equal", () => {
    expect(patchOf("src/a.ts", "one\ntwo\n", "one\n2\n")).toBe("--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n one\n-two\n+2\n");
    expect(patchOf("a.ts", "x\n", "x\n")).toBe("");
  });
});
