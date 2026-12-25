import { useFeatures } from "@/lib/features";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, ExternalLink, FolderPlus, Layers, Square, X } from "lucide-react";
import type { FileContent, FileProgress, Note, TreeNode } from "@core/types";
import { get, patch } from "@/lib/api";
import { RelatedButton } from "@/components/Related";
import { embedded, toEditor } from "@/lib/embed";
import { useProject } from "@/lib/project";
import { shortPath } from "@/lib/path";
import { ActionPanel } from "@/components/ActionPanel";
import { CardDialog } from "@/components/CardDialog";
import { NotedCode } from "@/components/NotedCode";
import { useCodeAnswers } from "@/lib/codeAnswers";
import { CodeNames } from "@/components/CodeNames";
import { GuideAskLayer } from "@/components/AskOnSelect";
import { GuideControls, GuideStaleLine, GuideFocus, GuideLinks, NoteCount, useGuideCodeLinks } from "@/components/GuideNote";
import { useGuideView } from "@/lib/guide";
import { useReportFile, useRestoreFile } from "@/lib/history";
import { FileTree } from "@/components/FileTree";
import { FolderPicker } from "@/components/FolderPicker";
import { Split } from "@/components/Split";
import { Badge, Button, Empty, ErrorNote, MoreTools, Spinner } from "@/components/ui";
import { Compass } from "lucide-react";

/** More files than this from one "Lens these files" would not fit a model's context anyway. */
const MAX_PICK = 200;

