import { useQuery } from "@tanstack/react-query";
import type { AgentInfo, FeatureId, Settings } from "@core/types";
import { get } from "@/lib/api";

/**
 * Which optional features are switched on (Settings > Features). Until the settings load, nothing optional
 * shows, so a turned-off page never flashes up. Presentation only: data and the API do not change.
 */
export function useFeatures() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => get<{ settings: Settings; agent: AgentInfo; home: string }>("/settings") });
  const s = q.data?.settings;
  // A failed read counts as loaded with everything optional off: the core pages still work, nothing hangs blank.
  return { loaded: !!s || q.isError, on: (id: FeatureId) => !!s?.[`features.${id}`] };
}
