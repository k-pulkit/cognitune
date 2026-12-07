import { useRef, type MutableRefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Completion, CompletionContext, CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import type { Text } from "@codemirror/state";
import { namesIn, type Names } from "@core/names";
import { get } from "@/lib/api";
import { useProject } from "@/lib/project";

/**
 * The project's names for completions, as a ref so an editor extension made once always reads the
 * latest. `exclude` leaves files out (a practice leaves out the originals of its own files).
 */
export function useNames(exclude: string[] = []): MutableRefObject<Names | undefined> {
  const { project } = useProject();
  const qs = exclude.map((f) => `exclude=${encodeURIComponent(f)}`).join("&");
  const q = useQuery({
    queryKey: ["names", project.id, qs],
    queryFn: () => get<Names>(`/projects/${project.id}/names${qs ? `?${qs}` : ""}`),
    staleTime: 60_000,
  });
  const ref = useRef<Names | undefined>();
  ref.current = q.data;
  return ref;
}

/** Names in the text being edited, counted once per version of the document. */
const localCache = new WeakMap<Text, Names>();
function localNames(doc: Text): Names {
  let n = localCache.get(doc);
  if (!n) localCache.set(doc, (n = namesIn(doc.toString())));
  return n;
}

/** Looks like a code name, not an English word: snake_case, camelCase or PascalCase with a second capital. */
const CODE_LIKE = /_|[a-z0-9][A-Z]|^[A-Z][a-z0-9]+[A-Z]/;

/** Options from several lists, first list first, each label once. */
function merge(lists: [string[] | undefined, number][], type: string): Completion[] {
  const seen = new Set<string>();
  const out: Completion[] = [];
  for (const [list, boost] of lists) {
    for (const label of list ?? []) {
      if (seen.has(label)) continue;
      seen.add(label);
      out.push({ label, type, boost });
    }
  }
  return out;
}

/**
 * Completes names from the text being edited and from the project.
 *
 * After `name.` (or `->`, `::`) it offers the attributes seen after that name, then any attribute.
 * Otherwise it offers names, the ones in this text first. In `prose` (an explanation, not code) it
 * stays quiet on ordinary words: it opens after a dot that follows a known name, or on a word that
 * looks like code, and Ctrl+Space shows everything.
 */
export function nameSource(
  names: MutableRefObject<Names | undefined>,
  { prose = false, extra }: { prose?: boolean; extra?: MutableRefObject<Names | undefined> } = {},
): CompletionSource {
  return (ctx: CompletionContext): CompletionResult | null => {
    const repo = names.current;
    const near = extra?.current;
    const local = localNames(ctx.state.doc);
    const dot = ctx.matchBefore(prose ? /[A-Za-z_$][\w$]*(?:\.|->|::)[\w$]*$/ : /[A-Za-z_$][\w$]*\s*(?:\.|->|::)\s*[\w$]*$/);
    if (dot) {
      const m = /([A-Za-z_$][\w$]*)\s*(?:\.|->|::)\s*([\w$]*)$/.exec(dot.text)!;
      const [, obj, typed] = m;
      const known = [local.attrs[obj], near?.attrs[obj], repo?.attrs[obj]];
      if (prose && !known.some((k) => k?.length) && !ctx.explicit) return null;
      return {
        from: dot.to - typed.length,
        // The half-typed word is in the text too; offering it back is noise.
        options: merge([[local.attrs[obj], 3], [near?.attrs[obj], 3], [repo?.attrs[obj], 2], [local.members, 1], [near?.members, 1], [repo?.members, 0]], "property")
          .filter((o) => o.label !== typed),
        validFor: /^[\w$]*$/,
      };
    }
    const w = ctx.matchBefore(/[A-Za-z_$][\w$]*$/);
    if (!w) return null;
    if (!ctx.explicit && (w.text.length < (prose ? 3 : 2))) return null;
    let words = merge([[local.words, 1], [near?.words, 1], [repo?.words, 0]], "variable").filter((o) => o.label !== w.text);
    if (prose && !ctx.explicit) {
      const typed = w.text.toLowerCase();
      words = words.filter((o) => CODE_LIKE.test(o.label) && o.label.toLowerCase().startsWith(typed));
      if (!words.length) return null;
    }
    return { from: w.from, options: words, validFor: /^[\w$]*$/ };
  };
}
