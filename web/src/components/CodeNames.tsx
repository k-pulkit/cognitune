import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CornerDownRight, CornerUpLeft, ListTree, Sparkles, X } from "lucide-react";
import type { DiffSpec, NameUse } from "@core/types";
import { setAnswers, showAnswer, useInCode, type CodeAnswer } from "@/lib/codeAnswers";
import { onAlt } from "@/lib/altTap";
import { get, post } from "@/lib/api";
import { isKeyword, keyOf, nameAtPoint, nameSelected, paint, usesIn, wordsIn, type CodeName, type Use } from "@/lib/codeNames";
import { markPiece, paintPieces, pieceLabel, pieceOf, rangesOfPiece, useMarkedPieces, type CodePiece } from "@/lib/codePiece";
import { fileUri } from "@/lib/lsp/workspace";
import { resolveCited } from "@/lib/lines";
import { langOf } from "@/lib/path";
import { useReader, type Place } from "@/lib/lsp/useReader";
import { useProject } from "@/lib/project";
import { useProjectFiles } from "@/lib/projectFiles";
import { reading } from "@/lib/reading";
import { joinNotes, splitHelp, type LineNote } from "@/lib/helpNotes";
import { useHelper, type HelpTurn } from "@/lib/useHelper";
import { screenScale } from "@/lib/zoom";
import { WhereSwitch } from "./CodeAnswerRow";
import { CodeIntelChip } from "./CodeIntelChip";
import { CodeView } from "./CodeView";
import { followCode, LineNotes, rowOfLine } from "./LineNotes";
import { type CodeLinks, Inline, Markdown } from "./Markdown";
import { ErrorNote, Segmented, Spinner } from "./ui";

/** The pointer rests this long on a name before the card opens. */
const REST_MS = 350;
/** A click waits this long: the strip it opens must not slide under the rest of a double or triple click. */
const CLICK_MS = 250;
/** Time to move from the name into its card. */
const LEAVE_MS = 250;

interface Hovered {
  at: CodeName;
  /** The name's box, in window pixels. */
  box: { left: number; top: number; bottom: number };
  /** The name's file, and how many lines it has: an explanation stays while the reader follows it to other files. */
  file: string;
  lines: number;
  /** Selected code, in place of a name: `at` is then only its last line. */
  piece?: CodePiece;
}
const idOf = (h: Hovered) => `${h.file}:${h.piece ? `piece:${h.piece.from}:${h.piece.start}-${h.piece.to}:${h.piece.end}` : keyOf(h.at)}`;

/** Where the card of a piece goes: around it, or at its last line when it is tall and would leave no room. */
function boxOfPiece(root: HTMLElement, p: CodePiece): Hovered["box"] | null {
  const a = rowOfLine(root, p.from)?.getBoundingClientRect(), z = rowOfLine(root, p.to)?.getBoundingClientRect();
  const end = z ?? a;
  if (!end) return null;
  const top = a && end.bottom - a.top < window.innerHeight * 0.4 ? a.top : end.top;
  return { left: end.left + 48, top, bottom: end.bottom };
}

