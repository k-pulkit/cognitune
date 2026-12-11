import { useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder as cmPlaceholder, tooltips } from "@codemirror/view";
import clsx from "clsx";
import { nameSource, useNames } from "@/lib/complete";

const look = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "inherit", fontSize: "inherit" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "inherit" },
  ".cm-content": { fontFamily: "inherit", padding: "0", caretColor: "currentColor" },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "rgb(var(--muted) / 0.7)" },
  ".cm-tooltip-autocomplete": { fontFamily: "var(--font-mono, ui-monospace, monospace)" },
});

/**
 * A text box (an explanation, a reason) that completes names from the project's code: type
 * `state.` for the attributes seen after `state`, or start a snake_case or camelCase name.
 * Ctrl+Space shows every name. Ordinary English words do not open the list.
 */
export function NameBox({ value, onChange, placeholder, className, minHeight = 64, autoFocus, single = false }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  minHeight?: number;
  autoFocus?: boolean;
  /** One line: Enter does not add a line break. */
  single?: boolean;
}) {
  const names = useNames();
  const extensions = useMemo(
    () => [
      EditorView.lineWrapping,
      // "fixed" tooltips are placed wrong inside the zoomed #root (see lib/zoom.ts); "absolute" ones follow the caret.
      tooltips({ position: "absolute" }),
      history(),
      autocompletion({ icons: false, override: [nameSource(names, { prose: true })] }),
      keymap.of([...completionKeymap, ...historyKeymap, ...defaultKeymap]),
      // One line: a pasted line break becomes a space, as in an <input>.
      ...(single
        ? [EditorState.transactionFilter.of((tr) =>
            tr.newDoc.lines > 1 ? [tr, { changes: { from: 0, to: tr.newDoc.length, insert: tr.newDoc.toString().replace(/\n+/g, " ") }, sequential: true }] : tr,
          )]
        : []),
      ...(placeholder ? [cmPlaceholder(placeholder)] : []),
      look,
    ],
    [names, placeholder, single],
  );
  return (
    <div className={clsx("input cursor-text focus-within:border-accent", className)} style={{ minHeight }}>
      <CodeMirror value={value} onChange={onChange} basicSetup={false} theme="none" extensions={extensions} autoFocus={autoFocus} />
    </div>
  );
}
