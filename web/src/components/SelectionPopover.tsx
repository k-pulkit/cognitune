import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { At } from "@/lib/useSelectionPopover";
import { screenScale } from "@/lib/zoom";

// Both are portalled to <body>: a page column can be a CSS container, which would make "fixed" relative to it.
// Outside #root, .app-zoom draws them at the app's size; `at` is in screen pixels, so it is divided by that scale.

/** The small button under a selection (see useSelectionPopover). `data` adds data-* attributes for tests. */
export function SelectionButton({ at, icon, children, title, disabled, onOpen, data }: {
  at: At; icon: ReactNode; children: ReactNode; title: string; disabled?: boolean; onOpen: () => void; data?: Record<string, string>;
}) {
  return createPortal(
    <button
      {...data}
      className="app-zoom fixed z-40 inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[13px] shadow-soft enabled:hover:border-accent/50 enabled:hover:text-accent disabled:text-muted"
      style={{ left: at.x / screenScale(), top: at.y / screenScale() }}
      // Keep the selection: a mousedown on the button would clear it before the click lands.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onOpen}
      disabled={disabled}
      title={title}
    >
      {icon} {children}
    </button>,
    document.body,
  );
}

/** The box the button opens: a title row with a close button, then the feature's own content. `tall`: its height, to keep it on screen. */
export function SelectionBox({ at, box, icon, title, tall, onClose, children, data }: {
  at: At; box: RefObject<HTMLDivElement>; icon: ReactNode; title: ReactNode; tall: number; onClose: () => void; children: ReactNode; data?: Record<string, string>;
}) {
  return createPortal(
    <div ref={box} {...data} className="app-zoom fixed z-40 w-[360px] rounded-md border border-line bg-panel p-3 shadow-soft"
      style={{ left: at.x / screenScale(), top: Math.min(at.y / screenScale(), window.innerHeight / screenScale() - tall) }}>
      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
        {icon} {title}
        <button className="ml-auto text-muted hover:text-ink" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      {children}
    </div>,
    document.body,
  );
}