/** An explanation whose link leads to another file, perhaps on another page (Changes to Explore): it goes on there. */
let carried: { hovered: Hovered; turns: HelpTurn[]; to: string } | null = null;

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
    let frame = 0;
    const find = () => {
      frame = 0;
      setUses(usesIn(el, name));
    };
    find();
    const seen = new MutationObserver(() => { frame ||= requestAnimationFrame(find); });
    seen.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
    };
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
  const [brought] = useState(() => (carried && carried.to === file ? carried : null));
  const [hovered, setHovered] = useState<Hovered | null>(brought?.hovered ?? null);
  const card = useRef<HTMLDivElement>(null);
  const [helping, setHelping] = useState(!!brought);
  const pinned = useRef(!!brought);
  const hide = useCallback(() => {
    setHovered(null);
    setHelping(false);
    pinned.current = false;
    carried = null;
  }, []);
  // The code an answer is about stays marked while the answer is open.
  const about = helping ? hovered?.piece ?? null : null;
  useEffect(() => markPiece("name", about), [about]);
  useEffect(() => () => markPiece("name", null), []);
  const marked = useMarkedPieces();
  useEffect(() => {
    const el = root.current;
    const mine = marked.filter((p) => p.file === file);
    if (!el || !mine.length) return;
    let frame = 0;
    const draw = () => {
      frame = 0;
      paintPieces(mine.flatMap((p) => rangesOfPiece(el, p)));
    };
    draw();
    const seen = new MutationObserver(() => { frame ||= requestAnimationFrame(draw); });
    seen.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
      paintPieces([]);
    };
  }, [root, file, marked]);
  const latest = useRef({ pick, define, picked, hovered, live, file, lines });
  latest.current = { pick, define, picked, hovered, live, file, lines };
  // Another file ends the docs card; an explanation waits in the corner, with the way back.
  useEffect(() => {
    if (!pinned.current || !file) hide();
  }, [file, hide]);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let leave: ReturnType<typeof setTimeout> | undefined;
    let picking: ReturnType<typeof setTimeout> | undefined;
    let last = { x: 0, y: 0 };
    /** Nothing was pressed since the open piece was asked about: the answer drawn in the code may have cut its selection short. */
    let same = false;
    const open = (x: number, y: number, help: boolean) => {
      const hit = nameAtPoint(el, x, y);
      if (!hit || (isKeyword(hit.found.name) && !help) || !latest.current.live(hit.found)) return false;
      clearTimeout(leave);
      const { hovered: cur, file, lines } = latest.current;
      if (!file) return false;
      if (!cur || cur.piece || cur.file !== file || keyOf(cur.at) !== keyOf(hit.found)) {
        const b = [...hit.range.getClientRects()].find((r) => y >= r.top - 2 && y <= r.bottom + 2) ?? hit.range.getBoundingClientRect();
        setHovered({ at: hit.found, box: { left: b.left, top: b.top, bottom: b.bottom }, file, lines: lines?.length ?? 0 });
        setHelping(help);
        pinned.current = help;
      } else if (help) {
        setHelping(true);
        pinned.current = true;
      }
      return true;
    };
    /** Explain selected code. False when it cannot be, or is what the open card is about. */
    const openPiece = (piece: CodePiece) => {
      const { hovered: cur, file, lines } = latest.current;
      const box = boxOfPiece(el, piece);
      // Like a name: only code of the file as it is now.
      if (!file || !box || piece.side === "old" || !lines || piece.to > lines.length) return false;
      const next: Hovered = { at: { name: pieceLabel(piece), side: "new", line: piece.to, col: 0, text: "" }, box, file, lines: lines.length, piece };
      if (cur && pinned.current && idOf(cur) === idOf(next)) return false;
      clearTimeout(rest);
      clearTimeout(leave);
      same = true;
      setHovered(next);
      setHelping(true);
      pinned.current = true;
      return true;
    };
    const later = () => {
      clearTimeout(leave);
      // An open explanation stays until Escape, its Close button, or Alt on another name.
      if (!pinned.current) leave = setTimeout(hide, LEAVE_MS);
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      clearTimeout(rest);
      if (e.buttons || pinned.current || e.pointerType === "touch") return;
      const cur = latest.current.hovered;
      const hit = cur && nameAtPoint(el, e.clientX, e.clientY);
      if (cur && hit && keyOf(hit.found) === keyOf(cur.at)) return clearTimeout(leave);
      if (cur) later();
      rest = setTimeout(() => open(last.x, last.y, false), REST_MS);
    };
    const out = () => {
      clearTimeout(rest);
      last = { x: -1, y: -1 };
      if (latest.current.hovered) later();
    };
    // On the card, to read or scroll it: it stays. Off it, the same short wait as off the name.
    const onCard = (t: EventTarget | null) => t instanceof Node && !!card.current?.contains(t);
    const over = (e: PointerEvent) => { if (onCard(e.target)) clearTimeout(leave); };
    const offCard = (e: PointerEvent) => {
      // A pressed button: dragging the scrollbar, or selecting text in it.
      if (onCard(e.target) && !onCard(e.relatedTarget) && !e.buttons) later();
    };
    const down = (e: PointerEvent) => {
      clearTimeout(picking);
      if (!onCard(e.target)) same = false;
      // A click ends the docs card, never an explanation.
      if (pinned.current || onCard(e.target)) return;
      clearTimeout(rest);
      hide();
    };
    const scroll = (e: Event) => { if (!pinned.current && !onCard(e.target) && !card.current?.matches(":hover")) hide(); };
    const click = (e: MouseEvent) => {
      const { pick, define } = latest.current;
      const target = e.target as HTMLElement;
      if (target.closest("button, a, textarea, input, .guide-note")) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        const chosen = nameSelected(el, sel);
        if (chosen) picking = setTimeout(() => pick(chosen), CLICK_MS);
        return;
      }
      const hit = nameAtPoint(el, e.clientX, e.clientY)?.found;
      const name = hit && !isKeyword(hit.name) ? hit : null;
      if (name && (e.metaKey || e.ctrlKey)) {
        pick(name);
        void define(name);
      } else picking = setTimeout(() => pick(name), CLICK_MS);
    };
    const key = (e: KeyboardEvent) => {
      const { pick, define, picked, hovered, file } = latest.current;
      if ((e.target as HTMLElement).closest?.("textarea, input, [contenteditable]")) {
        if (e.key === "Escape" && (e.target as HTMLElement).closest("[data-name-help]")) hide();
        return;
      }
      if (e.key === "Escape") {
        if (hovered) hide();
        else if (picked) pick(null);
      } else if (e.key === "F12" && ((hovered?.file === file && !hovered?.piece) || picked)) {
        // An explanation stays open while other names are clicked: then the clicked one is meant.
        const at = hovered?.file === file && !hovered?.piece && !(pinned.current && picked) ? hovered!.at : picked!.at;
        e.preventDefault();
        pick(at);
        if (e.shiftKey) setList("uses");
        else void define(at);
      }
    };
    // On selected code, else on the name under the pointer, or the card's own.
    const offAlt = onAlt({
      tap: () => {
        const { hovered: cur, file, live } = latest.current;
        const piece = (same && cur?.piece) || (file ? pieceOf(window.getSelection(), el, file) : null);
        // The ask bar takes it if a second tap follows: drawing the answer may clear the selection by then.
        reading.tapped = piece ?? cur?.piece ?? null;
        const under = piece && nameAtPoint(el, last.x, last.y)?.found;
        // One selected name is a name; and one pointed at well away from the selection is what is meant now.
        const name = !!under && live(under) && (under.line < piece.from - 1 || under.line > piece.to + 1 || (piece.from === piece.to && under.line === piece.from && under.name === piece.text.trim()));
        if (piece && !name && openPiece(piece)) return;
        if (open(last.x, last.y, true) || !latest.current.hovered || !card.current?.matches(":hover")) return;
        setHelping(true);
        pinned.current = true;
      },
      double: hide, // the ask bar opens
    });
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", out);
    el.addEventListener("click", click);
    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", offCard);
    document.addEventListener("pointerdown", down);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(rest);
      clearTimeout(leave);
      clearTimeout(picking);
      offAlt();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", out);
      el.removeEventListener("click", click);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", offCard);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("keydown", key);
    };
  }, [root, hide]);

  const docs = useQuery({
    queryKey: ["name-docs", project.id, file, text, hovered && keyOf(hovered.at)],
    queryFn: () => reader!.hover(hovered!.at.line, hovered!.at.col),
    enabled: !!hovered && !hovered.piece && hovered.file === file && !!reader && !isKeyword(hovered.at.name),
    staleTime: Infinity, gcTime: 60_000, retry: false,
  });

  const i = uses.findIndex((u) => u.key === now);
  const canAsk = live(picked?.at);
  return (
    <>
      {hovered && file && (docs.data || helping) && (
        <NameCard key={idOf(hovered)} root={root} card={card} open={file} hovered={hovered} start={hovered === brought?.hovered ? brought.turns : undefined} docs={docs.data ?? ""}
          helping={helping} onHelp={() => { setHelping(true); pinned.current = true; }} onClose={hide} onGo={onGo} />
      )}
      {picked && (
        <div className="shrink-0 border-t border-line bg-side text-[13px]" data-name-strip={picked.at.name}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
            <span className="min-w-0 truncate font-mono font-semibold">{picked.at.name}</span>
            <span className="text-muted" data-name-count title="Whole-word matches in the code shown here">{uses.length ? `${i >= 0 ? `${i + 1} of ` : ""}${uses.length} here` : "not in this code"}</span>
            <span className="flex">
              <button className="rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-40" disabled={uses.length < 2} onClick={() => step(-1)} aria-label="Previous use" title="Previous use"><ChevronUp className="h-4 w-4" /></button>
              <button className="rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-40" disabled={uses.length < 2} onClick={() => step(1)} aria-label="Next use" title="Next use"><ChevronDown className="h-4 w-4" /></button>
            </span>
            <StripButton on={list === "uses"} icon={<ListTree className="h-3.5 w-3.5" />} onClick={() => setList(list === "uses" ? null : "uses")} title="Every use in the project (Shift+F12)">Where used</StripButton>
            {reader && canAsk && <StripButton on={list === "definition"} icon={<CornerDownRight className="h-3.5 w-3.5" />} onClick={() => void define(picked.at)} title="Go to the definition (F12, or Ctrl/Cmd+click)">Definition</StripButton>}
            {problem && <span className="text-warn">{problem}</span>}
            <span className="ml-auto flex items-center gap-2">
              {intel?.conn?.state !== "ready" && <CodeIntelChip intel={intel} />}
              <button className="text-muted hover:text-ink" onClick={() => pick(null)} aria-label="Clear the highlight" title="Clear (Escape)"><X className="h-4 w-4" /></button>
            </span>
          </div>
          {list === "uses" && <UsesList key={`${picked.file}:${keyOf(picked.at)}`} picked={picked} reader={canAsk || picked.file !== file ? reader : null} open={file} onGo={go} />}
          {list === "definition" && library && <LibraryPeek at={library} />}
        </div>
      )}
    </>
  );
}

