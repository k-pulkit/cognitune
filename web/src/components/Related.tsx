import { useFeatures } from "@/lib/features";
import type { FeatureId } from "@core/types";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Library } from "lucide-react";
import type { RelatedItem } from "@core/types";
import { get, relTime } from "@/lib/api";
import { useProject } from "@/lib/project";
import { KINDS } from "@/lib/kinds";
import { useDismiss } from "@/lib/useDismiss";
import { screenScale } from "@/lib/zoom";

/** The Library tab of each related kind. */
const TAB: Record<RelatedItem["kind"], keyof typeof KINDS> = {
  guide: "guides", lens: "lenses", quiz: "quizzes", walk: "walks", practice: "practice", hunt: "hunts", teachback: "teachbacks", tutor: "threads", card: "cards", note: "notes",
};

/** The Library, showing only what was made for this file. */
export function libraryFor(pid: string, file: string, tab = "lenses"): string {
  return `/p/${pid}/library?tab=${tab}&file=${encodeURIComponent(file)}`;
}

/**
 * Beside an open file: "Related N" opens the newest things made for it (lenses, quizzes, walks...), and the
 * Library icon opens all of them in the Library.
 */
export function RelatedButton({ file }: { file: string }) {
  const { project } = useProject();
  const q = useQuery({
    queryKey: ["related", project.id, file],
    queryFn: () => get<RelatedItem[]>(`/projects/${project.id}/related?file=${encodeURIComponent(file)}`),
    staleTime: 15_000,
  });
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Only kinds whose feature is on (Settings > Features); lenses and guides always.
  const features = useFeatures();
  const KIND_FEATURE: Partial<Record<RelatedItem["kind"], FeatureId>> = {
    quiz: "quiz", walk: "walk", practice: "practice", hunt: "hunt", teachback: "teach", tutor: "tutor", card: "review", note: "notes",
  };
  const items = (q.data ?? []).filter((it) => !KIND_FEATURE[it.kind] || features.on(KIND_FEATURE[it.kind]!));

  useDismiss(open, () => setOpen(false), [box, btn]);

  const r = btn.current?.getBoundingClientRect();
  const s = screenScale(); // the box is drawn at the app's zoom (.app-zoom), r is in screen pixels
  const href = (it: RelatedItem) => (KINDS[TAB[it.kind]].page ? `/p/${project.id}/${KINDS[TAB[it.kind]].page}/${it.id}` : libraryFor(project.id, file, TAB[it.kind]));
  return (
    <>
      <button
        ref={btn}
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted hover:bg-raised hover:text-ink disabled:opacity-50"
        title={items.length ? "What you made for this file: lenses, quizzes, walks…" : "Nothing made for this file yet"}
        disabled={!items.length}
        onClick={() => setOpen(!open)}
      >
        Related <span className="rounded bg-ink/5 px-1 tabular-nums">{items.length}</span>
      </button>
      <Link to={libraryFor(project.id, file)} title="See everything made for this file in the Library" aria-label="See everything made for this file in the Library"
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink">
        <Library className="h-3.5 w-3.5" />
      </Link>
      {open && r && createPortal(
        <div ref={box} className="app-zoom fixed z-50 w-[380px] overflow-hidden rounded-md border border-line bg-panel shadow-soft"
          style={{ top: r.bottom / s + 6, left: Math.max(12, Math.min(window.innerWidth / s - 392, r.right / s - 380)) }}>
          <div className="max-h-[360px] overflow-auto py-1">
            {items.slice(0, 10).map((it) => {
              const Icon = KINDS[TAB[it.kind]].icon;
              return (
                <Link key={`${it.kind}:${it.id}`} to={href(it)} onClick={() => setOpen(false)} className="flex items-start gap-2.5 px-3 py-2 hover:bg-raised">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[13.5px] leading-snug">{it.title}</span>
                    <span className="text-[12px] text-muted">{it.kind}{it.note ? ` · ${it.note}` : ""} · {relTime(it.createdAt)}</span>
                  </span>
                </Link>
              );
            })}
          </div>
          <Link to={libraryFor(project.id, file)} onClick={() => setOpen(false)} className="flex items-center gap-2 border-t border-line px-3 py-2 text-[13px] text-accent hover:bg-raised">
            <Library className="h-3.5 w-3.5" /> See all {items.length} in the Library
          </Link>
        </div>,
        document.body,
      )}
    </>
  );
}
