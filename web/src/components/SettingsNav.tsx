import { useEffect, useState } from "react";
import clsx from "clsx";
import { Bot, Code2, Cpu, GraduationCap, HardDrive, History, Palette, ToggleRight } from "lucide-react";

/** The page's sections, in order: the bookmarks on the left and the headings. */
export const SECTIONS = [
  { id: "features", label: "Features", icon: ToggleRight },
  { id: "model", label: "Model", icon: Cpu },
  { id: "skills", label: "Agent skills", icon: Bot },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "learning", label: "Quizzes and review", icon: GraduationCap },
  { id: "code", label: "Code help", icon: Code2 },
  { id: "storage", label: "Storage", icon: HardDrive },
  { id: "activity", label: "Recent model calls", icon: History },
] as const;

export function Section({ id, children }: { id: (typeof SECTIONS)[number]["id"]; children: React.ReactNode }) {
  const label = SECTIONS.find((x) => x.id === id)!.label;
  return (
    <section id={`settings-${id}`} data-settings-section={id} className="mt-10 scroll-mt-6">
      <h2 className="mb-3 text-[15px] font-semibold">{label}</h2>
      {children}
    </section>
  );
}

/** Bookmarks: jump to a section; the one in view is marked. Hidden on narrow windows, where the page is short to scroll. */
export function SectionNav({ scroller }: { scroller: React.RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    // The section nearest the top of the page is the one being read.
    const onScroll = () => {
      const top = root.getBoundingClientRect().top + 80;
      let current: string = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(`settings-${s.id}`);
        if (el && el.getBoundingClientRect().top <= top) current = s.id;
      }
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) current = SECTIONS[SECTIONS.length - 1].id;
      setAt(current);
    };
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, [scroller]);
  return (
    <nav aria-label="Settings sections" className="sticky top-10 hidden h-fit w-44 shrink-0 lg:block" data-settings-nav>
      {SECTIONS.map(({ id, label, icon: Icon }) => (
        <button key={id} aria-current={at === id ? "true" : undefined}
          onClick={() => document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className={clsx("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition",
            at === id ? "bg-accent/10 font-medium text-ink" : "text-muted hover:bg-raised hover:text-ink")}>
          <Icon className={clsx("h-4 w-4 shrink-0", at === id ? "text-accent" : "")} /> {label}
        </button>
      ))}
    </nav>
  );
}
