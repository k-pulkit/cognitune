import { useQuery } from "@tanstack/react-query";
import type { SkillsRead } from "@core/types";
import { get } from "./api";

/** Every agent skill's install state (guide, lens, cards), for you and (with a project) for that project. */
export const useSkills = (pid?: string) =>
  useQuery({ queryKey: ["skills", pid ?? null], queryFn: () => get<SkillsRead>(`/skills${pid ? `?project=${pid}` : ""}`), staleTime: 5 * 60_000 });

/** Set once the reader closes the "your agent can write guides" hint, or installs the skill. */
export const SKILL_HINT_KEY = "cognitune.skill-hint";

/** The skill the hint under a guide is about. */
export const GUIDE_SKILL = "cognitune-guide";
