/** A short note the reading helper leaves on another line. Shown until the card closes, never saved. */
export interface LineNote {
  /** The other file it is in, as the answer cites it; none for the file asked about. */
  file?: string;
  line: number;
  text: string;
}

/** The agent decides where its notes go and how many. This only stops a runaway answer from covering the code. */
export const MAX_NOTES = 20;

const NOTE = /^\s*@(?:([\w@.+/-]*[\w-]\.[A-Za-z0-9]{1,8}):)?(\d+)(?:-\d+)?[:\s]\s*(.*)$/;

/** The notes of every answer so far, one per line of code: a later answer adds to them. The file asked about comes first. */
export function joinNotes(answers: LineNote[][]): LineNote[] {
  const all = [...new Map(answers.flat().map((n) => [`${n.file ?? ""}:${n.line}`, n])).values()];
  const files = [undefined, ...new Set(all.map((n) => n.file).filter(Boolean))];
  return files.flatMap((f) => all.filter((n) => n.file === f).sort((a, b) => a.line - b.line));
}

/**
 * An answer split into what the card says and the notes for the code. `done` is false while text is still
 * coming: the last line may be half a note, so it waits.
 */
export function splitHelp(answer: string, at: number, lines: number, done: boolean): { text: string; notes: LineNote[] } {
  const all = answer.split("\n");
  const notes = new Map<string, LineNote>();
  const text: string[] = [];
  all.forEach((l, i) => {
    const m = NOTE.exec(l);
    if (!m) {
      // "@", "@1", "@src/a.ts": the start of a note.
      if (done || i < all.length - 1 || !/^\s*@\S*$/.test(l)) text.push(l);
      return;
    }
    if (!done && i === all.length - 1) return;
    const [file, line, note] = [m[1], Number(m[2]), m[3].trim()];
    const fits = line >= 1 && (!!file || (line !== at && line <= lines));
    if (note && fits && notes.size < MAX_NOTES) notes.set(`${file ?? ""}:${line}`, { ...(file ? { file } : {}), line, text: note });
  });
  return { text: text.join("\n").trim(), notes: joinNotes([[...notes.values()]]) };
}
