import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { ChevronsDownUp, ChevronsUpDown, ExternalLink, GitCompare } from "lucide-react";
import type { DiffFile, DiffSpec, GitRepo, GuideWeight } from "@core/types";
import { get } from "@/lib/api";
import { langOf } from "@/lib/path";
import { load, save, useProject } from "@/lib/project";
import { ActionPanel } from "@/components/ActionPanel";
import { Combobox, type ComboOption } from "@/components/Combobox";
import { DiffView } from "@/components/DiffView";
import { WEIGHT_TONE } from "@/components/GuideNote";
import { useFolds, useGuide } from "@/lib/guide";
import { FileTree } from "@/components/FileTree";
import { treeFromPaths } from "@/lib/tree";
import { Split } from "@/components/Split";
import { embedded, toEditor } from "@/lib/embed";
import { RelatedButton } from "@/components/Related";

import { Button, Empty, ErrorNote, Segmented, Spinner } from "@/components/ui";

interface Refs {
  branches: string[];
  commits: { sha: string; subject: string; when: string }[];
  current: string;
}

/** What the page remembers per project while the tab is open, so leaving and coming back keeps your place. */
interface Saved {
  repo?: string;
  /** From and To for each repo. */
  refs: Record<string, { base: string; head: string }>;
  /** The last diff's ticks and open file; `key` names the diff they belong to. */
  view?: { key: string; active: string | null; picked: string[]; paths: string[]; extra: string[] };
  mode?: "split" | "unified";
  /** Show the whole file, not only the changed parts. */
  whole?: boolean;
}

const NEW_REFS = { base: "HEAD", head: "" };
const specKey = (s: DiffSpec) => `${s.repo}|${s.base}|${s.head}`;

const STATUS_TONE: Record<DiffFile["status"], string> = {
  added: "text-good",
  deleted: "text-bad",
  modified: "text-warn",
  renamed: "text-accent",
};

/** The new-side line of the first added or changed line in a unified diff (for "open in editor"). */
function firstChange(patch: string): number | undefined {
  let line: number | undefined;
  for (const l of patch.split("\n")) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
    if (h) line = Number(h[1]);
    else if (line === undefined || l.startsWith("\\")) continue;
    else if (l.startsWith("+") || l.startsWith("-")) return line;
    else line++;
  }
  return line;
}

