import { useMemo } from "react";
import { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { oneDark, oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import { type Tag, tags as t } from "@lezer/highlight";
import { useLook } from "@/lib/theme";
import { scopeColor, type SyntaxTheme } from "@/lib/vscodeTheme";

/** The editor's own tags and the TextMate scope that has the same job in a VS Code theme. */
const SCOPES: [Tag | Tag[], string][] = [
  [t.comment, "comment"],
  [[t.string, t.special(t.string)], "string"],
  [t.regexp, "string.regexp"],
  [t.escape, "constant.character.escape"],
  [t.number, "constant.numeric"],
  [[t.bool, t.null, t.atom], "constant.language"],
  [t.keyword, "keyword.control"],
  [[t.definitionKeyword, t.modifier], "storage.type"],
  [t.operator, "keyword.operator"],
  [[t.variableName, t.propertyName], "variable.other"],
  [t.self, "variable.language"],
  [[t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], "entity.name.function"],
  [[t.typeName, t.className, t.namespace], "entity.name.type"],
  [t.tagName, "entity.name.tag"],
  [t.attributeName, "entity.other.attribute-name"],
  [t.meta, "meta.decorator"],
  [t.heading, "markup.heading"],
  [t.link, "markup.underline.link"],
];

function highlight(syntax: SyntaxTheme): Extension {
  return syntaxHighlighting(
    HighlightStyle.define(
      SCOPES.flatMap(([tag, scope]) => {
        const { color, fontStyle } = scopeColor(syntax, scope);
        return color ? [{ tag, color, fontStyle: fontStyle?.includes("italic") ? "italic" : undefined, fontWeight: fontStyle?.includes("bold") ? "bold" : undefined }] : [];
      }),
    ),
  );
}

const chrome = (dark: boolean) =>
  EditorView.theme(
    {
      "&": { backgroundColor: "rgb(var(--bg))", color: "rgb(var(--ink))" },
      ".cm-content": { caretColor: "rgb(var(--ink))" },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: "rgb(var(--ink))" },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: "rgb(var(--accent) / 0.3)" },
      ".cm-gutters": { backgroundColor: "rgb(var(--bg))", color: "rgb(var(--muted))", border: "none" },
      ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "rgb(var(--ink) / 0.06)" },
      ".cm-tooltip, .cm-panels": { backgroundColor: "rgb(var(--raised))", color: "rgb(var(--ink))", border: "1px solid rgb(var(--line))" },
      ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "rgb(var(--accent))", color: "rgb(var(--accent-ink))" },
    },
    { dark },
  );

/** The practice editor's theme: One Dark or CodeMirror's light one, or VS Code's when the page has it. */
export function useEditorTheme(): "light" | Extension {
  const { dark, tokens, syntax } = useLook();
  return useMemo(() => {
    if (!tokens) return dark ? oneDark : "light";
    return [chrome(dark), syntax ? highlight(syntax) : syntaxHighlighting(dark ? oneDarkHighlightStyle : defaultHighlightStyle)];
  }, [dark, tokens, syntax]);
}
