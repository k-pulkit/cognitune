import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileJson, Plus, Trash2 } from "lucide-react";
import type { YamlSchema } from "@core/types";
import { patch } from "@/lib/api";
import { useProject } from "@/lib/project";
import { Button, ErrorNote, Modal } from "@/components/ui";

/**
 * The project's JSON schemas for YAML files. Well-known files (GitHub workflows, docker-compose,
 * Kubernetes...) need none: the YAML server matches them from SchemaStore. Saving restarts the server.
 */
export function YamlSchemasButton({ onSaved }: { onSaved: () => void }) {
  const { project } = useProject();
  const qc = useQueryClient();
  const [rows, setRows] = useState<YamlSchema[] | null>(null);
  const save = useMutation({
    mutationFn: (list: YamlSchema[]) => patch(`/projects/${project.id}`, { yamlSchemas: list }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["project", project.id] });
      setRows(null);
      onSaved();
    },
  });
  const set = (i: number, k: keyof YamlSchema, v: string) => setRows((r) => r!.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <>
      <button
        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] text-muted hover:bg-raised hover:text-ink"
        title="JSON schemas for this project's YAML files"
        onClick={() => setRows(project.yamlSchemas?.length ? project.yamlSchemas : [{ schema: "", files: "" }])}
      >
        <FileJson className="h-3 w-3" /> Schemas{project.yamlSchemas?.length ? ` · ${project.yamlSchemas.length}` : ""}
      </button>
      {rows && (
        <Modal
          title="YAML schemas"
          wide
          onClose={() => setRows(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRows(null)}>Cancel</Button>
              <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(rows)}>Save</Button>
            </>
          }
        >
          <p className="text-[13px] text-muted">
            A schema gives YAML keys completions and docs on hover. GitHub workflows, docker-compose, Kubernetes and other
            well-known files need nothing here. A file can also name its own: <code>{"# yaml-language-server: $schema=<url or path>"}</code>.
          </p>
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-[1fr_1fr_28px] gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
              <span>Schema (URL, or path in the project)</span><span>Files (glob; commas for several)</span><span />
            </div>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_28px] gap-2">
                <input className="input font-mono" placeholder="schemas/pipeline.json" value={r.schema} onChange={(e) => set(i, "schema", e.target.value)} />
                <input className="input font-mono" placeholder="**/pipeline*.yaml" value={r.files} onChange={(e) => set(i, "files", e.target.value)} />
                <button className="text-muted hover:text-bad" aria-label="Remove" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setRows([...rows, { schema: "", files: "" }])}>Add a schema</Button>
          </div>
          {save.error && <div className="mt-3"><ErrorNote error={(save.error as Error).message} /></div>}
        </Modal>
      )}
    </>
  );
}
