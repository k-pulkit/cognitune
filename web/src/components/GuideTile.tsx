import { useState } from "react";
import { BookOpen, MessagesSquare, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { GuideRead, Lens } from "@core/types";
import { relTime } from "@/lib/api";
import { guideHref } from "@/lib/guide";
import { shortPath } from "@/lib/path";
import { useProject } from "@/lib/project";
import { Badge, Button } from "./ui";

/**
 * A guide in the Library: opens back into its own diff or files. Its linked lens sits inside the tile,
 * since it is shelved with the guide and deleted with it.
 */
export function GuideTile({ guide: g, lens, onDelete }: { guide: GuideRead; lens?: Lens; onDelete: () => Promise<void> }) {
  const { project, rel } = useProject();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const remove = () => onDelete().catch((e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
  const p = `/p/${project.id}`;
  const files = g.scope.files;
  return (
    <div className="card p-4 transition hover:border-accent/40" data-guide-tile={g.id}>
      <Link to={guideHref(project.id, g)} className="block">
        <div className="flex items-center gap-2">
          <Badge tone="accent"><MessagesSquare className="mr-1 inline h-3 w-3" />guide</Badge>
          {g.scope.kind === "diff" && <Badge tone="warn">change</Badge>}
          <Badge>{g.notes.length} notes</Badge>
          {g.depth && g.depth !== "standard" && <Badge>{g.depth}</Badge>}
          {g.changed && <span title="The code changed since this guide was made. Open it to update." data-guide-changed><Badge tone="warn">code changed since</Badge></span>}
          <span className="ml-auto text-[12px] text-muted">{relTime(g.createdAt)}</span>
        </div>
        <div className="mt-2 font-medium leading-snug">{g.title}</div>
        <p className="mt-1 line-clamp-2 text-[14px] text-muted">{g.summary}</p>
        <div className="mt-2 truncate font-mono text-[12px] text-muted">
          {files.slice(0, 3).map((f) => shortPath(rel(f), 28)).join(" · ")}
          {files.length > 3 && ` +${files.length - 3}`}
        </div>
      </Link>
      {/* Right padding: the shelf list puts its "move to a shelf" button in the tile's bottom-right corner. */}
      <div className="mt-3 flex items-center gap-2 border-t border-line pr-9 pt-2">
        {lens ? (
          <Link to={`${p}/lens/${lens.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] hover:text-accent" data-guide-tile-lens>
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="truncate">{lens.title}</span>
          </Link>
        ) : (
          <span className="flex-1 text-[12.5px] text-muted">No lens yet</span>
        )}
        {asking ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[12.5px]">
            {lens ? "Delete the guide and its lens?" : "Delete the guide?"}
            <Button size="sm" variant="danger" onClick={() => void remove()}>Delete</Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Keep</Button>
          </span>
        ) : (
          <button className="shrink-0 rounded-md p-1 text-muted hover:bg-raised hover:text-bad" title={lens ? "Delete this guide and its lens" : "Delete this guide"} onClick={() => setAsking(true)}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {failed && <div className="mt-2 text-[12.5px] text-bad" role="alert">Could not delete: {failed}</div>}
    </div>
  );
}