function StripButton({ on, icon, children, ...rest }: { on: boolean; icon: ReactNode; children: ReactNode; onClick: () => void; title: string }) {
  return <button {...rest} className={clsx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-raised", on ? "bg-accent/12 text-accent" : "text-muted hover:text-ink")}>{icon} {children}</button>;
}

/**
 * The card at a name: the language server's docs, then the agent's part. That part is a hint until Alt starts
 * it; then the answer, short notes on the lines that matter, and a box for a question.
 */
function NameCard({ root, card, open, hovered, start, docs: loaded, helping, onHelp, onClose, onGo }: {
  root: RefObject<HTMLElement>; card: RefObject<HTMLDivElement>;
  /** The file on screen: not the name's own after a link led to another. */
  open: string;
  hovered: Hovered; start?: HelpTurn[]; docs: string;
  helping: boolean; onHelp: () => void; onClose: () => void; onGo: (path: string, line: number) => void;
}) {
  const { project, rel } = useProject();
  const { at, file, lines, piece, box: first } = hovered;
  const [docs, setDocs] = useState(loaded);
  if (loaded && loaded !== docs) setDocs(loaded);
  const h = useHelper(project.id, useMemo(() => (piece ? { file, name: "", line: piece.from, piece } : { file, name: at.name, line: at.line }), [file, at.name, at.line, piece]), start);
  const { ask } = h;
  const [inCode] = useInCode();
  const embed = helping && inCode;
  useEffect(() => {
    if (helping && !start) void ask();
  }, [helping, ask, start]);
  const turns = useMemo(() => h.turns.map((t, i) => ({ ...t, ...splitHelp(t.text, piece ? 0 : at.line, lines, !h.busy || i < h.turns.length - 1) })), [h.turns, h.busy, at.line, piece, lines]);
  // `tables.py:53` and "line 53" in an answer open that line; a bare line or this file's own name means this file.
  const files = useProjectFiles(project.id, helping);
  const code = useMemo((): CodeLinks => ({
    resolve: (p) => resolveCited(p, files, project.root, file), current: file, step: true, open: (r) => follow.current(r.file, r.from),
  }), [files, project.root, file]);
  const follow = useRef(onGo);
  follow.current = (path, line) => {
    carried = { hovered, turns: h.turns.filter((t) => t.text), to: path };
    onGo(path, line);
  };
  // Those in a file that is not in the project have no place to go.
  const notes = useMemo(() => joinNotes(turns.map((t) => t.notes.flatMap((n) => {
    const path = n.file && resolveCited(n.file, files, project.root, file);
    return n.file && !path ? [] : [{ ...n, file: path === file ? undefined : path || undefined }];
  }))), [turns, files, project.root, file]);
  const here = useMemo(() => notes.filter((n) => (n.file ?? file) === open), [notes, file, open]);

  // Above the name, or below it when there is no room; the side stays as the code scrolls.
  const [box, setBox] = useState<Hovered["box"]>(first);
  /** The corner of the code, while the name is out of view: how far from the window's right and bottom edges. */
  const [dock, setDock] = useState<{ right: number; bottom: number } | null>(null);
  const [place] = useState(() => {
    const scale = screenScale();
    const room = { above: first.top / scale - 12, below: (window.innerHeight - first.bottom) / scale - 12 };
    const above = room.above >= 220 || room.above > room.below;
    return { above, height: Math.min(380, above ? room.above : room.below) };
  });
  useEffect(() => {
    const el = root.current;
    if (!helping || !el) return;
    return followCode(el, () => {
      const view = el.getBoundingClientRect();
      const seen = (r?: { top: number; bottom: number }) => !!r && r.bottom > view.top && r.top < view.bottom;
      const b = open !== file ? undefined : piece ? boxOfPiece(el, piece) ?? undefined : usesIn(el, at.name).find((u) => u.key === keyOf(at))?.ranges[0].getBoundingClientRect();
      const inView = seen(b) || (embed && seen(el.querySelector('[data-code-answer="name"]')?.getBoundingClientRect()));
      if (seen(b)) setBox((o) => (o.left === b!.left && o.top === b!.top && o.bottom === b!.bottom ? o : { left: b!.left, top: b!.top, bottom: b!.bottom }));
      const to = { right: window.innerWidth - view.right + 16, bottom: window.innerHeight - view.bottom + 12 };
      setDock((o) => (inView ? null : o && o.right === to.right && o.bottom === to.bottom ? o : to));
    });
  }, [helping, embed, root, at, piece, open, file]);
  const scale = screenScale();
  const [left, setLeft] = useState(first.left / scale);
  useLayoutEffect(() => {
    setLeft(Math.max(8, Math.min(box.left / scale, window.innerWidth / scale - (card.current?.offsetWidth ?? 0) - 8)));
  }, [box, card, scale, helping, docs]);

  // The answer, then its notes: the arrows of a note go to the one before and after it.
  const visit = useRef((_: number) => {});
  visit.current = (i) => {
    const n = notes[i - 1];
    follow.current(n?.file ?? file, n?.line ?? piece?.from ?? at.line);
    if (embed) showAnswer(n ? noteId(n) : "name");
  };
  const back = (
    <button className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted hover:text-ink" onClick={() => visit.current(0)} title={`${rel(file)}:${piece?.from ?? at.line}`} data-name-back>
      <CornerUpLeft className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">Back to <span className="font-mono">{at.name}</span>{piece ? (open === file ? "" : `, ${file.split("/").pop()}`) : `, ${open === file ? "" : `${file.split("/").pop()} `}line ${at.line}`}</span>
    </button>
  );

  // In the code: the explanation under the name's line, each note under its own.
  useEffect(() => {
    if (!embed) return setAnswers("name", []);
    setAnswers("name", [
      { id: "name", file, line: at.line, node: <HelpTurns about={piece && at.name} h={h} turns={turns} code={code} onClose={onClose} /> },
      ...notes.map((n, i): CodeAnswer => ({ id: noteId(n), file: n.file ?? file, line: n.line, node: (
        <div className="flex items-start gap-2">
          <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-accent" />
          <span className="min-w-0 flex-1"><Inline code={n.file ? { ...code, current: n.file, resolve: (p) => resolveCited(p, files, project.root, n.file) } : code}>{n.text}</Inline></span>
          <span className="flex shrink-0 items-center gap-1 text-[12px] text-muted">
            {i + 1} of {notes.length}
            <button className={ARROW} onClick={() => visit.current(i)} aria-label={i ? "Previous note" : "Back to the answer"} title={i ? "Previous note" : "Back to the answer"}><ChevronLeft className="h-4 w-4" /></button>
            <button className={ARROW} disabled={i === notes.length - 1} onClick={() => visit.current(i + 2)} aria-label="Next note" title="Next note"><ChevronRight className="h-4 w-4" /></button>
          </span>
        </div>
      ) })),
    ]);
    // `h` is new each render; what it holds is in `turns`, `busy` and `error`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embed, file, files, project.root, at.line, at.name, piece, turns, notes, code, h.busy, h.error, onClose]);
  useEffect(() => () => setAnswers("name", []), []);
  if (embed) return dock && createPortal(
    <div ref={card} className="app-zoom fixed z-40 flex max-w-[min(420px,80vw)] items-center gap-3 rounded-md border border-line bg-panel px-3 py-1.5 shadow-soft" style={{ right: dock.right / scale, bottom: dock.bottom / scale }}>
      {back}
      <button className="text-muted hover:text-ink" onClick={onClose} aria-label="Close the answer" title="Close the answer (Esc)"><X className="h-3.5 w-3.5" /></button>
    </div>,
    document.body,
  );

  return (
    <>
      {createPortal(
        <div ref={card} data-name-card className={clsx("app-zoom fixed z-40 w-max max-w-[min(560px,92vw)] overflow-auto overscroll-contain rounded-md border border-line bg-panel px-3 py-2 text-[13px] shadow-soft")} data-docked={dock ? "" : undefined}
          style={dock ? { right: dock.right / scale, bottom: dock.bottom / scale, maxHeight: "50vh" }
            : { left, maxHeight: place.height, ...(place.above ? { bottom: (window.innerHeight - box.top) / scale + 4 } : { top: box.bottom / scale + 4 }) }}>
          {dock && <div className="mb-2 border-b border-line pb-1.5">{back}</div>}
          {docs && !dock && <Markdown className="name-docs">{docs}</Markdown>}
          <div className={clsx(docs && !dock && "mt-2 border-t border-line pt-1.5")}>
            {!helping
              ? <button className="flex w-full items-center gap-1.5 text-left text-[12px] text-muted hover:text-ink" onClick={onHelp} data-name-help-start><Sparkles className="h-3 w-3" /> Press Alt to have your agent explain it</button>
              : <HelpTurns about={piece && at.name} h={h} turns={turns} code={code} onClose={onClose} />}
          </div>
        </div>,
        document.body,
      )}
      <LineNotes root={root} notes={here} />
    </>
  );
}

const noteId = (n: LineNote) => `name:${n.file ? `${n.file}:` : ""}${n.line}`;
const ARROW = "rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-30";

type Shown = ReturnType<typeof useHelper>["turns"][number] & ReturnType<typeof splitHelp>;

function HelpTurns({ about, h, turns, code, onClose }: { about?: string; h: ReturnType<typeof useHelper>; turns: Shown[]; code: CodeLinks; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [inCode, setInCode] = useInCode();
  const last = turns[turns.length - 1];
  return (
    <div className={inCode ? "" : "w-[min(480px,86vw)]"} data-name-help>
      {about && <p className="mb-1 text-[12px] text-muted" data-name-help-piece>Selected code, {about}</p>}
      {turns.map((t, i) => (
        <div key={i} className={clsx(i > 0 && "mt-2")}>
          {t.question && <p className="text-[12.5px] font-medium text-accent">{t.question}</p>}
          {t.text ? <Markdown className="name-docs" code={code}>{t.text}</Markdown> : h.busy && <span className="flex items-center gap-1.5 text-muted"><Spinner className="h-3 w-3" /> {i ? "Thinking…" : "Asking your agent…"}</span>}
          {t.notes.length > 0 && !inCode && (
            <ul className="mt-1.5 space-y-0.5 text-[12.5px]" data-name-help-notes>{t.notes.map((n) => ({ ...n, path: n.file ? code.resolve(n.file) : code.current })).filter((n) => n.path).map((n) => (
              <li key={`${n.path}:${n.line}`} className="flex gap-2"><button className="codeline shrink-0" title="Show the line" onClick={(e) => code.open({ file: n.path!, from: n.line, to: n.line }, e)}>{n.path === code.current ? "line " : `${n.path!.split("/").pop()}:`}{n.line}</button><Inline code={code}>{n.text}</Inline></li>
            ))}</ul>
          )}
        </div>
      ))}
      {h.error && <ErrorNote error={h.error} />}
      {!h.busy && last?.text && (
        <input className="input mt-2 py-1 text-[13px]" placeholder="Ask more about it, then Enter" value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !question.trim()) return;
            void h.ask(question.trim(), last.text);
            setQuestion("");
          }} />
      )}
      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-muted">
        <WhereSwitch value={inCode} onChange={setInCode} />
        <button className="ml-auto hover:text-ink" onClick={onClose}>Close (Esc)</button>
        {last?.by && <span data-name-help-by>{last.by}</span>}
      </div>
    </div>
  );
}

type Found = { uses: NameUse[]; more: boolean };

/** Every use in the project: from the language server when it knows the name, or a whole-word search. */
function UsesList({ picked, reader, open, onGo }: {
  picked: { at: CodeName; file: string }; reader: ReturnType<typeof useReader>["reader"]; open: string | null | undefined; onGo: (path: string, line: number) => void;
}) {
  const { project, rel } = useProject();
  const { at, file } = picked;
  const [how, setHow] = useState<"server" | "text">(reader ? "server" : "text");
  // Kept while the list leads to other files: the server answers about the place first picked.
  const [server] = useState(reader);
  const q = useQuery({
    queryKey: ["name-uses", project.id, how, file, at.name, how === "server" ? keyOf(at) : ""],
    queryFn: async (): Promise<Found> => {
      if (how === "text") return get<Found>(`/projects/${project.id}/uses?${new URLSearchParams({ name: at.name, from: file })}`);
      const places = await server!.references(at.line, at.col);
      return post<Found>(`/projects/${project.id}/uses`, { at: places });
    },
    retry: false, staleTime: 30_000,
  });
  const groups = useMemo(() => {
    const m = new Map<string, NameUse[]>();
    for (const u of q.data?.uses ?? []) m.set(u.path, [...(m.get(u.path) ?? []), u]);
    return [...m].sort(([a], [b]) => Number(b === file) - Number(a === file) || a.localeCompare(b));
  }, [q.data, file]);
  const n = q.data?.uses.length ?? 0;
  return (
    <div className="border-t border-line" data-name-uses={how}>
      <div className="flex items-center gap-2 px-3 py-1 text-[12px] text-muted">
        {q.isFetching ? <Spinner className="h-3 w-3" /> : !q.error && <span>{n}{q.data?.more ? "+" : ""} {n === 1 ? "use" : "uses"} in {groups.length} {groups.length === 1 ? "file" : "files"}</span>}
        {server && <span className="ml-auto"><Segmented value={how} onChange={setHow} options={[
          { value: "server", label: server.label, title: "This very name, as the language server resolves it" },
          { value: "text", label: "Text", title: "Every place the word is written, whatever it refers to" },
        ]} /></span>}
        {!server && <span className="ml-auto">by text: may include other things with the same name</span>}
      </div>
      <div className="max-h-[34vh] overflow-auto pb-1">
        {q.error && <div className="p-2"><ErrorNote error={(q.error as Error).message} /></div>}
        {groups.map(([path, list]) => (
          <div key={path}>
            <div className="sticky top-0 truncate bg-side px-3 py-0.5 font-mono text-[12px] text-muted" title={path}>{rel(path)}{path === open ? " (open)" : ""} · {list.length}</div>
            {list.map((u) => (
              <button key={`${u.line}:${u.col}`} className="flex w-full gap-3 px-3 py-0.5 text-left font-mono text-[12.5px] hover:bg-raised" onClick={() => onGo(path, u.line)}>
                <span className="w-10 shrink-0 text-right text-muted">{u.line}</span>
                <span className="min-w-0 truncate">{marked(u.text, at.name)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function marked(text: string, name: string): ReactNode[] {
  const out: ReactNode[] = [];
  let from = 0;
  for (const i of wordsIn(text, name)) {
    out.push(from ? text.slice(from, i) : text.slice(0, i).trimStart(), <mark key={i} className="rounded-sm bg-accent/25 text-inherit">{name}</mark>);
    from = i + name.length;
  }
  return [...out, from ? text.slice(from) : text.trimStart()];
}

/** A definition outside the project (a library, a stub): a few lines around it, here. */
function LibraryPeek({ at }: { at: Place }) {
  const { project } = useProject();
  const q = useQuery({
    queryKey: ["lsp-file", project.id, at.path],
    queryFn: () => get<{ text: string }>(`/projects/${project.id}/lsp/file?uri=${encodeURIComponent(fileUri(at.path))}`),
    retry: false,
  });
  const first = Math.max(1, at.line - 3);
  const part = useMemo(() => q.data?.text.split(/\r?\n/).slice(first - 1, at.line + 30).join("\n"), [q.data, first, at.line]);
  return (
    <div className="border-t border-line" data-name-library>
      <div className="truncate px-3 py-1 font-mono text-[12px] text-muted" title={at.path}>{at.path.split("/").slice(-3).join("/")}:{at.line} (outside the project)</div>
      <div className="max-h-[34vh] overflow-auto bg-panel">
        {q.isLoading && <div className="p-3"><Spinner /></div>}
        {q.error && <p className="px-3 pb-2 text-muted">This file cannot be shown here.</p>}
        {part !== undefined && <CodeView text={part} lang={langOf(at.path)} firstLine={first} focusLine={at.line} />}
      </div>
    </div>
  );
}
