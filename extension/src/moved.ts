export interface TextChange {
  /** Where the change starts, and how much it takes out, in the text before it. */
  rangeOffset: number;
  rangeLength: number;
  text: string;
}

/** Where the piece `[start, end)` of a text is after these changes of one edit. */
export function moved([start, end]: [number, number], changes: readonly TextChange[]): [number, number] {
  let a = start, b = end;
  for (const { rangeOffset: at, rangeLength: cut, text } of changes) {
    const by = text.length - cut;
    if (at + cut <= start) {
      a += by;
      b += by;
    } else if (at < start) {
      // It took out the front of the piece: what is left starts after the new text.
      a += at + text.length - start;
      b = Math.max(a, b + by);
    } else if (at < end) b = Math.max(a, b + Math.max(by, at - end + text.length));
  }
  return [a, b];
}
