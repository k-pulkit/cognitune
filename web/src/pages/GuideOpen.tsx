import { useQuery } from "@tanstack/react-query";
import { Navigate, useParams } from "react-router-dom";
import type { Guide } from "@core/types";
import { get } from "@/lib/api";
import { guideHref } from "@/lib/guide";
import { Empty } from "@/components/ui";

/**
 * /p/:pid/guide/:id: a guide has no page of its own, so this looks it up and goes to where it
 * shows (Explore for files, Changes for a diff). Links that know only the id use it (Activity).
 */
export function GuideOpenPage() {
  const { pid = "", id = "" } = useParams();
  const q = useQuery({ queryKey: ["guide", pid, id], queryFn: () => get<Guide>(`/projects/${pid}/guides/${id}`), retry: false });
  if (q.data) return <Navigate replace to={guideHref(pid, q.data)} />;
  if (q.isError) return <Empty title="Guide not found">It may have been deleted.</Empty>;
  return null;
}