export function ExplorePage() {
  const { project, selected, setSelected, toggle, openFile, setOpenFile, focusLine, rel } = useProject();
  const qc = useQueryClient();
  const [addingCtx, setAddingCtx] = useState(false);
  const [carding, setCarding] = useState(false);
  // ?open=<path>&line=<n>: "Lens this file" in VS Code. The file becomes the only context, so the
  // lens on the right is about it; the param is then dropped so a reload doesn't redo it.
  const [params, setParams] = useSearchParams();
  const want = params.get("open");
  const wantLine = Number(params.get("line")) || undefined;
  useEffect(() => {
    if (!want) return;
    setOpenFile(want, wantLine);
    setSelected([]);
    setParams({}, { replace: true });
  }, [want, wantLine, setOpenFile, setSelected, setParams]);
  const features = useFeatures();
  const notes = useQuery({
    queryKey: ["notes", project.id, openFile],
    queryFn: () => get<Note[]>(`/projects/${project.id}/notes?file=${encodeURIComponent(openFile!)}`),
    enabled: !!openFile && features.on("notes"),
  });
  const noteMarks = useMemo(
    () => (notes.data ?? []).filter((n) => n.line).map((n) => ({ from: n.line!, to: n.line!, cls: "note" })),
    [notes.data],
  );
  const tree = useQuery({ queryKey: ["tree", project.id, project.contexts], queryFn: () => get<TreeNode[]>(`/projects/${project.id}/tree`) });
  // ?pick=<path>&pick=...: "Lens these files" in VS Code. Folders become the files under them
  // (as the tree lists them, so ignored files stay out); the picks replace the ticked files.
  const picks = params.getAll("pick");
  const pickKey = picks.join("\n");
  // ?guide=<id> (with the picks): a guide's own link. It shows that guide even when the selection rebuilt
  // here is not exactly its own (see findGuide). Kept until another link replaces it.
  const wantGuide = params.get("guide");
  const [pin, setPin] = useState(wantGuide);
  useEffect(() => {
    if (!pickKey || !tree.data) return;
    const want = new Set(pickKey.split("\n"));
    const files: string[] = [];
    const found = new Set<string>();
    const walk = (nodes: TreeNode[], inside: boolean) => {
      for (const n of nodes) {
        if (want.has(n.path)) found.add(n.path);
        const hit = inside || want.has(n.path);
        if (n.kind === "file") {
          if (hit) files.push(n.path);
        } else walk(n.children ?? [], hit);
      }
    };
    walk(tree.data, false);
    // Not in the tree: a big project's tree stops at a cap, so a deep file can be missing from it. The
    // server checks every path anyway.
    for (const f of want) if (!found.has(f)) files.push(f);
    setPin(wantGuide);
    setSelected(files.slice(0, MAX_PICK));
    if (files[0]) setOpenFile(files[0]);
    setParams({}, { replace: true });
  }, [pickKey, wantGuide, tree.data, setSelected, setOpenFile, setParams]);
  useReportFile(openFile);
  useRestoreFile(setOpenFile);
  const progress = useQuery({ queryKey: ["progress", project.id], queryFn: () => get<FileProgress[]>(`/projects/${project.id}/progress`) });
  const file = useQuery({
    queryKey: ["file", project.id, openFile],
    queryFn: () => get<FileContent>(`/projects/${project.id}/file?path=${encodeURIComponent(openFile!)}`),
    enabled: !!openFile,
  });
  const setContexts = useMutation({
    mutationFn: (contexts: string[]) => patch(`/projects/${project.id}`, { contexts }),
    onSuccess: () => qc.invalidateQueries(),
  });

  const levels = useMemo(() => new Map((progress.data ?? []).map((p) => [p.path, p.level])), [progress.data]);
  // "Ticked only": the tree keeps the ticked files and the folders above them. Off again once nothing is ticked.
  const [onlyTicked, setOnlyTicked] = useState(false);
  const showOnly = onlyTicked && selected.length > 0;
  const shownTree = useMemo(() => (showOnly && tree.data ? keepTicked(tree.data, new Set(selected)) : tree.data), [showOnly, tree.data, selected]);
  // With nothing ticked, the open file is the context.
  const context = selected.length ? selected : openFile ? [openFile] : [];
  const ticked = openFile ? selected.includes(openFile) : false;
  // A guide covers what the other tiles use. The open file's text loading again means it may have changed.
  const guide = useGuideView(context, undefined, file.dataUpdatedAt, setOpenFile, pin);
  const guideLinks = useGuideCodeLinks(guide);

  const left = (
    <div className="flex h-full flex-col bg-side">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{project.name}</div>
          <div className="truncate font-mono text-[12px] text-muted" title={project.root}>{shortPath(project.root, 30)}</div>
        </div>
        <Button size="sm" variant="ghost" icon={<FolderPlus className="h-4 w-4" />} title="Add a context folder (docs, notes, a session folder)" onClick={() => setAddingCtx(true)} />
      </div>
      {project.contexts.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b border-line px-3 py-2">
          {project.contexts.map((c) => (
            <Badge key={c} tone="accent" className="max-w-full">
              <span className="truncate" title={c}>+ {c.split("/").pop()}</span>
              <button onClick={() => setContexts.mutate(project.contexts.filter((x) => x !== c))} aria-label="Remove context folder">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      {selected.length > 0 && (
        <div className="flex items-center gap-2 border-b border-line bg-accent/5 px-3 py-1.5 text-xs">
          <span className="font-medium text-accent">{selected.length} ticked</span>
          <button
            className={clsx("ml-auto rounded px-1.5 text-muted hover:text-ink", showOnly && "bg-accent/12 text-accent")}
            aria-pressed={showOnly} data-only-ticked
            title={showOnly ? "Show the whole tree" : "Hide the files you have not ticked"}
            onClick={() => setOnlyTicked(!showOnly)}
          >
            ticked only
          </button>
          <button className="text-muted hover:text-ink" onClick={() => setSelected([])}>clear</button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        {tree.isLoading && <div className="p-4"><Spinner /></div>}
        {tree.error && <div className="p-3"><ErrorNote error={(tree.error as Error).message} /></div>}
        {shownTree && (
          <FileTree
            key={showOnly ? "ticked" : "all"}
            openAll={showOnly}
            roots={shownTree}
            onRefresh={() => {
              void tree.refetch();
              void progress.refetch();
              if (openFile) void file.refetch();
            }}
            refreshing={tree.isFetching}
            selected={selected}
            onToggle={(paths, on) => (on ? setSelected([...selected, ...paths]) : setSelected(selected.filter((s) => !paths.includes(s))))}
            openFile={openFile}
            onOpen={(p) => setOpenFile(p)}
            levels={levels}
            meta={(path) => <NoteCount view={guide} file={path} />}
          />
        )}
      </div>
    </div>
  );

  // An open asked note marks the lines it is about; keyed by value so the code is not highlighted again on every render.
  const barKey = JSON.stringify(guide.bars(openFile ?? undefined));
  const marks = useMemo(
    () => [...(noteMarks ?? []), ...(JSON.parse(barKey) as { from: number; to: number }[]).map((b) => ({ from: b.from, to: b.to, cls: "asked-bar" }))],
    [noteMarks, barKey],
  );
  const codeBox = useRef<HTMLDivElement>(null);
  const answers = useCodeAnswers(openFile);
  const center = (
    <div className="flex h-full flex-col">
      {openFile ? (
        <>
          <div className="flex items-center gap-2 border-b border-line bg-panel px-4 py-2">
            <div className="min-w-0 flex-1 truncate font-mono text-[14px]" title={rel(openFile)} data-open-file={rel(openFile)}>{rel(openFile)}</div>
            {file.data && <Badge>{file.data.lang}</Badge>}
            {levels.get(openFile) && levels.get(openFile) !== "new" && (
              <Badge tone={levels.get(openFile) === "understood" ? "good" : levels.get(openFile) === "stale" ? "warn" : "muted"}>{levels.get(openFile)}</Badge>
            )}
            <GuideStaleLine view={guide} />
            <RelatedButton file={openFile} />
            <MoreTools>
              <GuideControls view={guide} />
              {embedded && (
                <Button size="sm" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />} title="Open this file in the editor, at the clicked line"
                  onClick={() => toEditor({ type: "reveal", path: openFile, line: focusLine ?? undefined })} />
              )}
              {features.on("review") && (
                <Button size="sm" variant="ghost" icon={<Layers className="h-3.5 w-3.5" />} title="Make a review card about this file (click a line first to pin it)" onClick={() => setCarding(true)}>
                  Card
                </Button>
              )}
            </MoreTools>
            <Button size="sm" variant={ticked ? "primary" : "secondary"} icon={ticked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />} onClick={() => toggle(openFile)}>
              {ticked ? "In context" : "Add to context"}
            </Button>
          </div>
          <div ref={codeBox} className="min-h-0 flex-1 overflow-auto bg-panel">
            <GuideAskLayer view={guide} root={codeBox} file={openFile ?? undefined} />
            {file.isLoading && <div className="p-6"><Spinner /></div>}
            {file.error && <div className="p-4"><ErrorNote error={(file.error as Error).message} /></div>}
            {file.data && (
              <GuideLinks.Provider value={guideLinks}><GuideFocus.Provider value={{ id: guide.current, set: guide.setCurrent }}>
              <NotedCode
                text={file.data.text} lang={file.data.lang} focusLine={focusLine} marks={marks} onLineClick={(n) => setOpenFile(openFile, n)}
                notes={guide.notesIn(openFile)} answers={answers} flash={guide.flash} onJump={guide.jump} isFolded={guide.folds.isFolded} onToggle={guide.folds.toggle}
                onAsk={guide.ask.canAsk ? guide.ask.note : undefined} askBusy={guide.ask.busy}
              />
              </GuideFocus.Provider></GuideLinks.Provider>
            )}
            {file.data?.truncated && <div className="p-3 text-xs text-warn">File cut at 400 KB.</div>}
          </div>
          <CodeNames root={codeBox} file={openFile} text={file.data?.text} onGo={setOpenFile} />
        </>
      ) : (
        <Empty icon={<Compass className="h-6 w-6" />} title="Pick a file to read">
          Open a file on the left, or tick several to give the model more context. Then choose a lens, a quiz or a practice on the right.
        </Empty>
      )}
    </div>
  );

  return (
    <>
      <Split
        id="explore-tree"
        // The rest holds the code and the action panel side by side.
        restMin={580}
      collapsible
        className="h-full"
        initial={290}
        left={left}
        right={<Split id="explore-panel" collapsible side="right" restMin={240} initial={360} min={300} max={560} left={center} right={<ActionPanel files={context} practiceFile={openFile} onSetFiles={setSelected} guide={guide} />} />}
      />
      {carding && openFile && <CardDialog initial={{ kind: "own", file: openFile, line: focusLine ?? undefined }} onClose={() => setCarding(false)} />}
      {addingCtx && (
        <FolderPicker
          title="Add a context folder"
          cta="Add as context"
          start={project.root.split("/").slice(0, -1).join("/")}
          onClose={() => setAddingCtx(false)}
          onPick={(p) => {
            setAddingCtx(false);
            setContexts.mutate([...project.contexts, p]);
          }}
        />
      )}
    </>
  );
}

/** The tree cut down to the ticked files and the folders that hold them. */
function keepTicked(nodes: TreeNode[], ticked: Set<string>): TreeNode[] {
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.kind === "file") {
      if (ticked.has(n.path)) out.push(n);
    } else {
      const children = keepTicked(n.children ?? [], ticked);
      if (children.length) out.push({ ...n, children });
    }
  }
  return out;
}
