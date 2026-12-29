import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TreeNode } from "@core/types";
import { get } from "./api";

const paths = (nodes: TreeNode[]): string[] => nodes.flatMap((n) => (n.kind === "file" ? [n.path] : paths(n.children ?? [])));

/** Every file of the project, to turn the paths an answer cites into links. Empty until `enabled` and loaded. */
export function useProjectFiles(projectId: string, enabled: boolean): string[] {
  const tree = useQuery({ queryKey: ["tree-flat", projectId], queryFn: () => get<TreeNode[]>(`/projects/${projectId}/tree`), enabled, staleTime: 60_000 });
  return useMemo(() => paths(tree.data ?? []), [tree.data]);
}
