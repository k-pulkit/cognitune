import { Bug, Compass, Footprints, GraduationCap, Hammer, Layers, ListChecks, MessageCircleQuestion, MessagesSquare, StickyNote } from "lucide-react";
import type { ShelfKind } from "@core/types";

/**
 * Every kind of thing made in a project, keyed by its Library tab (the server's collection): what to call one and
 * many, its page (`/p/<id>/<page>/<item id>`; none for cards and notes, which open in Explore) and its icon.
 */
export const KINDS: Record<ShelfKind | "cards" | "notes", { one: string; many: string; page?: string; icon: typeof Compass }> = {
  lenses: { one: "lens", many: "lenses", page: "lens", icon: Compass },
  guides: { one: "guide", many: "guides", page: "guide", icon: MessagesSquare },
  quizzes: { one: "quiz", many: "quizzes", page: "quiz", icon: ListChecks },
  teachbacks: { one: "teach-back", many: "teach-backs", page: "teach", icon: GraduationCap },
  walks: { one: "walkthrough", many: "walkthroughs", page: "walk", icon: Footprints },
  practice: { one: "practice", many: "practices", page: "practice", icon: Hammer },
  hunts: { one: "bug hunt", many: "bug hunts", page: "hunt", icon: Bug },
  threads: { one: "tutor chat", many: "tutor chats", page: "tutor", icon: MessageCircleQuestion },
  cards: { one: "card", many: "cards", icon: Layers },
  notes: { one: "note", many: "notes", icon: StickyNote },
};
