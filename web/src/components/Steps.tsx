import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";

/** The arrows to the one before and the one after; none given means there is none that way. */
export function Steps({ onBack, onNext, back, next, down }: { onBack?: () => void; onNext?: () => void; back: string; next: string; /** Up and down, for places in the same text. */ down?: boolean }) {
  const cls = "rounded p-0.5 text-muted hover:bg-raised hover:text-ink disabled:opacity-30";
  const [Back, Next] = down ? [ChevronUp, ChevronDown] : [ChevronLeft, ChevronRight];
  return (
    <span className="flex shrink-0 items-center">
      <button className={cls} disabled={!onBack} onClick={onBack} aria-label={back} title={back}><Back className="h-4 w-4" /></button>
      <button className={cls} disabled={!onNext} onClick={onNext} aria-label={next} title={next}><Next className="h-4 w-4" /></button>
    </span>
  );
}
