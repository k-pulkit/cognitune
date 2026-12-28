import { createContext, useContext, type ReactNode } from "react";

/** A badge the shelf list adds to a tile's own badge row ("code changed"). Null outside a shelf list. */
export const TileMark = createContext<ReactNode>(null);
export const useTileMark = () => useContext(TileMark);
/**
 * Room on a tile's last line for the buttons the shelf list puts in its bottom-right corner.
 * The list sets --corner; elsewhere the line has the full width.
 */
export const CORNER = "pr-[var(--corner,0px)]";
