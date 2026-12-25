/** A short note the reading helper leaves on another line of the open file. Shown until the card closes, never saved. */
export interface LineNote {
  line: number;
  text: string;
}

/** Notes stay near the name they are about: this many lines each way, and this many of them. */
export const NOTE_RADIUS = 40;
export const MAX_NOTES = 4;

const NOTE = /^\s*@(\d+)[:\s]\s*(.*)$/;

/**
 * An answer split into what the card says and the notes for the code. `done` is false while text is still
 * coming: the last line may be half a note, so it waits.
 */
export function splitHelp(answer: string, at: number, lines: number, done: boolean): { text: string; notes: LineNote[] } {
  const all = answer.split("\n");
  const notes = new Map<number, string>();
  const text: string[] = [];
  all.forEach((l, i) => {
    const m = NOTE.exec(l);
    if (!m) {
      // "@", "@1": the start of a note.
      if (done || i < all.length - 1 || !/^\s*@\d*$/.test(l)) text.push(l);
      return;
    }
    if (!done && i === all.length - 1) return;
    const line = Number(m[1]);
    if (m[2].trim() && line !== at && line >= 1 && line <= lines && Math.abs(line - at) <= NOTE_RADIUS && notes.size < MAX_NOTES) notes.set(line, m[2].trim());
  });
  return { text: text.join("\n").trim(), notes: [...notes].map(([line, t]) => ({ line, text: t })).sort((a, b) => a.line - b.line) };
}
