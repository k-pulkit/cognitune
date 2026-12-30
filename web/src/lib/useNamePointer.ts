import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { onAlt } from "./altTap";
import { isKeyword, keyOf, nameAtPoint, nameSelected, type CodeName } from "./codeNames";
import { boxOfPiece, pieceLabel, pieceOf, type CodePiece } from "./codePiece";
import { type CardAt, closeAnswer, explain, idOf, useOpenAnswer } from "./openAnswer";
import { reading } from "./reading";

/** The pointer rests this long on a name before the card opens. */
const REST_MS = 350;
/** A click waits this long: the strip it opens must not slide under the rest of a double or triple click. */
const CLICK_MS = 250;
/** Time to move from the name into its card. */
const LEAVE_MS = 250;

/**
 * The pointer and keys on the code in `root`: rest on a name for its docs, click it to pick it, Ctrl/Cmd+click
 * or F12 for its definition, Shift+F12 for its uses, Alt for the agent's answer about it or about selected code,
 * Escape to close the top thing. Returns what the card is about, and the ref the card must have.
 */
export function useNamePointer(root: RefObject<HTMLElement>, projectId: string, on: {
  file: string | null | undefined;
  /** The lines of the file as it is now; null when an old version is shown. */
  lines: string[] | null;
  /** The name is in the current file, at this very place. */
  live: (n: CodeName | null | undefined) => boolean;
  picked: { at: CodeName } | null;
  pick: (n: CodeName | null) => void;
  define: (n: CodeName) => Promise<void>;
  showUses: () => void;
}) {
  const answer = useOpenAnswer(projectId);
  /** The name under the pointer, for its docs. An open answer has its own card, and leaves no room for this one. */
  const [rested, setRested] = useState<CardAt | null>(null);
  const hovered = answer?.card ?? rested;
  const card = useRef<HTMLDivElement>(null);
  const hide = useCallback(() => {
    setRested(null);
    closeAnswer(projectId);
  }, [projectId]);
  const latest = useRef({ ...on, hovered, answer });
  latest.current = { ...on, hovered, answer };
  // Another file ends the docs card; an open answer waits in the corner, with the way back.
  useEffect(() => setRested(null), [on.file]);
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
      const b = [...hit.range.getClientRects()].find((r) => y >= r.top - 2 && y <= r.bottom + 2) ?? hit.range.getBoundingClientRect();
      const next: CardAt = { at: hit.found, box: { left: b.left, top: b.top, bottom: b.bottom }, file, lines: lines?.length ?? 0 };
      if (help) explain(projectId, next);
      else if (!cur || idOf(cur) !== idOf(next)) setRested(next);
      return true;
    };
    /** Explain selected code. False when it cannot be, or is what the open card is about. */
    const openPiece = (piece: CodePiece) => {
      const { answer, file, lines } = latest.current;
      const box = boxOfPiece(el, piece);
      // Like a name: only code of the file as it is now.
      if (!file || !box || piece.side === "old" || !lines || piece.to > lines.length) return false;
      const next: CardAt = { at: { name: pieceLabel(piece), side: "new", line: piece.to, col: 0, text: "" }, box, file, lines: lines.length, piece };
      if (answer && idOf(answer.card) === idOf(next) && !answer.session.state.get().error) return false;
      clearTimeout(rest);
      clearTimeout(leave);
      same = true;
      explain(projectId, next);
      return true;
    };
    const later = () => {
      clearTimeout(leave);
      // An open explanation stays until Escape, its Close button, or Alt on another name.
      if (!latest.current.answer) leave = setTimeout(hide, LEAVE_MS);
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      clearTimeout(rest);
      if (e.buttons || latest.current.answer || e.pointerType === "touch") return;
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
      if (latest.current.answer || onCard(e.target)) return;
      clearTimeout(rest);
      hide();
    };
    const scroll = (e: Event) => { if (!latest.current.answer && !onCard(e.target) && !card.current?.matches(":hover")) hide(); };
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
    const closeTop = () => {
      const { pick, picked, answer, file } = latest.current;
      // A name with no docs has no card, and no answer is drawn without a file: there is nothing to close then.
      const shown = answer ? !!file : !!card.current;
      if (shown) hide();
      else if (picked) pick(null);
      return shown || !!picked;
    };
    reading.closeTop = closeTop;
    const key = (e: KeyboardEvent) => {
      const { pick, define, showUses, picked, hovered, answer, file } = latest.current;
      if ((e.target as HTMLElement).closest?.("textarea, input, [contenteditable]")) {
        if (e.key === "Escape" && (e.target as HTMLElement).closest("[data-name-help]")) hide();
        return;
      }
      if (e.key === "Escape") closeTop();
      else if (e.key === "F12" && ((hovered?.file === file && !hovered?.piece) || picked)) {
        // An explanation stays open while other names are clicked: then the clicked one is meant.
        const at = hovered?.file === file && !hovered?.piece && !(answer && picked) ? hovered!.at : picked!.at;
        e.preventDefault();
        pick(at);
        if (e.shiftKey) showUses();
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
        if (!open(last.x, last.y, true) && cur && card.current?.matches(":hover")) explain(projectId, cur);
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
      if (reading.closeTop === closeTop) reading.closeTop = null;
    };
  }, [root, hide, projectId]);

  return { answer, hovered, card, hide };
}
