/** A short note the reading helper leaves on another line. Shown until the card closes, never saved. */
export interface LineNote {
  /** The other file it is in, as the answer cites it; none for the file asked about. */
  file?: string;
  line: number;
  text: string;
}

/** The agent decides where its notes go and how many. This only stops a runaway answer from covering the code. */
export const MAX_NOTES = 20;

/** What a model may put around a note, whatever the prompt says: a list mark, bold, backticks round the place or the whole line. */
const LEAD = "^\\s*(?:[-*+]\\s+|\\d+[.)]\\s+)?[*_`]*@";
const NOTE = new RegExp(`${LEAD}(?:\\.?/)?(?:([\\w@.+/-]*[\\w-]\\.[A-Za-z0-9]{1,8}):)?(\\d+)(?:\\s*[-–]\\s*\\d+)?[*_\`]*(?:[:\\s]|[-–—]\\s)[*_\`]*\\s*(.*)$`);
/** The start of a note still being written. */
const HALF = new RegExp(`${LEAD}\\S*$`);
/** Two notes on one line, each in backticks. */
const JOINED = /`[ \t]+(?=`@(?:[^\s`]+:)?\d)/g;

/** The note's own words: a backtick or bold mark that closed what stood before them goes. */
function words(s: string): string {
  let t = s.trim();
  if ((t.match(/`/g)?.length ?? 0) % 2) t = t.replace(/`([*_.]*)$/, "$1");
  if ((t.match(/\*\*/g)?.length ?? 0) % 2) t = t.replace(/\*\*$/, "");
  return t.replace(/^[-–—:]\s+/, "").trim();
}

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
  const all = answer.split("\n").flatMap((l) => (NOTE.test(l) ? l.replace(JOINED, "`\n").split("\n") : [l]));
  const notes = new Map<string, LineNote>();
  const text: string[] = [];
  all.forEach((l, i) => {
    const m = NOTE.exec(l);
    if (!m) {
      // "@", "@1", "@src/a.ts": the start of a note.
      if (done || i < all.length - 1 || !HALF.test(l)) text.push(l);
      return;
    }
    if (!done && i === all.length - 1) return;
    const [file, line, note] = [m[1], Number(m[2]), words(m[3])];
    const fits = line >= 1 && (!!file || (line !== at && line <= lines));
    if (note && fits && notes.size < MAX_NOTES) notes.set(`${file ?? ""}:${line}`, { ...(file ? { file } : {}), line, text: note });
  });
  return { text: text.join("\n").trim(), notes: joinNotes([[...notes.values()]]) };
}
