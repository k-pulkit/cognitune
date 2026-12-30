import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import type { DiffSpec } from "@core/types";
import { isKeyword, keyOf, paint, usesIn, type CodeName, type Use } from "@/lib/codeNames";
import { markPiece, paintPieces, pieceOf, rangesOfPiece, useMarkedPieces } from "@/lib/codePiece";
import { onRedraw, rowOfLine } from "@/lib/codeRows";
import { useReader, type Place } from "@/lib/lsp/useReader";
import { explain, idOf } from "@/lib/openAnswer";
import { useProject } from "@/lib/project";
import { reading } from "@/lib/reading";
import { useNamePointer } from "@/lib/useNamePointer";
import { NameCard } from "./names/NameCard";
import { NameStrip } from "./names/NameStrip";

/**
 * Reading help for the code in `root` (Explore's file, or a diff): click or select a name to light up every
 * use, rest on one for its type and docs, Alt for the agent's explanation (of selected code too), and lists of uses across the
 * project. `text` is the open file as it is on disk; null when only an old version is shown, which a
 * language server and the helper cannot answer about. Draws a strip to place under the code, while a name is picked.
 */
export function CodeNames({ root, file, text, diff, onGo: goTo }: {
  root: RefObject<HTMLElement>;
  file: string | null | undefined;
  text: string | null | undefined;
  /** Set when the code is a diff: the helper is told what changed. */
  diff?: DiffSpec;
  onGo: (path: string, line: number) => void;
}) {
  const { project } = useProject();
  const { reader, intel } = useReader(file ?? null, text);
  const lines = useMemo(() => (typeof text === "string" ? text.split(/\r?\n/) : null), [text]);
  /** The name is in the current file, at this very place: the server and the helper can be asked. */
  const live = useCallback((n: CodeName | null | undefined) => !!n && n.side === "new" && lines?.[n.line - 1] === n.text, [lines]);

  // The page scrolls when the line changes; the same line asked for again needs a push.
  const onGo = useCallback((path: string, line: number) => {
    goTo(path, line);
    if (path === file && root.current) rowOfLine(root.current, line)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [goTo, file, root]);

  useEffect(() => {
    reading.file = file ?? null;
    reading.diff = diff ?? null;
    reading.go = onGo;
    return () => {
      reading.file = null;
      reading.diff = null;
      reading.go = null;
    };
  }, [file, diff, onGo]);
  useEffect(() => {
    reading.selected = () => (root.current && file ? pieceOf(window.getSelection(), root.current, file) : null);
    return () => {
      reading.selected = null;
      reading.tapped = null;
    };
  }, [root, file]);

  // ---- the picked name and its uses here
  const [picked, setPicked] = useState<{ at: CodeName; file: string } | null>(null);
  const [uses, setUses] = useState<Use[]>([]);
  const [now, setNow] = useState("");
  const [list, setList] = useState<"uses" | "definition" | null>(null);
  const [library, setLibrary] = useState<Place | null>(null);
  const [problem, setProblem] = useState("");
  const pick = useCallback((at: CodeName | null) => {
    setPicked(at && file ? { at, file } : null);
    setNow(at ? keyOf(at) : "");
    setList(null);
    setLibrary(null);
    setProblem("");
  }, [file]);
  // Another file: the pick goes, unless a use in its list led there.
  const went = useRef<string | null>(null);
  useEffect(() => {
    if (went.current !== file) pick(null);
    went.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const name = picked?.at.name;
  // The code is drawn again after a click, a theme change, a note opened: find the uses again each time.
  useEffect(() => {
    const el = root.current;
    if (!el || !name) return setUses([]);
    return onRedraw(el, () => setUses(usesIn(el, name)));
  }, [root, name, file]);
  useEffect(() => paint(uses, now), [uses, now]);
  useEffect(() => () => paint([]), []);

  const step = (by: number) => {
    if (!uses.length) return;
    const i = uses.findIndex((u) => u.key === now);
    const next = uses[(i + by + uses.length) % uses.length];
    setNow(next.key);
    next.ranges[0].startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  // ---- go to definition
  const go = useCallback((path: string, line: number) => {
    went.current = path;
    onGo(path, line);
    if (path === file) went.current = null;
  }, [onGo, file]);
  const inProject = useCallback((path: string) => [project.root, ...project.contexts].some((r) => path.startsWith(`${r}/`)), [project]);
  const define = useCallback(async (at: CodeName) => {
    setProblem("");
    if (!reader || !live(at)) return setProblem(reader ? "Only for the current version of the file" : "Needs a language server");
    try {
      const all = await reader.definition(at.line, at.col);
      const to = all.find((p) => inProject(p.path)) ?? all[0];
      if (!to) return setProblem("No definition found");
      // Already on it: what is left to know is who uses it.
      if (to.path === file && to.line === at.line && to.col === at.col) return setList("uses");
      if (inProject(to.path)) return go(to.path, to.line);
      setLibrary(to);
      setList("definition");
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [reader, live, inProject, go, file]);

  // ---- pointer and keys
  const showUses = useCallback(() => setList("uses"), []);
  const { answer, hovered, card, hide } = useNamePointer(root, project.id, { file, lines, live, picked, pick, define, showUses });
  // The code an answer is about stays marked while the answer is open.
  const about = answer?.card.piece ?? null;
  useEffect(() => markPiece("name", about), [about]);
  useEffect(() => () => markPiece("name", null), []);
  const marked = useMarkedPieces();
  useEffect(() => {
    const el = root.current;
    const mine = marked.filter((p) => p.file === file);
    if (!el || !mine.length) return;
    const stop = onRedraw(el, () => paintPieces(mine.flatMap((p) => rangesOfPiece(el, p))));
    return () => {
      stop();
      paintPieces([]);
    };
  }, [root, file, marked]);

  const docs = useQuery({
    queryKey: ["name-docs", project.id, file, text, hovered && keyOf(hovered.at)],
    queryFn: () => reader!.hover(hovered!.at.line, hovered!.at.col),
    enabled: !!hovered && !hovered.piece && hovered.file === file && !!reader && !isKeyword(hovered.at.name),
    staleTime: Infinity, gcTime: 60_000, retry: false,
  });

  return (
    <>
      {hovered && file && (docs.data || answer) && (
        <NameCard key={idOf(hovered)} root={root} card={card} open={file} at={hovered} session={answer?.session ?? null} docs={docs.data ?? ""}
          onHelp={() => explain(project.id, hovered)} onClose={hide} onGo={onGo} />
      )}
      {picked && (
        <NameStrip picked={picked} file={file} uses={uses} i={uses.findIndex((u) => u.key === now)} list={list} library={library} problem={problem}
          canAsk={live(picked.at)} reader={reader} intel={intel} onStep={step} onList={setList} onDefine={() => void define(picked.at)} onClose={() => pick(null)} onGo={go} />
      )}
    </>
  );
}
