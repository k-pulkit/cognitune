import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import clsx from "clsx";
import { useCodeLines } from "@/lib/codeLines";
import { plainLines } from "@/lib/htmlLines";

interface Mark { from: number; to: number; cls: string }
interface LinesProps {
  /** Number the first line as this (a snippet from the middle of a file). Marks and focus use file numbers too. */
  firstLine?: number;
  focusLine?: number | null;
  marks?: Mark[];
  className?: string;
  onLineClick?: (line: number) => void;
}

/**
 * Read-only code with line numbers. `focusLine` scrolls to and marks a line;
 * `marks` adds a class to ranges (e.g. practice holes).
 */
export function CodeView({ text, lang, ...rest }: LinesProps & { text: string; lang: string }) {
  const coloured = useCodeLines(text, lang);
  const lines = useMemo(() => coloured ?? plainLines(text), [coloured, text]);
  return <CodeLines lines={lines} {...rest} />;
}

/** Lines of HTML as code. Marks are classes put on the drawn lines, so a new mark does not draw the code again. */
export function CodeLines({ lines, focusLine, marks, className, onLineClick, firstLine = 1 }: LinesProps & { lines: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  /** A line the user clicked is already in view; do not scroll to it. */
  const clicked = useRef<number | null>(null);
  const html = useMemo(() => `<pre class="shiki"><code>${lines.map((l, i) => `<span class="line" data-line="${i + 1}">${l}</span>`).join("\n")}</code></pre>`, [lines]);

  useLayoutEffect(() => {
    const drawn = box.current?.querySelectorAll<HTMLElement>("[data-line]");
    if (!drawn) return;
    const put: [Element, string[]][] = [];
    for (const m of [...(marks ?? []), ...(focusLine ? [{ from: focusLine, to: focusLine, cls: "hl" }] : [])]) {
      const names = m.cls.split(/\s+/).filter(Boolean);
      for (let n = Math.max(m.from, firstLine); n <= Math.min(m.to, firstLine + drawn.length - 1); n++) {
        const el = drawn[n - firstLine];
        el.classList.add(...names);
        put.push([el, names]);
      }
    }
    return () => put.forEach(([el, names]) => el.classList.remove(...names));
  }, [html, marks, focusLine, firstLine]);

  useEffect(() => {
    // The colours come after a click too, so keep the guard until another line is focused.
    if (!focusLine || !box.current) return;
    const el = box.current.querySelector<HTMLElement>(`[data-line="${focusLine - firstLine + 1}"]`);
    // The line is in another piece of the same file (see NotedCode): a later focus here must scroll.
    if (!el) clicked.current = null;
    if (clicked.current === focusLine) return;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [html, focusLine, firstLine]);

  return (
    <div
      ref={box}
      className={clsx("code-view font-mono", onLineClick && "clickable", className)}
      data-first-line={firstLine}
      style={firstLine > 1 ? ({ "--line-start": firstLine - 1 } as React.CSSProperties) : undefined}
      onClick={(e) => {
        if (window.getSelection()?.toString()) return; // selecting text is not a click on a line
        const line = (e.target as HTMLElement).closest<HTMLElement>("[data-line]")?.dataset.line;
        if (line && onLineClick) {
          const n = Number(line) + firstLine - 1;
          clicked.current = n;
          onLineClick(n);
        }
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