/** A change between two refs (or the working tree): read the diff, then lens or quiz the change itself. */
export function ChangesPage() {
  const { project, rel } = useProject();
  const repos = useQuery({ queryKey: ["repos", project.id, project.contexts], queryFn: () => get<GitRepo[]>(`/projects/${project.id}/repos`) });
  const saveKey = `cognitune.changes.${project.id}`;
  const saved = useRef<Saved>(load<Saved>(saveKey, { refs: {} }));
  const refsOf = (repo: string) => saved.current.refs[repo] ?? NEW_REFS;
  // ?repo=<path>: "Quiz me on uncommitted changes" from VS Code's source control view names the repo.
  const [params, setParams] = useSearchParams();
  const wantRepo = params.get("repo");
  const [spec, setSpec] = useState<DiffSpec>(() => {
    const repo = wantRepo || saved.current.repo;
    return { repo, ...(repo && !wantRepo ? refsOf(repo) : NEW_REFS) };
  });
  // Ticks and the open file come back only for the same diff.
  const view = saved.current.view?.key === specKey(spec) ? saved.current.view : undefined;
  const [active, setActive] = useState<string | null>(view?.active ?? null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(view?.picked));
  /** Files outside the diff added as context (docs, a session folder...). */
  const [extra, setExtra] = useState<string[]>(saved.current.view?.extra ?? []);
  const [mode, setMode] = useState<"split" | "unified">(saved.current.mode ?? "split");
  const [whole, setWhole] = useState(saved.current.whole ?? false);

  // Use the remembered repo if it is still in the list, else the first one.
  const list = repos.data ?? [];
  const repo = list.find((r) => r.path === spec.repo) ?? list[0];
  useEffect(() => {
    if (repo && repo.path !== spec.repo) setSpec({ repo: repo.path, ...refsOf(repo.path) });
  }, [repo, spec.repo]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Switch repo: back to that repo's own From and To, or HEAD vs the working tree when `fresh`. */
  const pickRepo = (path: string, fresh = false) => setSpec({ repo: path, ...(fresh ? NEW_REFS : refsOf(path)) });

  // The same command again while this page is open, maybe for another repo.
  useEffect(() => {
    if (!wantRepo) return;
    pickRepo(wantRepo, true);
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantRepo]);

  const ready = !!repo && spec.repo === repo.path;
  const q = (extra: string) => `/projects/${project.id}/${extra}${extra.includes("?") ? "&" : "?"}repo=${encodeURIComponent(spec.repo ?? "")}`;
  const refs = useQuery({ queryKey: ["refs", project.id, spec.repo], queryFn: () => get<Refs>(q("refs")), enabled: ready });
  const diff = useQuery({
    queryKey: ["diff", project.id, spec],
    queryFn: () => get<DiffFile[]>(q(`diff?base=${encodeURIComponent(spec.base)}&head=${encodeURIComponent(spec.head)}`)),
    enabled: ready,
  });

  const files = diff.data ?? [];
  // A new diff ticks every file. A refresh of the same diff keeps your ticks and ticks only new files.
  const seen = useRef<{ key: string; paths: Set<string> }>({ key: view?.key ?? "", paths: new Set(view?.paths) });
  useEffect(() => {
    // Not loaded yet: an empty list here would forget the remembered ticks.
    if (!diff.data) return;
    const key = specKey(spec);
    const paths = files.map((f) => f.path);
    const prev = seen.current;
    if (prev.key === key) setPicked((p) => new Set(paths.filter((f) => p.has(f) || !prev.paths.has(f))));
    else setPicked(new Set(paths));
    seen.current = { key, paths: new Set(paths) };
    setActive((a) => (a && files.some((f) => f.path === a) ? a : files[0]?.path ?? null));
  }, [diff.data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!spec.repo) return;
    const s = saved.current;
    s.repo = spec.repo;
    s.refs = { ...s.refs, [spec.repo]: { base: spec.base, head: spec.head } };
    s.mode = mode;
    s.whole = whole;
    // Before the diff loads, `seen` still holds the last diff: keep its view as it was.
    if (seen.current.key === specKey(spec)) {
      s.view = { key: seen.current.key, active, picked: [...picked], paths: [...seen.current.paths], extra };
    }
    save(saveKey, s);
  }, [saveKey, spec, active, picked, extra, mode, whole]);

  const activeFile = useMemo(() => files.find((f) => f.path === active), [files, active]);
  // The open file again with every line as context: the whole-file view, and colours that know
  // where strings and docstrings start even when they start above a change.
  const fullDiff = useQuery({
    queryKey: ["diff-full", project.id, spec, active, activeFile?.patch],
    queryFn: () => get<DiffFile[]>(q(`diff?base=${encodeURIComponent(spec.base)}&head=${encodeURIComponent(spec.head)}&full=1&path=${encodeURIComponent(active!)}`)),
    enabled: ready && !!activeFile,
  });
  const fullPatch = fullDiff.data?.[0]?.patch;
  const byPath = useMemo(() => new Map(files.map((f) => [f.path, f])), [files]);
  // The guide covers the ticked files of this diff. `dataUpdatedAt` makes it look again when the diff is reloaded.
  const guideFiles = useMemo(() => files.filter((f) => picked.has(f.path)).map((f) => f.path), [files, picked]);
  const guide = useGuide(ready ? guideFiles : [], spec, diff.dataUpdatedAt);
  const [showNotes, setShowNotes] = useState(true);
  const [flash, setFlash] = useState<{ id: string; n: number }>();
  const folds = useFolds(guide.guide);
  // Per file: how many notes, and the highest weight among them (it colours the count in the tree).
  const noteCount = useMemo(() => {
    const rank = { minor: 0, core: 1, attention: 2 } as const;
    const m = new Map<string, { count: number; top: GuideWeight }>();
    for (const n of guide.guide?.notes ?? []) {
      const c = m.get(n.file);
      m.set(n.file, { count: (c?.count ?? 0) + 1, top: c && rank[c.top] >= rank[n.weight] ? c.top : n.weight });
    }
    return m;
  }, [guide.guide]);
  const anyOpen = !!guide.guide?.notes.some((n) => !folds.isFolded(n));
  const anyFolded = !!guide.guide?.notes.some((n) => folds.isFolded(n));
  const activeNotes = useMemo(
    () => (showNotes && guide.guide && activeFile ? guide.guide.notes.filter((n) => n.file === activeFile.path) : undefined),
    [showNotes, guide.guide, activeFile],
  );
  /** Go to a note: open its file, turn the notes on, unfold it, and scroll to it once it is drawn. */
  const jump = (id: string) => {
    const n = guide.guide?.notes.find((x) => x.id === id);
    if (!n) return;
    setShowNotes(true);
    folds.open(n);
    setActive(n.file);
    setFlash({ id, n: Date.now() });
  };
  useEffect(() => {
    if (!flash) return;
    // The mark is a pointer, not a state: it goes away again. The note scrolls itself into view.
    const off = setTimeout(() => setFlash(undefined), 2500);
    return () => clearTimeout(off);
  }, [flash]);
  const tree = useMemo(() => (spec.repo ? treeFromPaths(spec.repo, files.map((f) => f.path)) : []), [spec.repo, files]);

  if (repos.isLoading) return <div className="p-8"><Spinner /></div>;
  if (!list.length) {
    return (
      <Empty icon={<GitCompare className="h-6 w-6" />} title="No git repositories found">
        Changes needs git history. No repo was found in this folder or its sub-folders (4 levels down). Explore, lenses and quizzes work without it.
      </Empty>
    );
  }

  const refOptions: ComboOption[] = [
    { value: "HEAD", label: "HEAD", hint: refs.data?.current, group: "Current" },
    ...(refs.data?.branches ?? []).map((b) => ({ value: b, label: b, group: "Branches" })),
    ...(refs.data?.commits ?? []).map((c) => ({ value: c.sha, label: `${c.sha} ${c.subject}`, hint: c.when, group: "Recent commits" })),
  ];

  const left = (
    <div className="flex h-full flex-col bg-side">
      <div className="space-y-2 border-b border-line p-3">
        {list.length > 1 && (
          <div>
            <div className="label">Repository ({list.length})</div>
            <Combobox
              value={repo?.path ?? ""}
              onChange={(v) => pickRepo(v)}
              options={list.map((r) => ({ value: r.path, label: r.name, hint: r.branch }))}
            />
          </div>
        )}
        <div>
          <div className="label">From</div>
          <Combobox value={spec.base} onChange={(v) => setSpec({ ...spec, base: v })} options={refOptions} />
        </div>
        <div>
          <div className="label">To</div>
          <Combobox
            value={spec.head}
            onChange={(v) => setSpec({ ...spec, head: v })}
            options={[
              { value: "", label: "Working tree (uncommitted)", group: "Current" },
              { value: "STAGED", label: "Staged only", hint: "what git commit would take", group: "Current" },
              ...refOptions,
            ]}
          />
        </div>
      </div>
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted">
        <span>{files.length} files</span>
        <span className="text-good">+{files.reduce((s, f) => s + f.additions, 0)}</span>
        <span className="text-bad">-{files.reduce((s, f) => s + f.deletions, 0)}</span>
        <button className="ml-auto hover:text-ink" onClick={() => setPicked(picked.size === files.length ? new Set() : new Set(files.map((f) => f.path)))}>
          {picked.size === files.length ? "none" : "all"}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {diff.isLoading && <div className="p-3"><Spinner /></div>}
        {diff.error && <div className="p-2"><ErrorNote error={(diff.error as Error).message} /></div>}
        {files.length > 0 && (
          <FileTree
            key={specKey(spec)}
            roots={tree}
            openAll
            onRefresh={() => {
              void diff.refetch();
              void refs.refetch();
            }}
            refreshing={diff.isFetching}
            selected={[...picked]}
            onToggle={(paths, on) => {
              const n = new Set(picked);
              for (const p of paths) if (on) n.add(p); else n.delete(p);
              setPicked(n);
            }}
            openFile={active}
            onOpen={setActive}
            meta={(path) => {
              const f = byPath.get(path);
              if (!f) return null;
              return (
                <>
                  {noteCount.get(path) ? (
                    <span data-note-count className={clsx("rounded px-1 text-[11px] font-medium", WEIGHT_TONE[noteCount.get(path)!.top].badge)} title="Guide notes in this file">{noteCount.get(path)!.count}</span>
                  ) : null}
                  <span className="font-mono text-[11.5px] text-good">+{f.additions}</span>
                  <span className="font-mono text-[11.5px] text-bad">-{f.deletions}</span>
                  <span className={clsx("w-3 text-center font-mono text-[12px] font-bold uppercase", STATUS_TONE[f.status])} title={f.status}>{f.status[0]}</span>
                </>
              );
            }}
          />
        )}
        {!diff.isLoading && !files.length && <div className="px-3 py-8 text-center text-sm text-muted">
          No changes between these two.{" "}
          <button className="text-accent hover:underline disabled:opacity-60" disabled={diff.isFetching} onClick={() => void diff.refetch()}>
            {diff.isFetching ? "Checking…" : "Check again"}
          </button>
        </div>}
      </div>
    </div>
  );

  const center = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-panel px-4 py-2">
        <div className="min-w-0 flex-1 truncate font-mono text-[14px]" title={activeFile ? rel(activeFile.path) : undefined}>{activeFile ? rel(activeFile.path) : ""}</div>
        {activeFile && activeFile.status !== "deleted" && <RelatedButton file={activeFile.path} />}
        {/* Inside VS Code: open the file in the editor, at its first changed line. */}
        {embedded && activeFile && activeFile.status !== "deleted" && (
          <Button size="sm" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />} title="Open this file in the editor, at the first change"
            onClick={() => toEditor({ type: "reveal", path: activeFile.path, line: firstChange(activeFile.patch) })} />
        )}
        {guide.guide && showNotes && (
          <>
            <Button size="sm" variant="ghost" disabled={!anyOpen} icon={<ChevronsDownUp className="h-3.5 w-3.5" />} title="Fold all notes" onClick={() => folds.setAll(true)} />
            <Button size="sm" variant="ghost" disabled={!anyFolded} icon={<ChevronsUpDown className="h-3.5 w-3.5" />} title="Unfold all notes" onClick={() => folds.setAll(false)} />
          </>
        )}
        {guide.guide && (
          <Segmented value={showNotes ? "on" : "off"} onChange={(v) => setShowNotes(v === "on")} options={[
            { value: "on", label: "Notes", title: "Show the guide's notes under their lines" },
            { value: "off", label: "Off", title: "Hide the notes: the plain diff" },
          ]} />
        )}
        <Segmented value={whole ? "file" : "changes"} onChange={(v) => setWhole(v === "file")} options={[
          { value: "changes", label: "Changes", title: "Only the changed parts, with a few lines around each" },
          { value: "file", label: "Whole file", title: "Every line of the file, changes marked" },
        ]} />
        <Segmented value={mode} onChange={setMode} options={[{ value: "split", label: "Split" }, { value: "unified", label: "Unified" }]} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-panel">
        {activeFile ? <DiffView patch={activeFile.patch} fullPatch={fullPatch} whole={whole} mode={mode} lang={langOf(activeFile.path)} notes={activeNotes} flash={flash} onJump={jump} isFolded={folds.isFolded} onToggle={folds.toggle} /> : <Empty title="Pick a file" />}
      </div>
    </div>
  );

  return (
    <Split
      id="changes-list"
      collapsible
      initial={300}
      className="h-full"
      left={left}
      right={<Split id="changes-panel" collapsible side="right" initial={360} min={300} max={560} left={center} right={<ActionPanel
            files={[...picked, ...extra]}
            diff={spec}
            guide={guide}
            onJump={jump}
            onRemove={(f) => {
              setPicked(new Set([...picked].filter((x) => x !== f)));
              setExtra(extra.filter((x) => x !== f));
            }}
            onSetFiles={(paths) => {
              const inDiff = new Set(files.map((d) => d.path));
              setPicked(new Set(paths.filter((p) => inDiff.has(p))));
              setExtra(paths.filter((p) => !inDiff.has(p)));
            }} practiceFile={activeFile?.status !== "deleted" ? activeFile?.path : null} />} />}
    />
  );
}
