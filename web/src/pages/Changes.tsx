import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, GitCompare } from "lucide-react";
import type { DiffFile, DiffSpec, FileContent, GitRepo } from "@core/types";
import { get } from "@/lib/api";
import { langOf } from "@/lib/path";
import { load, save, useProject } from "@/lib/project";
import { useReportFile, useRestoreFile } from "@/lib/history";
import { ActionPanel } from "@/components/ActionPanel";
import { Combobox, type ComboOption } from "@/components/Combobox";
import { DiffView } from "@/components/DiffView";
import { useCodeAnswers } from "@/lib/codeAnswers";
import { CodeNames } from "@/components/CodeNames";
import { GuideAskLayer } from "@/components/AskOnSelect";
import { GuideControls, GuideStaleLine, GuideFocus, GuideLinks, NoteCount, useGuideCodeLinks } from "@/components/GuideNote";
import { useGuideView } from "@/lib/guide";
import { FileTree } from "@/components/FileTree";
import { treeFromPaths } from "@/lib/tree";
import { Split } from "@/components/Split";
import { embedded, toEditor } from "@/lib/embed";
import { RelatedButton } from "@/components/Related";

import { Button, Empty, ErrorNote, MoreTools, Segmented, Spinner } from "@/components/ui";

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
  /** The file list shows only the ticked files. */
  onlyTicked?: boolean;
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
  const { project, rel, setOpenFile } = useProject();
  const repos = useQuery({ queryKey: ["repos", project.id, project.contexts], queryFn: () => get<GitRepo[]>(`/projects/${project.id}/repos`) });
  const saveKey = `cognitune.changes.${project.id}`;
  const saved = useRef<Saved>(load<Saved>(saveKey, { refs: {} }));
  const refsOf = (repo: string) => saved.current.refs[repo] ?? NEW_REFS;
  // ?repo=<path>: "Learn from uncommitted changes" from VS Code's source control view names the repo.
  // With &base=&head=&pick=..., a saved guide's own diff and ticked files (see guideHref).
  const [params, setParams] = useSearchParams();
  const wantRepo = params.get("repo");
  const wantRefs = params.has("base") ? { base: params.get("base")!, head: params.get("head") ?? "" } : undefined;
  /** Files to tick once the diff they belong to has loaded, instead of ticking every file. */
  const wantPicks = useRef<Set<string> | null>(params.has("pick") ? new Set(params.getAll("pick")) : null);
  /** ?guide=<id>: the guide the link opened, shown even if the diff now holds only some of its files. */
  const [pin, setPin] = useState(() => params.get("guide"));
  const navigate = useNavigate();
  const [spec, setSpec] = useState<DiffSpec>(() => {
    const repo = wantRepo || saved.current.repo;
    return { repo, ...(wantRefs ?? (repo && !wantRepo ? refsOf(repo) : NEW_REFS)) };
  });
  // Ticks and the open file come back only for the same diff.
  const view = saved.current.view?.key === specKey(spec) ? saved.current.view : undefined;
  const [active, setActive] = useState<string | null>(view?.active ?? null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(view?.picked));
  /** Files outside the diff added as context (docs, a session folder...). */
  const [extra, setExtra] = useState<string[]>(saved.current.view?.extra ?? []);
  const [mode, setMode] = useState<"split" | "unified">(saved.current.mode ?? "split");
  const [whole, setWhole] = useState(saved.current.whole ?? false);
  const [onlyTicked, setOnlyTicked] = useState(saved.current.onlyTicked ?? false);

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
    if (!wantRepo && !wantRefs) return;
    if (params.has("pick")) wantPicks.current = new Set(params.getAll("pick"));
    setPin(params.get("guide"));
    const repoPath = wantRepo ?? spec.repo;
    if (wantRefs) setSpec({ repo: repoPath, ...wantRefs });
    else if (repoPath) pickRepo(repoPath, true);
    // "do" is the action panel's, which may not be mounted yet (the page waits for the repo list).
    const keep = params.get("do");
    setParams(keep ? { do: keep } : {}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantRepo, wantRefs?.base, wantRefs?.head]);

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
    const picks = wantPicks.current;
    wantPicks.current = null;
    // A guide's link with files no longer in this diff (committed since, say): show the guide over all its
    // files in Explore, not over the few still here. Its notes go to the lines that still have their text.
    if (picks && pin && ![...picks].every((f) => paths.includes(f))) {
      const q = new URLSearchParams([...[...picks].map((f) => ["pick", f]), ["do", "guide"], ["guide", pin]]);
      navigate(`/p/${project.id}/explore?${q}`, { replace: true });
      return;
    }
    // None of the wanted files are in this diff any more: the usual rule.
    if (picks && paths.some((f) => picks.has(f))) setPicked(new Set(paths.filter((f) => picks.has(f))));
    else if (prev.key === key) setPicked((p) => new Set(paths.filter((f) => p.has(f) || !prev.paths.has(f))));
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
    s.onlyTicked = onlyTicked;
    // Before the diff loads, `seen` still holds the last diff: keep its view as it was.
    if (seen.current.key === specKey(spec)) {
      s.view = { key: seen.current.key, active, picked: [...picked], paths: [...seen.current.paths], extra };
    }
    save(saveKey, s);
  }, [saveKey, spec, active, picked, extra, mode, whole, onlyTicked]);

  useReportFile(active);
  useRestoreFile(setActive);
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
  // A code link in a note opens its line in the whole file: the line may be outside the changed parts.
  const [focus, setFocus] = useState<{ line: number; n: number }>();
  const openAt = useCallback((file: string, line?: number) => {
    setActive(file);
    if (!line) return;
    setWhole(true);
    setFocus({ line, n: Date.now() });
  }, []);
  const guide = useGuideView(ready ? guideFiles : [], spec, diff.dataUpdatedAt, openAt, pin);
  const guideLinks = useGuideCodeLinks(guide);
  const codeBox = useRef<HTMLDivElement>(null);
  // Line numbers in an answer are of the files as they are now.
  const answers = useCodeAnswers(spec.head ? null : active);
  // Against the working tree the diff's new side is the file on disk, so reading help can answer about it.
  const onDisk = useQuery({
    queryKey: ["file", project.id, active, diff.dataUpdatedAt],
    queryFn: () => get<FileContent>(`/projects/${project.id}/file?path=${encodeURIComponent(active!)}`),
    enabled: ready && !spec.head && !!activeFile && activeFile.status !== "deleted",
  });
  const goTo = useCallback((path: string, line: number) => {
    if (!spec.head && byPath.has(path)) return openAt(path, line);
    setOpenFile(path, line);
    navigate(`/p/${project.id}/explore`);
  }, [byPath, openAt, setOpenFile, navigate, project.id, spec.head]);
  // "Ticked only" hides the unticked files from the list; unticking one there hides it too.
  const shownFiles = useMemo(() => (onlyTicked ? files.filter((f) => picked.has(f.path)) : files), [files, picked, onlyTicked]);
  const tree = useMemo(() => (spec.repo ? treeFromPaths(spec.repo, shownFiles.map((f) => f.path)) : []), [spec.repo, shownFiles]);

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
        <span>{onlyTicked ? `${shownFiles.length} of ${files.length} files` : `${files.length} files`}</span>
        <span className="text-good">+{shownFiles.reduce((s, f) => s + f.additions, 0)}</span>
        <span className="text-bad">-{shownFiles.reduce((s, f) => s + f.deletions, 0)}</span>
        <span className="ml-auto" />
        {(onlyTicked || picked.size < files.length) && (
          <button
            className={clsx("rounded px-1.5 hover:text-ink", onlyTicked && "bg-accent/12 text-accent")}
            aria-pressed={onlyTicked} data-only-ticked
            title={onlyTicked ? "Show every file in the diff" : "Hide the files you have not ticked"}
            onClick={() => setOnlyTicked(!onlyTicked)}
          >
            ticked only
          </button>
        )}
        {!onlyTicked && (
          <button className="hover:text-ink" onClick={() => setPicked(picked.size === files.length ? new Set() : new Set(files.map((f) => f.path)))}>
            {picked.size === files.length ? "none" : "all"}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {diff.isLoading && <div className="p-3"><Spinner /></div>}
        {diff.error && <div className="p-2"><ErrorNote error={(diff.error as Error).message} /></div>}
        {onlyTicked && files.length > 0 && !shownFiles.length && (
          <p className="px-3 py-2 text-xs text-muted" data-only-ticked-empty>
            No file is ticked. <button className="text-accent hover:underline" onClick={() => setOnlyTicked(false)}>Show all files</button>
          </p>
        )}
        {shownFiles.length > 0 && (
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
                  <NoteCount view={guide} file={path} />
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
        <GuideStaleLine view={guide} />
        {activeFile && activeFile.status !== "deleted" && <RelatedButton file={activeFile.path} />}
        <MoreTools>
          {/* Inside VS Code: open the file in the editor, at its first changed line. */}
          {embedded && activeFile && activeFile.status !== "deleted" && (
            <Button size="sm" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />} title="Open this file in the editor, at the first change"
              onClick={() => toEditor({ type: "reveal", path: activeFile.path, line: firstChange(activeFile.patch) })} />
          )}
          <GuideControls view={guide} />
          <Segmented value={whole ? "file" : "changes"} onChange={(v) => setWhole(v === "file")} options={[
            { value: "changes", label: "Changes", title: "Only the changed parts, with a few lines around each" },
            { value: "file", label: "Whole file", title: "Every line of the file, changes marked" },
          ]} />
          <Segmented value={mode} onChange={setMode} options={[{ value: "split", label: "Split" }, { value: "unified", label: "Unified" }]} />
        </MoreTools>
      </div>
      <div ref={codeBox} className="min-h-0 flex-1 overflow-auto bg-panel">
        <GuideAskLayer view={guide} root={codeBox} file={activeFile?.path} />
        <GuideLinks.Provider value={guideLinks}><GuideFocus.Provider value={{ id: guide.current, set: guide.setCurrent }}>
        {activeFile ? <DiffView patch={activeFile.patch} fullPatch={fullPatch} whole={whole} mode={mode} lang={langOf(activeFile.path)} notes={guide.notesIn(activeFile.path)} flash={guide.flash} onJump={guide.jump} isFolded={guide.folds.isFolded} onToggle={guide.folds.toggle}
          bars={guide.bars(activeFile.path)} onAsk={guide.ask.canAsk ? guide.ask.note : undefined} askBusy={guide.ask.busy} focus={focus} answers={answers} /> : <Empty title="Pick a file" />}
        </GuideFocus.Provider></GuideLinks.Provider>
      </div>
      <CodeNames root={codeBox} diff={spec} file={activeFile?.path} text={spec.head ? null : onDisk.data?.text} onGo={goTo} />
    </div>
  );

  return (
    <Split
      id="changes-list"
      // The rest holds the code and the action panel side by side.
      restMin={580}
      collapsible
      initial={300}
      className="h-full"
      left={left}
      right={<Split id="changes-panel" collapsible side="right" restMin={240} initial={360} min={300} max={560} left={center} right={<ActionPanel
            files={[...picked, ...extra]}
            diff={spec}
            guide={guide}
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
