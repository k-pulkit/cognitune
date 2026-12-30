import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// zoom.ts sets the page's zoom as it loads; there is no page here.
vi.hoisted(() => { (globalThis as { document?: unknown }).document ??= { getElementById: () => null }; });
import { pieceLabel, sideOf } from "../web/src/lib/codePiece";
import { inside } from "../web/src/lib/useDragPlace";

describe("Alt on its own", () => {
  let win: EventTarget;
  let seen: string[];
  let off: () => void;
  const key = (type: "keydown" | "keyup", over: Record<string, unknown> = {}) => win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key: "Alt", ...over }));
  const tap = () => { key("keydown"); key("keyup"); };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal("window", (win = new EventTarget()));
    const { onAlt } = await import("../web/src/lib/altTap");
    seen = [];
    off = onAlt({ tap: () => seen.push("tap"), double: () => seen.push("double") });
  });
  afterEach(() => {
    off();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("one tap, a slow second one, and two quick ones", () => {
    tap();
    vi.advanceTimersByTime(1000);
    tap();
    vi.advanceTimersByTime(100);
    tap();
    expect(seen).toEqual(["tap", "tap", "double"]);
    // The third of three quick taps starts again.
    vi.advanceTimersByTime(100);
    tap();
    expect(seen).toEqual(["tap", "tap", "double", "tap"]);
  });

  it("a key that repeats while it is held is one tap", () => {
    key("keydown");
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(50);
      key("keydown", { repeat: true });
    }
    key("keyup");
    expect(seen).toEqual(["tap"]);
  });

  it("Alt with another key, the mouse, or a window switch is not a tap", () => {
    key("keydown");
    key("keydown", { key: "ArrowLeft", altKey: true });
    key("keyup");
    key("keydown");
    win.dispatchEvent(new Event("pointerdown"));
    key("keyup");
    key("keydown");
    win.dispatchEvent(new Event("blur"));
    key("keyup");
    key("keydown", { ctrlKey: true });
    key("keyup");
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual([]);
  });
});

describe("selected code", () => {
  it("is on the side both ends are on; the current one when they differ", () => {
    const both = { old: 3, new: 4 }, added = { new: 5 }, removed = { old: 4 };
    expect(sideOf([both, added, both])).toBe("new");
    // Down the old side of a split diff, over the other side's cells.
    expect(sideOf([removed, added, removed])).toBe("old");
    expect(sideOf([removed, added])).toBe("new");
    expect(sideOf([removed])).toBe("old");
  });

  it("is named by its lines", () => {
    expect(pieceLabel({ side: "new", from: 5, to: 5 })).toBe("line 5");
    expect(pieceLabel({ side: "old", from: 5, to: 9 })).toBe("lines 5-9 (before)");
  });
});

it("a dragged box stays whole inside the window, by its top left corner when it is too big", () => {
  const win = { innerWidth: 1000, innerHeight: 800 }, box = { width: 300, height: 200 };
  expect(inside({ left: 100, top: 50 }, box, win)).toEqual({ left: 100, top: 50 });
  expect(inside({ left: -50, top: 5000 }, box, win)).toEqual({ left: 8, top: 592 });
  expect(inside({ left: 400, top: 400 }, { width: 2000, height: 2000 }, win)).toEqual({ left: 8, top: 8 });
});

describe("the open answer", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("stays until it is closed or replaced, and is asked once", async () => {
    const answers: ReadableStreamDefaultController<Uint8Array>[] = [], stopped: boolean[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_: string, o: RequestInit) => {
      const n = answers.length;
      o.signal!.addEventListener("abort", () => (stopped[n] = true));
      return { ok: true, body: new ReadableStream<Uint8Array>({ start: (c) => void answers.push(c) }) };
    }));
    const { explain, closeAnswer, openAnswer } = await import("../web/src/lib/openAnswer");
    const say = (n: number, ...lines: object[]) => answers[n].enqueue(new TextEncoder().encode(lines.map((l) => `${JSON.stringify(l)}\n`).join("")));
    const card = (name: string) => ({ at: { name, side: "new" as const, line: 1, col: name.charCodeAt(0), text: name }, box: { left: 0, top: 0, bottom: 0 }, file: "/a.ts", lines: 1 });
    explain("p", card("a"));
    explain("p", card("a"));
    expect(fetch).toHaveBeenCalledTimes(1);
    const first = openAnswer()!.session;
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    say(0, { by: "X" }, { text: "one " });
    say(0, { text: "two" }, { done: true });
    await vi.waitFor(() => expect(first.state.get()).toMatchObject({ busy: false, error: null, turns: [{ by: "X", text: "one two" }] }));

    explain("p", card("b"));
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    say(1, { text: "half" });
    explain("p", card("c")); // while b is still being written
    expect(stopped[1]).toBe(true);
    expect(openAnswer()!.card.at.name).toBe("c");
    closeAnswer("another project");
    expect(openAnswer()!.card.at.name).toBe("c");

    // Cut off: asking about the same thing again starts anew.
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2].close();
    await vi.waitFor(() => expect(openAnswer()!.session.state.get().error).toMatch(/cut off/));
    explain("p", card("c"));
    await vi.waitFor(() => expect(answers).toHaveLength(4));
    closeAnswer("p");
    expect(openAnswer()).toBeNull();
  });
});
